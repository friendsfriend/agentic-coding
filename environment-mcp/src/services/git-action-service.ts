import fs from "node:fs";
import path from "node:path";
import {
	readGitBranches,
	readGitCherryPlan,
	readGitCommit,
	readGitLog,
	readGitOperation,
	readGitReflog,
	readGitRemotes,
	readGitStashes,
	readGitTags,
	readGitWorktrees,
	readRepositoryFamily,
	runGitAction,
	runGitWrite,
} from "../adapters/process/git-actions.ts";
import {
	gitPathContext,
	readGitChanges,
} from "../adapters/process/git-status.ts";
import type {
	GitActionOutcome,
	GitActionPort,
	GitRemotes,
	GitWriteRequest,
} from "../domain/git-actions.ts";
import {
	gitWriteDigest,
	validRemoteName,
	validRemoteUrl,
	validStagePath,
} from "../domain/git-write-rules.ts";
import { OperationRefusal } from "../domain/operation.ts";

function refused(
	repository: string,
	action: string,
	reason: string,
	extra: Partial<GitActionOutcome> = {},
): GitActionOutcome {
	return {
		repository,
		action,
		status: "refused",
		output: "",
		truncated: false,
		reason,
		...extra,
	};
}

function validPath(value: string) {
	return (
		path.isAbsolute(value) &&
		!value.includes("\0") &&
		!value.includes("\n") &&
		!value.includes("\r")
	);
}

function validRequestId(value: string) {
	return /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function validRefName(
	repository: string,
	name: string,
	kind: "branch" | "tag",
) {
	if (!name || name.startsWith("-") || name.length > 255) return false;
	const check = Bun.spawnSync(
		[
			"git",
			"-C",
			repository,
			"check-ref-format",
			...(kind === "tag" ? [`refs/tags/${name}`] : ["--branch", name]),
		],
		{ stdin: "ignore", stdout: "ignore", stderr: "ignore" },
	);
	return check.exitCode === 0;
}

function rebaseInProgress(repository: string) {
	const resolved = Bun.spawnSync(
		["git", "-C", repository, "rev-parse", "--git-path", "rebase-merge"],
		{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
	);
	const apply = Bun.spawnSync(
		["git", "-C", repository, "rev-parse", "--git-path", "rebase-apply"],
		{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
	);
	return [resolved, apply].some((entry) => {
		if (entry.exitCode !== 0) return false;
		const value = entry.stdout.toString().trim();
		if (!value) return false;
		const target = path.isAbsolute(value)
			? value
			: path.join(repository, value);
		return fs.existsSync(target);
	});
}

function refExists(repository: string, ref: string) {
	const check = Bun.spawnSync(
		["git", "-C", repository, "rev-parse", "--verify", "--quiet", ref],
		{ stdin: "ignore", stdout: "ignore", stderr: "ignore" },
	);
	return check.exitCode === 0;
}

function commitExists(repository: string, sha: string) {
	if (!/^[a-f0-9]{40,64}$/.test(sha)) return false;
	return refExists(repository, `${sha}^{commit}`);
}

function isMergeCommit(repository: string, sha: string) {
	const result = Bun.spawnSync(
		["git", "-C", repository, "rev-list", "--parents", "-n", "1", sha],
		{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
	);
	if (result.exitCode !== 0) return false;
	const parts = result.stdout.toString().trim().split(/\s+/).filter(Boolean);
	return parts.length > 2;
}

function resolveForceLease(repository: string, remote: string, branch: string) {
	const result = Bun.spawnSync(
		[
			"git",
			"-C",
			repository,
			"rev-parse",
			"--verify",
			`refs/remotes/${remote}/${branch}`,
		],
		{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
	);
	if (result.exitCode !== 0) return undefined;
	const value = result.stdout.toString().trim();
	return /^[a-f0-9]{40,64}$/.test(value) ? value : undefined;
}

function writeTarget(request: GitWriteRequest) {
	if (request.action === "push")
		return `${request.branch} → ${request.remote}${request.setUpstream ? " (set upstream)" : ""}`;
	if (request.action === "push-force")
		return `${request.branch} → ${request.remote} (force-with-lease @${request.lease?.slice(0, 8) ?? "missing"})`;
	if (request.action === "branch-create")
		return request.from
			? `${request.name} @${request.from.slice(0, 7)}`
			: request.name;
	if (request.action === "push-tag")
		return `tag ${request.name} → ${request.remote}`;
	if (request.action === "tag")
		return request.from
			? `${request.name} @${request.from.slice(0, 7)}`
			: request.name;
	if (request.action === "tag-delete") return request.name;
	if (
		request.action === "stash-pop" ||
		request.action === "stash-apply" ||
		request.action === "stash-drop"
	)
		return `stash@{${request.index}}`;
	if (request.action === "branch-rename")
		return `${request.branch} → ${request.name}`;
	if (request.action === "remote-set-url") return request.name;
	if (request.action === "commit") return "staged changes";
	if (request.action === "commit-all") return "all changes";
	if (request.action === "commit-paths")
		return `${request.paths.length} marked ${request.paths.length === 1 ? "file" : "files"}`;
	if (request.action === "commit-amend") return "all changes (amend)";
	if (request.action === "commit-amend-paths")
		return `${request.paths.length} marked ${request.paths.length === 1 ? "file" : "files"} (amend)`;
	if (request.action === "stash")
		return request.paths?.length
			? `${request.paths.length} selected ${request.paths.length === 1 ? "file" : "files"}`
			: "working tree";
	if (request.action === "discard-paths")
		return `${request.paths.length} selected ${request.paths.length === 1 ? "file" : "files"}`;
	if (request.action === "rebase-abort") return "current rebase";
	if (request.action === "reword") return "HEAD commit message";
	if (request.action === "rebase-interactive")
		return `${request.entries.length} ${request.entries.length === 1 ? "commit" : "commits"} onto ${request.onto === "--root" ? "root" : request.onto.slice(0, 7)}`;
	if (request.action === "revert") return `commit ${request.sha.slice(0, 7)}`;
	return request.branch;
}

type CachedWrite = { digest: string; outcome?: GitActionOutcome };

export function createGitActionService(): GitActionPort {
	const pending = new Set<string>();
	const writes = new Map<string, CachedWrite>();
	return {
		family(directory, signal) {
			return readRepositoryFamily(directory, signal);
		},
		branches(repository, signal) {
			return readGitBranches(repository, signal);
		},
		worktrees(repository, signal) {
			return readGitWorktrees(repository, signal);
		},
		remotes(repository, signal) {
			return readGitRemotes(repository, signal);
		},
		log(repository, signal) {
			return readGitLog(repository, signal);
		},
		reflog(repository, signal) {
			return readGitReflog(repository, signal);
		},
		cherryPlan(repository, source, signal) {
			return readGitCherryPlan(repository, source, signal);
		},
		operation(repository, signal) {
			return readGitOperation(repository, signal);
		},
		commit(repository, sha, signal) {
			return readGitCommit(repository, sha, signal);
		},
		tags(repository, signal) {
			return readGitTags(repository, signal);
		},
		stashes(repository, signal) {
			return readGitStashes(repository, signal);
		},
		async run(repository, request, signal) {
			const context = gitPathContext(repository);
			const key = `${context.root}\0${context.prefix}`;
			if (pending.has(key)) return refused(repository, request.action, "busy");
			pending.add(key);
			try {
				if (request.action === "fetch")
					return await runGitAction(repository, request, signal);
				if (request.action === "stage" || request.action === "unstage") {
					if (!validStagePath(request.path))
						return refused(repository, request.action, "path-invalid");
					const changes = await readGitChanges(repository, signal);
					if (changes.note)
						return refused(repository, request.action, "unavailable");
					const change = changes.changes.find(
						(entry) => entry.path === request.path,
					);
					if (!change)
						return refused(repository, request.action, "path-not-found");
					if (request.action === "unstage" && !change.staged)
						return refused(repository, request.action, "not-staged");
					return await runGitAction(repository, request, signal);
				}
				if (request.action === "stage-all" || request.action === "unstage-all")
					return await runGitAction(repository, request, signal);
				if (request.action === "pull") {
					const changes = await readGitChanges(context.root, signal);
					if (changes.note)
						return refused(repository, request.action, "unavailable");
					if (changes.changes.length > 0)
						return refused(repository, request.action, "dirty-worktree");
					return await runGitAction(repository, request, signal);
				}
				if (request.action === "conflict-abort")
					return await runGitAction(repository, request, signal);
				const branches = await readGitBranches(repository, signal);
				if (branches.note)
					return refused(repository, request.action, "unavailable");
				if (request.action === "cherry-pick") {
					if (await readGitOperation(repository, signal))
						return refused(repository, request.action, "operation-in-progress");
					const source = branches.branches.find(
						(branch) => branch.name === request.branch,
					);
					if (!source)
						return refused(repository, request.action, "branch-not-found");
					if (source.current)
						return refused(repository, request.action, "current-branch");
					if (
						!request.commits.length ||
						request.commits.length > 50 ||
						request.commits.some((sha) => !/^[a-f0-9]{40,64}$/.test(sha))
					)
						return refused(
							repository,
							request.action,
							"commit-selection-invalid",
						);
					const changes = await readGitChanges(context.root, signal);
					if (changes.note)
						return refused(repository, request.action, "unavailable");
					if (changes.changes.length > 0)
						return refused(repository, request.action, "dirty-worktree");
					const listed = Bun.spawnSync(
						[
							"git",
							"-C",
							repository,
							"rev-list",
							"--reverse",
							"--topo-order",
							request.branch,
						],
						{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
					);
					if (listed.exitCode !== 0)
						return refused(repository, request.action, "branch-not-found");
					const wanted = new Set(request.commits);
					const ordered = listed.stdout
						.toString()
						.split("\n")
						.map((line) => line.trim())
						.filter((sha) => wanted.has(sha));
					if (ordered.length !== wanted.size)
						return refused(repository, request.action, "commit-not-in-branch");
					for (const sha of ordered) {
						const parents = Bun.spawnSync(
							[
								"git",
								"-C",
								repository,
								"rev-list",
								"--parents",
								"-n",
								"1",
								sha,
							],
							{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
						);
						const count =
							(parents.stdout.toString().trim().split(/\s+/).length || 1) - 1;
						if (count !== 1)
							return refused(repository, request.action, "merge-commit");
					}
					return await runGitAction(
						repository,
						{ action: "cherry-pick", branch: request.branch, commits: ordered },
						signal,
					);
				}
				if (request.action === "checkout") {
					const target = branches.branches.find(
						(branch) => branch.name === request.branch,
					);
					if (!target)
						return refused(repository, request.action, "branch-not-found");
					if (target.current)
						return {
							repository,
							action: request.action,
							status: "completed",
							output: `Already on ${request.branch}`,
							truncated: false,
							branch: request.branch,
						};
					const changes = await readGitChanges(context.root, signal);
					if (changes.note)
						return refused(repository, request.action, "unavailable");
					if (changes.changes.length > 0)
						return refused(repository, request.action, "dirty-worktree");
					return await runGitAction(repository, request, signal);
				}
				if (request.action === "branch-delete") {
					const target = branches.branches.find(
						(branch) => branch.name === request.branch,
					);
					if (!target)
						return refused(repository, request.action, "branch-not-found");
					if (target.current)
						return refused(repository, request.action, "current-branch");
					return await runGitAction(repository, request, signal);
				}
				if (request.action === "checkout-remote") {
					if (branches.remoteNote)
						return refused(repository, request.action, "unavailable");
					const remoteBranch = branches.remoteBranches.find(
						(branch) => branch.name === request.branch,
					);
					if (!remoteBranch)
						return refused(
							repository,
							request.action,
							"remote-branch-not-found",
						);
					const local = remoteBranch.branch;
					if (!local || local.startsWith("-"))
						return refused(repository, request.action, "branch-invalid");
					if (branches.branches.some((branch) => branch.name === local))
						return refused(repository, request.action, "branch-exists");
					const check = Bun.spawnSync(
						["git", "-C", repository, "check-ref-format", "--branch", local],
						{ stdin: "ignore", stdout: "ignore", stderr: "ignore" },
					);
					if (check.exitCode !== 0)
						return refused(repository, request.action, "branch-invalid");
					const changes = await readGitChanges(context.root, signal);
					if (changes.note)
						return refused(repository, request.action, "unavailable");
					if (changes.changes.length > 0)
						return refused(repository, request.action, "dirty-worktree");
					return await runGitAction(
						repository,
						{ action: "checkout-remote", branch: request.branch, local },
						signal,
					);
				}
				if (request.action === "remote-add") {
					if (!validRemoteName(request.name) || !validRemoteUrl(request.url))
						return refused(repository, request.action, "remote-invalid");
					const remotes: GitRemotes = await readGitRemotes(repository, signal);
					if (remotes.note)
						return refused(repository, request.action, "unavailable");
					if (remotes.remotes.some((remote) => remote.name === request.name))
						return refused(repository, request.action, "remote-exists");
					return await runGitAction(repository, request, signal);
				}
				if (request.action === "remote-remove") {
					if (!validRemoteName(request.name))
						return refused(repository, request.action, "remote-invalid");
					const remotes: GitRemotes = await readGitRemotes(repository, signal);
					if (remotes.note)
						return refused(repository, request.action, "unavailable");
					if (!remotes.remotes.some((remote) => remote.name === request.name))
						return refused(repository, request.action, "remote-not-found");
					return await runGitAction(repository, request, signal);
				}
				if (request.action === "worktree-add") {
					if (!validPath(request.path))
						return refused(repository, request.action, "path-invalid");
					const target = path.resolve(request.path);
					const parent = path.dirname(target);
					if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory())
						return refused(repository, request.action, "path-invalid");
					if (fs.existsSync(target))
						return refused(repository, request.action, "path-exists");
					const relative = path.relative(context.root, target);
					if (!relative?.startsWith(".."))
						return refused(repository, request.action, "path-invalid");
					if (!request.branch || request.branch.startsWith("-"))
						return refused(repository, request.action, "branch-invalid");
					const exists = branches.branches.some(
						(branch) => branch.name === request.branch,
					);
					if (request.create) {
						if (exists)
							return refused(repository, request.action, "branch-exists");
						const check = Bun.spawnSync(
							[
								"git",
								"-C",
								repository,
								"check-ref-format",
								"--branch",
								request.branch,
							],
							{ stdin: "ignore", stdout: "ignore", stderr: "ignore" },
						);
						if (check.exitCode !== 0)
							return refused(repository, request.action, "branch-invalid");
					} else if (!exists) {
						return refused(repository, request.action, "branch-not-found");
					}
					return await runGitAction(repository, request, signal);
				}
				if (!validPath(request.path))
					return refused(repository, request.action, "path-invalid");
				const target = path.resolve(request.path);
				const worktrees = await readGitWorktrees(repository, signal);
				if (worktrees.note)
					return refused(repository, request.action, "unavailable");
				const worktree = worktrees.worktrees.find(
					(entry) => path.resolve(entry.path) === target,
				);
				if (!worktree)
					return refused(repository, request.action, "worktree-not-found");
				if (worktree.current)
					return refused(repository, request.action, "current-worktree");
				const worktreeChanges = await readGitChanges(worktree.path, signal);
				if (worktreeChanges.note)
					return refused(repository, request.action, "unavailable");
				if (worktreeChanges.changes.length > 0)
					return refused(repository, request.action, "dirty-worktree");
				return await runGitAction(
					repository,
					{ action: "worktree-remove", path: worktree.path },
					signal,
				);
			} finally {
				pending.delete(key);
			}
		},
		async write(repository, request, requestId, confirm, signal) {
			if (!validRequestId(requestId))
				throw new OperationRefusal("provider-invalid");
			const context = gitPathContext(repository);
			const key = `${context.root}\0${requestId}`;
			let resolved = request;
			if (request.action === "push-force") {
				const lease = resolveForceLease(
					context.root,
					request.remote,
					request.branch,
				);
				if (!lease) throw new OperationRefusal("force-lease-missing");
				resolved = { ...request, lease };
			}
			const digest = gitWriteDigest(context.root, resolved);
			if (confirm !== digest)
				return {
					status: "confirmation-required",
					digest,
					intent: {
						repository,
						action: resolved.action,
						target: writeTarget(resolved),
					},
				};
			const existing = writes.get(key);
			if (existing) {
				if (existing.digest !== digest)
					throw new OperationRefusal("request-conflict");
				if (!existing.outcome)
					throw new OperationRefusal("git-write-in-progress");
				return { status: "replayed", digest, outcome: existing.outcome };
			}
			const lockKey = `${context.root}\0${context.prefix}`;
			if (pending.has(lockKey))
				throw new OperationRefusal("git-write-in-progress");
			pending.add(lockKey);
			writes.set(key, { digest });
			if (writes.size > 200) {
				const oldest = writes.keys().next().value;
				if (oldest) writes.delete(oldest);
			}
			try {
				const refusal = await validateWrite(
					repository,
					context.root,
					resolved,
					signal,
				);
				let outcome: GitActionOutcome;
				if (refusal) {
					outcome = refused(repository, request.action, refusal);
				} else {
					outcome = await runGitWrite(repository, resolved, signal);
					if (
						outcome.status === "completed" &&
						(request.action === "branch-rename" ||
							request.action === "commit" ||
							request.action === "commit-all" ||
							request.action === "commit-paths" ||
							request.action === "commit-amend" ||
							request.action === "commit-amend-paths" ||
							request.action === "merge" ||
							request.action === "rebase")
					) {
						const branches = await readGitBranches(repository, signal);
						if (branches.current)
							outcome = { ...outcome, branch: branches.current };
					}
				}
				const cached = writes.get(key);
				if (cached) cached.outcome = outcome;
				return { status: "completed", digest, outcome };
			} catch (error) {
				writes.delete(key);
				throw error;
			} finally {
				pending.delete(lockKey);
			}
		},
	};
}

async function validateWrite(
	repository: string,
	root: string,
	request: GitWriteRequest,
	signal: AbortSignal,
): Promise<string | undefined> {
	const branches = await readGitBranches(repository, signal);
	if (branches.note) return "unavailable";
	if (request.action === "push" || request.action === "push-force") {
		const branch = branches.branches.find(
			(entry) => entry.name === request.branch,
		);
		if (!branch) return "branch-not-found";
		if (!validRemoteName(request.remote)) return "remote-invalid";
		const remotes = await readGitRemotes(repository, signal);
		if (remotes.note) return "unavailable";
		if (!remotes.remotes.some((remote) => remote.name === request.remote))
			return "remote-not-found";
		if (
			request.action === "push-force" &&
			branch.upstream !== `${request.remote}/${request.branch}`
		)
			return "force-lease-missing";
		return undefined;
	}
	if (request.action === "branch-create") {
		if (!validRefName(repository, request.name, "branch"))
			return "branch-invalid";
		if (branches.branches.some((entry) => entry.name === request.name))
			return "branch-exists";
		if (request.from && !commitExists(repository, request.from))
			return "commit-not-found";
		return undefined;
	}
	if (request.action === "push-tag") {
		if (!validRefName(repository, request.name, "tag")) return "tag-invalid";
		if (!refExists(repository, `refs/tags/${request.name}`))
			return "tag-not-found";
		if (!validRemoteName(request.remote)) return "remote-invalid";
		const remotes = await readGitRemotes(repository, signal);
		if (remotes.note) return "unavailable";
		if (!remotes.remotes.some((remote) => remote.name === request.remote))
			return "remote-not-found";
		return undefined;
	}
	if (request.action === "tag") {
		if (!validRefName(repository, request.name, "tag")) return "tag-invalid";
		if (refExists(repository, `refs/tags/${request.name}`)) return "tag-exists";
		if (request.from && !commitExists(repository, request.from))
			return "commit-not-found";
		return undefined;
	}
	if (request.action === "tag-delete") {
		if (!validRefName(repository, request.name, "tag")) return "tag-invalid";
		if (!refExists(repository, `refs/tags/${request.name}`))
			return "tag-not-found";
		return undefined;
	}
	if (
		request.action === "stash-pop" ||
		request.action === "stash-apply" ||
		request.action === "stash-drop"
	) {
		const stashes = await readGitStashes(repository, signal);
		if (stashes.note) return "unavailable";
		if (
			!stashes.stashes.some(
				(stash: { index: number }) => stash.index === request.index,
			)
		)
			return "stash-not-found";
		return undefined;
	}
	if (request.action === "branch-rename") {
		const branch = branches.branches.find(
			(entry) => entry.name === request.branch,
		);
		if (!branch) return "branch-not-found";
		if (!validRefName(repository, request.name, "branch"))
			return "branch-invalid";
		if (request.name === request.branch) return "branch-exists";
		if (branches.branches.some((entry) => entry.name === request.name))
			return "branch-exists";
		return undefined;
	}
	if (request.action === "remote-set-url") {
		if (!validRemoteName(request.name) || !validRemoteUrl(request.url))
			return "remote-invalid";
		const remotes = await readGitRemotes(repository, signal);
		if (remotes.note) return "unavailable";
		if (!remotes.remotes.some((remote) => remote.name === request.name))
			return "remote-not-found";
		return undefined;
	}
	if (
		request.action === "commit" ||
		request.action === "commit-all" ||
		request.action === "commit-paths" ||
		request.action === "commit-amend" ||
		request.action === "commit-amend-paths" ||
		request.action === "stash" ||
		request.action === "discard-paths"
	) {
		const changes = await readGitChanges(
			request.action === "discard-paths" ||
				(request.action === "stash" && request.paths !== undefined)
				? repository
				: root,
			signal,
		);
		if (changes.note) return "unavailable";
		if (request.action === "commit") {
			if (!changes.changes.some((change) => change.staged))
				return "nothing-staged";
			return undefined;
		}
		const validateSelectedPaths = (
			paths: readonly string[],
			allowConflicted: boolean,
		) => {
			if (
				!paths.length ||
				paths.length > 256 ||
				new Set(paths).size !== paths.length
			)
				return "path-invalid";
			const byPath = new Map(
				changes.changes.map((change) => [change.path, change]),
			);
			for (const file of paths) {
				if (
					!file ||
					file.startsWith("/") ||
					file.includes("\0") ||
					file.includes("\n") ||
					file.includes("\r") ||
					file.split("/").includes("..")
				)
					return "path-invalid";
				const change = byPath.get(file);
				if (!change) return "path-not-found";
				if (!allowConflicted && change.kind === "conflicted")
					return "unresolved-conflicts";
			}
			return undefined;
		};
		if (
			request.action === "commit-paths" ||
			request.action === "commit-amend-paths"
		) {
			if (!request.message.trim()) return "commit-selection-invalid";
			const invalid = validateSelectedPaths(request.paths, false);
			if (
				invalid === "path-invalid" &&
				(!request.paths.length ||
					request.paths.length > 256 ||
					new Set(request.paths).size !== request.paths.length)
			)
				return "commit-selection-invalid";
			return invalid;
		}
		if (request.action === "discard-paths") {
			return validateSelectedPaths(request.paths, true);
		}
		if (request.action === "stash" && request.paths !== undefined) {
			return validateSelectedPaths(request.paths, false);
		}
		if (request.action === "commit-amend") {
			return request.message.trim() ? undefined : "commit-selection-invalid";
		}
		if (changes.changes.length === 0)
			return request.action === "commit-all"
				? "nothing-to-commit"
				: "nothing-to-stash";
		return undefined;
	}
	if (request.action === "rebase-abort") {
		if (rebaseInProgress(repository)) return undefined;
		return "no-rebase";
	}
	if (request.action === "reword") {
		if (await readGitOperation(repository, signal))
			return "operation-in-progress";
		if (!refExists(repository, "HEAD")) return "commit-not-found";
		if (!request.message.trim()) return "commit-selection-invalid";
		return undefined;
	}
	if (request.action === "rebase-interactive") {
		if (await readGitOperation(repository, signal))
			return "operation-in-progress";
		if (!branches.current) return "detached-head";
		const changes = await readGitChanges(root, signal);
		if (changes.note) return "unavailable";
		if (changes.changes.length > 0) return "dirty-worktree";
		if (!request.entries.length || request.entries.length > 50)
			return "rebase-plan-invalid";
		const seen = new Set<string>();
		let firstKept = false;
		for (const entry of request.entries) {
			if (!/^[a-f0-9]{40,64}$/.test(entry.sha) || seen.has(entry.sha))
				return "rebase-plan-invalid";
			seen.add(entry.sha);
			if (entry.action === "reword" && !entry.message?.trim())
				return "rebase-plan-invalid";
			if (entry.action !== "drop") {
				if (!firstKept) {
					if (entry.action === "squash" || entry.action === "fixup")
						return "rebase-plan-invalid";
					firstKept = true;
				}
			}
		}
		if (request.onto === "--root" && !firstKept) return "rebase-plan-invalid";
		if (request.onto !== "--root") {
			if (!commitExists(repository, request.onto)) return "commit-not-found";
			const ancestor = Bun.spawnSync(
				[
					"git",
					"-C",
					repository,
					"merge-base",
					"--is-ancestor",
					request.onto,
					"HEAD",
				],
				{ stdin: "ignore", stdout: "ignore", stderr: "ignore" },
			);
			if (ancestor.exitCode !== 0) return "rebase-plan-invalid";
		}
		const revRange =
			request.onto === "--root" ? "HEAD" : `${request.onto}..HEAD`;
		const listed = Bun.spawnSync(
			["git", "-C", repository, "rev-list", "--parents", revRange],
			{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
		);
		if (listed.exitCode !== 0) return "unavailable";
		const actual = new Set<string>();
		for (const line of listed.stdout.toString().split("\n")) {
			const parts = line.trim().split(/\s+/).filter(Boolean);
			if (!parts.length) continue;
			if (parts.length > 2) return "merge-commit";
			const sha = parts[0];
			if (sha) actual.add(sha);
		}
		if (actual.size !== seen.size) return "rebase-plan-invalid";
		for (const sha of seen) {
			if (!actual.has(sha)) return "rebase-plan-invalid";
		}
		return undefined;
	}
	if (request.action === "revert") {
		if (await readGitOperation(repository, signal))
			return "operation-in-progress";
		if (!commitExists(repository, request.sha)) return "commit-not-found";
		if (isMergeCommit(repository, request.sha)) return "merge-commit";
		const changes = await readGitChanges(root, signal);
		if (changes.note) return "unavailable";
		if (changes.changes.length > 0) return "dirty-worktree";
		return undefined;
	}
	if (!branches.current) return "detached-head";
	const branch = branches.branches.find(
		(entry) => entry.name === request.branch,
	);
	if (!branch) return "branch-not-found";
	if (branch.current) return "current-branch";
	const changes = await readGitChanges(root, signal);
	if (changes.note) return "unavailable";
	if (changes.changes.length > 0) return "dirty-worktree";
	return undefined;
}
