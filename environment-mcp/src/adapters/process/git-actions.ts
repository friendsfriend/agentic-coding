import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
	GitActionOutcome,
	GitActionRequest,
	GitBranch,
	GitBranches,
	GitCherryPlan,
	GitCommit,
	GitCommitDetail,
	GitCommitFile,
	GitLog,
	GitOperationState,
	GitRebaseTodoEntry,
	GitReflog,
	GitReflogEntry,
	GitRemote,
	GitRemoteBranch,
	GitRemotes,
	GitStash,
	GitStashes,
	GitTag,
	GitTags,
	GitWorktree,
	GitWorktrees,
	GitWriteRequest,
} from "../../domain/git-actions.ts";
import {
	boundGitCommitDetail,
	truncateGitText as truncateText,
} from "../../domain/git-presentation.ts";
import { gitWriteArgs } from "../../domain/git-write-rules.ts";
import type { RepositoryFamily } from "../../domain/workspace.ts";
import { gitPathContext, readGitChanges } from "./git-status.ts";

const outputLimit = 64 * 1024;

async function readBounded(
	stream: ReadableStream<Uint8Array>,
	limit = outputLimit,
) {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let bytes = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		const remaining = limit - bytes;
		if (remaining <= 0) {
			truncated = true;
			await reader.cancel().catch(() => {});
			break;
		}
		if (value.byteLength > remaining) {
			text += decoder.decode(value.subarray(0, remaining), { stream: true });
			bytes += remaining;
			truncated = true;
			await reader.cancel().catch(() => {});
			break;
		}
		bytes += value.byteLength;
		text += decoder.decode(value, { stream: true });
	}
	text += decoder.decode();
	return { text, truncated };
}

async function capture(
	repository: string,
	args: readonly string[],
	signal: AbortSignal,
	timeoutMs: number,
	extraEnv?: Record<string, string>,
) {
	const timeout = AbortSignal.timeout(timeoutMs);
	const combined = AbortSignal.any([signal, timeout]);
	const child = Bun.spawn(["git", "-C", repository, ...args], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		env: {
			...process.env,
			GIT_PAGER: "cat",
			GIT_TERMINAL_PROMPT: "0",
			...(extraEnv ?? {}),
		},
	});
	const stop = () => child.kill("SIGKILL");
	combined.addEventListener("abort", stop, { once: true });
	try {
		const [code, stdout, stderr] = await Promise.all([
			child.exited,
			readBounded(child.stdout),
			readBounded(child.stderr),
		]);
		return {
			code,
			stdout: stdout.text,
			stderr: stderr.text,
			truncated: stdout.truncated || stderr.truncated,
			timedOut: timeout.aborted,
		};
	} finally {
		combined.removeEventListener("abort", stop);
	}
}

export async function readGitBranches(
	repository: string,
	signal: AbortSignal,
): Promise<GitBranches> {
	try {
		const [listed, current, remoteListed] = await Promise.all([
			capture(
				repository,
				[
					"for-each-ref",
					"--format=%(refname:short)%00%(upstream:short)%00%(upstream:track,nobracket)",
					"refs/heads",
				],
				signal,
				5000,
			),
			capture(
				repository,
				["symbolic-ref", "--short", "-q", "HEAD"],
				signal,
				3000,
			),
			capture(
				repository,
				[
					"for-each-ref",
					"--format=%(refname:short)%00%(symref)",
					"refs/remotes",
				],
				signal,
				5000,
			),
		]);
		if (listed.timedOut || (listed.code !== 0 && !listed.stdout))
			return {
				repository,
				branches: [],
				remoteBranches: [],
				note: "unavailable",
			};
		const currentName = current.code === 0 ? current.stdout.trim() : undefined;
		const branches: GitBranch[] = [];
		for (const line of listed.stdout.split("\n")) {
			if (!line) continue;
			const [name = "", upstream = "", track = ""] = line.split("\0");
			if (!name) continue;
			const ahead = Number(/ahead (\d+)/.exec(track)?.[1] ?? 0);
			const behind = Number(/behind (\d+)/.exec(track)?.[1] ?? 0);
			branches.push({
				name,
				current: name === currentName,
				...(upstream ? { upstream } : {}),
				ahead,
				behind,
				...(track.includes("gone") ? { gone: true } : {}),
			});
			if (branches.length >= 200) break;
		}
		branches.sort((left, right) => {
			if (left.current !== right.current) return left.current ? -1 : 1;
			return left.name.localeCompare(right.name);
		});
		const remoteBranches: GitRemoteBranch[] = [];
		const remoteAvailable =
			!remoteListed.timedOut &&
			(remoteListed.code === 0 || !!remoteListed.stdout);
		if (remoteAvailable) {
			for (const line of remoteListed.stdout.split("\n")) {
				if (!line) continue;
				const [name = "", symref = ""] = line.split("\0");
				if (!name || symref) continue;
				const slash = name.indexOf("/");
				if (slash <= 0 || slash === name.length - 1) continue;
				remoteBranches.push({
					name,
					remote: name.slice(0, slash),
					branch: name.slice(slash + 1),
				});
				if (remoteBranches.length >= 200) break;
			}
			remoteBranches.sort((left, right) => left.name.localeCompare(right.name));
		}
		return {
			repository,
			branches,
			remoteBranches,
			...(currentName ? { current: currentName } : {}),
			...(remoteAvailable ? {} : { remoteNote: "unavailable" }),
		};
	} catch {
		return {
			repository,
			branches: [],
			remoteBranches: [],
			note: "unavailable",
		};
	}
}

async function computeGitPatchId(
	repository: string,
	diffArgs: readonly string[],
	signal: AbortSignal,
): Promise<string> {
	if (signal.aborted) return "";
	let diffProc: ReturnType<typeof Bun.spawn> | undefined;
	let pidProc: ReturnType<typeof Bun.spawn> | undefined;
	const killBoth = () => {
		try {
			diffProc?.kill("SIGKILL");
		} catch {
			// Process already exited.
		}
		try {
			pidProc?.kill("SIGKILL");
		} catch {
			// Process already exited.
		}
	};
	signal.addEventListener("abort", killBoth, { once: true });
	const timer = setTimeout(killBoth, 3000);
	try {
		diffProc = Bun.spawn(["git", "-C", repository, ...diffArgs], {
			stdin: "ignore",
			stdout: "pipe",
			stderr: "ignore",
		});
		pidProc = Bun.spawn(["git", "patch-id", "--stable"], {
			stdin: diffProc.stdout as ReadableStream<Uint8Array>,
			stdout: "pipe",
			stderr: "ignore",
		});
		if (signal.aborted) {
			killBoth();
			return "";
		}
		const [diffCode, pidCode, stdout] = await Promise.all([
			diffProc.exited,
			pidProc.exited,
			new Response(pidProc.stdout as ReadableStream<Uint8Array>).text(),
		]);
		if (diffCode !== 0 || pidCode !== 0) return "";
		return stdout.trim().split(/\s+/)[0] ?? "";
	} catch {
		killBoth();
		return "";
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", killBoth);
	}
}

async function attachSquashParents(
	repository: string,
	commits: GitCommit[],
	signal: AbortSignal,
): Promise<void> {
	try {
		if (signal.aborted || commits.length < 2) return;
		const headCommit = commits.find((c) =>
			c.refs?.some((r) => r === "HEAD" || r.startsWith("HEAD -> ")),
		);
		if (!headCommit) return;
		const bySha = new Map<string, GitCommit>();
		const indexBySha = new Map<string, number>();
		const hasChild = new Set<string>();
		for (let i = 0; i < commits.length; i += 1) {
			const c = commits[i];
			if (!c) continue;
			bySha.set(c.sha, c);
			indexBySha.set(c.sha, i);
			for (const p of c.parents ?? []) hasChild.add(p);
		}
		const headChain: string[] = [];
		const headIndex = new Map<string, number>();
		let cursor: string | undefined = headCommit.sha;
		while (cursor && bySha.has(cursor) && !headIndex.has(cursor)) {
			headIndex.set(cursor, headChain.length);
			headChain.push(cursor);
			cursor = bySha.get(cursor)?.parents?.[0];
		}
		const tips = commits
			.filter((c) => c.sha !== headCommit.sha && !hasChild.has(c.sha))
			.slice(0, 20);
		if (tips.length === 0) return;

		const tipBases: { tip: GitCommit; base: string; baseHeadIdx: number }[] =
			[];
		let deepestBaseIdx = -1;
		for (const tip of tips) {
			let walk: string | undefined = tip.parents?.[0];
			let steps = 0;
			while (walk && !headIndex.has(walk) && steps < 50) {
				walk = bySha.get(walk)?.parents?.[0];
				steps += 1;
			}
			if (!walk) continue;
			const baseHeadIdx = headIndex.get(walk);
			if (baseHeadIdx === undefined || baseHeadIdx <= 0) continue;
			if (baseHeadIdx > deepestBaseIdx) deepestBaseIdx = baseHeadIdx;
			tipBases.push({ tip, base: walk, baseHeadIdx });
		}
		if (tipBases.length === 0 || deepestBaseIdx <= 0) return;

		const oldestBase = headChain[deepestBaseIdx];
		if (!oldestBase) return;

		const [mainFilesRes, ...tipFileResults] = await Promise.all([
			capture(
				repository,
				[
					"log",
					"--first-parent",
					"--name-only",
					"--format=>>>%H",
					`${oldestBase}..${headCommit.sha}`,
				],
				signal,
				3000,
			),
			...tipBases.map((tb) =>
				capture(
					repository,
					["diff", "--name-only", tb.base, tb.tip.sha],
					signal,
					3000,
				),
			),
		]);
		if (mainFilesRes.timedOut || mainFilesRes.code !== 0) return;

		const mainByFiles = new Map<string, string[]>();
		let currentSha = "";
		let currentFiles: string[] = [];
		const flushMain = () => {
			if (currentSha && currentFiles.length > 0) {
				const key = currentFiles.sort().join("\0");
				const list = mainByFiles.get(key) ?? [];
				list.push(currentSha);
				mainByFiles.set(key, list);
			}
		};
		for (const line of mainFilesRes.stdout.split("\n")) {
			if (line.startsWith(">>>")) {
				flushMain();
				currentSha = line.slice(3).trim();
				currentFiles = [];
			} else if (line.trim()) {
				currentFiles.push(line.trim());
			}
		}
		flushMain();

		const mainPatchIds = new Map<string, string>();
		const getMainPatchId = async (sha: string): Promise<string> => {
			const cached = mainPatchIds.get(sha);
			if (cached !== undefined) return cached;
			const pid = await computeGitPatchId(
				repository,
				["diff-tree", "-p", "--no-ext-diff", "--no-textconv", sha],
				signal,
			);
			mainPatchIds.set(sha, pid);
			return pid;
		};

		for (let i = 0; i < tipBases.length; i += 1) {
			if (signal.aborted) return;
			const tb = tipBases[i];
			const tipFilesRes = tipFileResults[i];
			if (!tb || !tipFilesRes || tipFilesRes.timedOut || tipFilesRes.code !== 0)
				continue;
			const filesKey = tipFilesRes.stdout
				.split("\n")
				.map((f) => f.trim())
				.filter(Boolean)
				.sort()
				.join("\0");
			if (!filesKey) continue;
			const tipRowIdx = indexBySha.get(tb.tip.sha);
			if (tipRowIdx === undefined) continue;
			const candidates = (mainByFiles.get(filesKey) ?? []).filter((candSha) => {
				const candRowIdx = indexBySha.get(candSha);
				const candHeadIdx = headIndex.get(candSha);
				return (
					candRowIdx !== undefined &&
					candRowIdx < tipRowIdx &&
					candHeadIdx !== undefined &&
					candHeadIdx < tb.baseHeadIdx
				);
			});
			if (candidates.length === 0) continue;
			const tipPid = await computeGitPatchId(
				repository,
				["diff", "--no-ext-diff", "--no-textconv", tb.base, tb.tip.sha],
				signal,
			);
			if (!tipPid) continue;
			for (const candSha of candidates) {
				if (signal.aborted) return;
				const candPid = await getMainPatchId(candSha);
				if (candPid && candPid === tipPid) {
					const candCommit = bySha.get(candSha);
					if (candCommit && !candCommit.parents?.includes(tb.tip.sha)) {
						const existing = candCommit.squashParents ?? [];
						if (!existing.includes(tb.tip.sha)) {
							candCommit.squashParents = [...existing, tb.tip.sha];
						}
					}
					break;
				}
			}
		}
	} catch {
		// Squash-merge edge detection is best-effort for graph presentation.
	}
}

async function readGitLogRef(
	repository: string,
	ref: string | undefined,
	signal: AbortSignal,
): Promise<GitLog> {
	try {
		const baseArgs = [
			"log",
			"-n",
			"50",
			"--topo-order",
			"--date=iso-strict",
			"--format=%H%x00%h%x00%an%x00%aI%x00%s%x00%D%x00%P",
		];
		let listed = await capture(
			repository,
			[...baseArgs, ...(ref ? [ref] : ["--branches", "--remotes", "HEAD"])],
			signal,
			5000,
		);
		if (!ref && !listed.timedOut && listed.code !== 0 && !listed.stdout) {
			listed = await capture(
				repository,
				[...baseArgs, "--branches", "--remotes"],
				signal,
				5000,
			);
		}
		if (listed.timedOut)
			return { repository, commits: [], note: "unavailable" };
		if (listed.code !== 0 && !listed.stdout)
			return { repository, commits: [], note: "unavailable" };
		const commits: GitCommit[] = [];
		for (const line of listed.stdout.split("\n")) {
			if (!line) continue;
			const [
				sha = "",
				shortSha = "",
				author = "",
				date = "",
				subject = "",
				refs = "",
				parentsRaw = "",
			] = line.split("\0");
			if (!sha || !shortSha) continue;
			const names = refs
				.split(",")
				.map((name) => name.trim())
				.filter(Boolean);
			const parents = parentsRaw
				.split(" ")
				.map((p) => p.trim())
				.filter(Boolean);
			commits.push({
				sha,
				shortSha,
				author,
				subject,
				...(date ? { date } : {}),
				...(names.length ? { refs: names } : {}),
				...(parents.length ? { parents } : {}),
			});
			if (commits.length >= 50) break;
		}
		if (!ref) {
			await attachSquashParents(repository, commits, signal);
		}
		return { repository, commits };
	} catch {
		return { repository, commits: [], note: "unavailable" };
	}
}

export function readGitLog(
	repository: string,
	signal: AbortSignal,
): Promise<GitLog> {
	return readGitLogRef(repository, undefined, signal);
}

export async function readGitReflog(
	repository: string,
	signal: AbortSignal,
): Promise<GitReflog> {
	try {
		const listed = await capture(
			repository,
			[
				"reflog",
				"show",
				"--date=iso-strict",
				"--format=%H%x00%h%x00%gs%x00%cd%x00%an",
				"-n",
				"50",
			],
			signal,
			5000,
		);
		if (listed.timedOut || (listed.code !== 0 && !listed.stdout))
			return { repository, entries: [], note: "unavailable" };
		const entries: GitReflogEntry[] = [];
		for (const line of listed.stdout.split("\n")) {
			if (!line) continue;
			const [sha = "", shortSha = "", subject = "", date = "", author = ""] =
				line.split("\0");
			if (!sha || !shortSha) continue;
			entries.push({
				sha,
				shortSha,
				selector: `HEAD@{${entries.length}}`,
				subject,
				author,
				...(date ? { date } : {}),
			});
			if (entries.length >= 50) break;
		}
		return { repository, entries };
	} catch {
		return { repository, entries: [], note: "unavailable" };
	}
}

function resolveGitDir(repository: string): string | undefined {
	const dotGit = path.join(repository, ".git");
	try {
		const stat = fs.lstatSync(dotGit);
		if (stat.isDirectory()) return dotGit;
		if (stat.isFile()) {
			const content = fs.readFileSync(dotGit, "utf8");
			const match = /^gitdir:\s*(.+?)\s*$/m.exec(content);
			if (match?.[1]) return path.resolve(repository, match[1]);
		}
	} catch {
		/* Subdirectory of a repository; fall back to a single rev-parse call. */
	}
	const result = Bun.spawnSync(
		["git", "-C", repository, "rev-parse", "--git-dir"],
		{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
	);
	if (result.exitCode !== 0) return undefined;
	const value = result.stdout.toString().trim();
	if (!value) return undefined;
	return path.isAbsolute(value) ? value : path.resolve(repository, value);
}

function readTodoCommits(gitDir: string, name: string) {
	const file = path.join(gitDir, name);
	try {
		return fs
			.readFileSync(file, "utf8")
			.split("\n")
			.map((line) => /^(?:pick|p)\s+([a-f0-9]{7,64})\b/i.exec(line)?.[1])
			.filter((sha): sha is string => Boolean(sha))
			.slice(0, 50);
	} catch {
		return [];
	}
}

export async function readGitOperation(
	repository: string,
	signal: AbortSignal,
): Promise<GitOperationState | undefined> {
	const gitDir = resolveGitDir(repository);
	if (!gitDir) return undefined;
	const rebaseMerge = path.join(gitDir, "rebase-merge");
	const rebaseApply = path.join(gitDir, "rebase-apply");
	const cherryPick = path.join(gitDir, "CHERRY_PICK_HEAD");
	const merge = path.join(gitDir, "MERGE_HEAD");
	const revert = path.join(gitDir, "REVERT_HEAD");
	let operation: GitOperationState["operation"] | undefined;
	const hasRebaseMerge = fs.existsSync(rebaseMerge);
	const hasRebaseApply = !hasRebaseMerge && fs.existsSync(rebaseApply);
	if (hasRebaseMerge || hasRebaseApply) operation = "rebase";
	else if (fs.existsSync(cherryPick)) operation = "cherry-pick";
	else if (fs.existsSync(revert)) operation = "revert";
	else if (fs.existsSync(merge)) operation = "merge";
	if (!operation) return undefined;
	try {
		const [branch, conflicts, status, diff] = await Promise.all([
			capture(
				repository,
				["symbolic-ref", "--short", "-q", "HEAD"],
				signal,
				3000,
			),
			capture(
				repository,
				["diff", "--name-only", "--diff-filter=U", "-z"],
				signal,
				5000,
			),
			capture(
				repository,
				["status", "--porcelain=v2", "--branch"],
				signal,
				5000,
			),
			capture(
				repository,
				["diff", "--no-ext-diff", "--unified=3", "--diff-filter=U"],
				signal,
				5000,
			),
		]);
		const rebaseHead =
			operation === "rebase"
				? hasRebaseMerge
					? rebaseMerge
					: rebaseApply
				: undefined;
		let source: string | undefined;
		let onto: string | undefined;
		if (rebaseHead) {
			try {
				source = fs
					.readFileSync(`${rebaseHead}/head-name`, "utf8")
					.trim()
					.replace(/^refs\/heads\//, "");
			} catch {
				source = undefined;
			}
			try {
				onto = fs.readFileSync(`${rebaseHead}/onto`, "utf8").trim();
			} catch {
				onto = undefined;
			}
		}
		return {
			operation,
			...(branch.stdout.trim() ? { current: branch.stdout.trim() } : {}),
			...(source ? { source } : {}),
			...(onto ? { onto } : {}),
			commits:
				operation === "cherry-pick"
					? readTodoCommits(gitDir, "sequencer/todo")
					: operation === "rebase"
						? readTodoCommits(gitDir, "rebase-merge/git-rebase-todo")
						: [],
			conflicts: conflicts.stdout.split("\0").filter(Boolean),
			status: truncateText(status.stdout, 16 * 1024).text,
			diff: truncateText(diff.stdout, 32 * 1024).text,
			truncated:
				status.truncated ||
				diff.truncated ||
				diff.stdout.length > 32 * 1024 ||
				status.stdout.length > 16 * 1024,
		};
	} catch {
		return {
			operation,
			commits: [],
			conflicts: [],
			status: "",
			diff: "",
			truncated: false,
		};
	}
}

function parseCherry(output: string) {
	const missing: string[] = [];
	const equivalent: string[] = [];
	for (const line of output.split("\n")) {
		const match = /^([+-])\s+([a-f0-9]{40,64})\b/.exec(line.trim());
		if (!match?.[2]) continue;
		(match[1] === "+" ? missing : equivalent).push(match[2]);
	}
	return { missing, equivalent };
}

export async function readGitCherryPlan(
	repository: string,
	source: string,
	signal: AbortSignal,
): Promise<GitCherryPlan> {
	const empty = {
		repository,
		source,
		targetCommits: [],
		sourceCommits: [],
		missing: [],
		present: [],
		merges: [],
		targetOnly: [],
	} as const;
	try {
		const current = await capture(
			repository,
			["symbolic-ref", "--short", "-q", "HEAD"],
			signal,
			3000,
		);
		const target = current.stdout.trim();
		if (!target) return { ...empty, note: "unavailable" };
		const [targetLog, sourceLog, cherry, reverseCherry, merges] =
			await Promise.all([
				readGitLogRef(repository, target, signal),
				readGitLogRef(repository, source, signal),
				capture(repository, ["cherry", target, source], signal, 10_000),
				capture(repository, ["cherry", source, target], signal, 10_000),
				capture(
					repository,
					["rev-list", "--merges", `${target}..${source}`],
					signal,
					10_000,
				),
			]);
		if (
			targetLog.note ||
			sourceLog.note ||
			cherry.code !== 0 ||
			reverseCherry.code !== 0
		)
			return { ...empty, target, note: "unavailable" };
		const forward = parseCherry(cherry.stdout);
		const reverse = parseCherry(reverseCherry.stdout);
		const missing = forward.missing;
		const equivalent = forward.equivalent;
		const present = [
			...new Set([
				...equivalent,
				...sourceLog.commits
					.map((commit) => commit.sha)
					.filter((sha) => !missing.includes(sha)),
			]),
		];
		return {
			repository,
			target,
			source,
			targetCommits: targetLog.commits,
			sourceCommits: sourceLog.commits,
			missing,
			present,
			merges: merges.stdout
				.split("\n")
				.map((line) => line.trim())
				.filter((sha) => /^[a-f0-9]{40,64}$/.test(sha))
				.slice(0, 50),
			targetOnly: reverse.missing,
		};
	} catch {
		return { ...empty, note: "unavailable" };
	}
}

export async function readGitCommit(
	repository: string,
	sha: string,
	signal: AbortSignal,
): Promise<GitCommitDetail> {
	const unavailable = (): GitCommitDetail => ({
		sha,
		shortSha: sha.slice(0, 8),
		subject: "",
		author: "",
		parents: [],
		body: "",
		files: [],
		diff: "",
		truncated: false,
		note: "unavailable",
	});
	try {
		const metadata = await capture(
			repository,
			[
				"show",
				"-s",
				"--date=iso-strict",
				"--format=%H%x00%h%x00%an%x00%ae%x00%aI%x00%P%x00%B",
				sha,
			],
			signal,
			32_768,
		);
		if (metadata.timedOut || metadata.code !== 0 || !metadata.stdout)
			return unavailable();
		const [
			full = "",
			shortSha = "",
			author = "",
			email = "",
			date = "",
			parents = "",
			body = "",
		] = metadata.stdout.split("\0");
		if (!full) return unavailable();
		const isStash = /^stash@\{\d{1,3}\}$/.test(sha);
		const [filesResult, diffResult] = await Promise.all([
			capture(
				repository,
				isStash
					? ["stash", "show", "--include-untracked", "--numstat", sha]
					: ["show", "--numstat", "--format=", sha],
				signal,
				64 * 1024,
			),
			capture(
				repository,
				isStash
					? [
							"stash",
							"show",
							"--include-untracked",
							"-p",
							"--no-ext-diff",
							"--no-textconv",
							"--unified=3",
							sha,
						]
					: [
							"show",
							"--no-ext-diff",
							"--no-textconv",
							"--unified=3",
							"--format=",
							sha,
						],
				signal,
				48 * 1024,
			),
		]);
		const files: GitCommitFile[] = [];
		for (const line of filesResult.stdout.split("\n")) {
			if (!line) continue;
			const [additions = "", deletions = "", ...rest] = line.split("\t");
			const path = rest.join("\t").trim();
			if (!path) continue;
			const added = Number(additions);
			const removed = Number(deletions);
			files.push({
				path,
				...(Number.isSafeInteger(added) ? { additions: added } : {}),
				...(Number.isSafeInteger(removed) ? { deletions: removed } : {}),
				...(additions === "-" && deletions === "-" ? { binary: true } : {}),
			});
			if (files.length >= 200) break;
		}
		const message = body.trim();
		return boundGitCommitDetail({
			sha: full,
			shortSha,
			subject: message.split("\n")[0] ?? "",
			author,
			email,
			date,
			parents: parents.split(" ").filter(Boolean),
			body: message,
			files,
			diff: diffResult.stdout,
			truncated:
				metadata.truncated || filesResult.truncated || diffResult.truncated,
		});
	} catch {
		return unavailable();
	}
}

/** Resolve one directory to its canonical Git family without creating state or
 * granting execution authorization. Worktree identity comes from Git itself. */
export async function readRepositoryFamily(
	directory: string,
	signal: AbortSignal,
): Promise<RepositoryFamily> {
	const requested = path.resolve(directory);
	const unavailable: RepositoryFamily = {
		requested,
		root: requested,
		directory: requested,
		commonDirectory: requested,
		prefix: "",
		worktrees: [],
		note: "unavailable",
	};
	try {
		const [top, common, prefix, gitDirectory] = await Promise.all([
			capture(directory, ["rev-parse", "--show-toplevel"], signal, 5000),
			capture(directory, ["rev-parse", "--git-common-dir"], signal, 5000),
			capture(directory, ["rev-parse", "--show-prefix"], signal, 5000),
			capture(directory, ["rev-parse", "--absolute-git-dir"], signal, 5000),
		]);
		if (top.code !== 0 || !top.stdout.trim()) return unavailable;
		const root = fs.realpathSync(top.stdout.trim());
		if (!fs.statSync(root).isDirectory()) return unavailable;
		const rawCommon = common.code === 0 ? common.stdout.trim() : "";
		// `--git-common-dir` is relative to the command working directory (the
		// requested checkout subdirectory), not to the worktree root.
		const commandDirectory = fs.realpathSync(directory);
		const commonDirectory = rawCommon
			? fs.realpathSync(path.resolve(commandDirectory, rawCommon))
			: fs.realpathSync(path.resolve(root, ".git"));
		const relativePrefix = (
			prefix.code === 0 ? prefix.stdout.trim() : ""
		).replace(/\/+$/, "");
		const appDirectory = path.resolve(root, relativePrefix);
		if (!fs.statSync(appDirectory).isDirectory()) return unavailable;
		const listed = await readGitWorktrees(root, signal);
		return {
			requested,
			root,
			directory: appDirectory,
			commonDirectory,
			...(gitDirectory.code === 0 &&
			gitDirectory.stdout.trim() &&
			fs.realpathSync(gitDirectory.stdout.trim()) === commonDirectory
				? { primarySource: root }
				: {}),
			prefix: relativePrefix,
			worktrees: listed.worktrees,
			...(listed.note ? { note: listed.note } : {}),
		};
	} catch {
		return unavailable;
	}
}

export async function readGitWorktrees(
	repository: string,
	signal: AbortSignal,
): Promise<GitWorktrees> {
	try {
		const listed = await capture(
			repository,
			["worktree", "list", "--porcelain"],
			signal,
			5000,
		);
		if (listed.timedOut || (listed.code !== 0 && !listed.stdout))
			return { repository, worktrees: [], note: "unavailable" };
		const root = gitPathContext(repository).root;
		const worktrees: GitWorktree[] = [];
		for (const block of listed.stdout.split("\n\n")) {
			if (!block.trim()) continue;
			const entry: GitWorktree = {
				path: "",
				detached: false,
				bare: false,
				main: worktrees.length === 0,
				current: false,
			};
			for (const line of block.split("\n")) {
				if (line.startsWith("worktree ")) entry.path = line.slice(9);
				else if (line.startsWith("HEAD ")) entry.head = line.slice(5);
				else if (line.startsWith("branch refs/heads/"))
					entry.branch = line.slice(18);
				else if (line === "detached") entry.detached = true;
				else if (line === "bare") entry.bare = true;
				else if (line.startsWith("locked"))
					entry.locked = line.slice(6).trim() || "locked";
				else if (line.startsWith("prunable"))
					entry.prunable = line.slice(8).trim() || "prunable";
			}
			if (!entry.path) continue;
			entry.current = entry.path === root;
			worktrees.push(entry);
			if (worktrees.length >= 100) break;
		}
		const primary = worktrees.find((entry) => entry.main);
		const heads = [
			...new Set(
				worktrees.flatMap((entry) => (entry.head ? [entry.head] : [])),
			),
		];
		const [headTimes, mergedRefs] = await Promise.all([
			heads.length
				? capture(
						root,
						["show", "-s", "--no-patch", "--format=%H%x00%cI", ...heads],
						signal,
						5000,
					)
				: Promise.resolve(undefined),
			primary
				? capture(
						primary.path,
						[
							"for-each-ref",
							"--merged=HEAD",
							"--format=%(refname:short)",
							"refs/heads",
						],
						signal,
						5000,
					)
				: Promise.resolve(undefined),
		]);
		const commitTimes = new Map<string, string>();
		if (headTimes && !headTimes.timedOut) {
			for (const line of headTimes.stdout.split("\n")) {
				const [head = "", at = ""] = line.split("\0");
				if (head && at && Number.isFinite(Date.parse(at)))
					commitTimes.set(head, at);
			}
		}
		const merged = new Set<string>();
		if (mergedRefs && !mergedRefs.timedOut) {
			for (const line of mergedRefs.stdout.split("\n")) {
				if (line.trim()) merged.add(line.trim());
			}
		}
		for (const entry of worktrees) {
			const updatedAt = entry.head ? commitTimes.get(entry.head) : undefined;
			if (updatedAt) entry.updatedAt = updatedAt;
			if (!entry.main && entry.branch && merged.has(entry.branch))
				entry.merged = true;
		}
		worktrees.sort((left, right) => {
			if (left.current !== right.current) return left.current ? -1 : 1;
			return left.path.localeCompare(right.path);
		});
		return { repository, worktrees };
	} catch {
		return { repository, worktrees: [], note: "unavailable" };
	}
}

function sanitizeRemoteUrl(value: string) {
	try {
		const parsed = new URL(value);
		if (
			(parsed.protocol === "https:" || parsed.protocol === "http:") &&
			(parsed.username || parsed.password)
		) {
			parsed.username = "";
			parsed.password = "";
			return parsed.toString();
		}
	} catch {
		// SSH/scp-like and local remote URLs are returned as-is.
	}
	return value;
}

export async function readGitRemotes(
	repository: string,
	signal: AbortSignal,
): Promise<GitRemotes> {
	try {
		const listed = await capture(repository, ["remote", "-v"], signal, 5000);
		if (listed.timedOut || (listed.code !== 0 && !listed.stdout))
			return { repository, remotes: [], note: "unavailable" };
		const byName = new Map<string, GitRemote>();
		for (const line of listed.stdout.split("\n")) {
			if (!line) continue;
			const match = /^(.*?)\t(.*) \((fetch|push)\)$/.exec(line);
			if (!match?.[1] || !match[2]) continue;
			const name = match[1];
			const url = sanitizeRemoteUrl(match[2]);
			const current = byName.get(name) ?? {
				name,
				fetchUrl: "",
			};
			if (match[3] === "fetch") current.fetchUrl = url;
			else if (url !== current.fetchUrl) current.pushUrl = url;
			byName.set(name, current);
		}
		return {
			repository,
			remotes: [...byName.values()]
				.filter((remote) => remote.fetchUrl)
				.sort((left, right) => left.name.localeCompare(right.name)),
		};
	} catch {
		return { repository, remotes: [], note: "unavailable" };
	}
}

export async function readGitTags(
	repository: string,
	signal: AbortSignal,
): Promise<GitTags> {
	try {
		const listed = await capture(
			repository,
			[
				"tag",
				"--list",
				"--format=%(refname:short)%00%(objectname)%00%(objecttype)%00%(creatordate:iso-strict)%00%(subject)",
			],
			signal,
			5000,
		);
		if (listed.timedOut || (listed.code !== 0 && !listed.stdout))
			return { repository, tags: [], note: "unavailable" };
		const tags: GitTag[] = [];
		for (const line of listed.stdout.split("\n")) {
			if (!line) continue;
			const [name = "", sha = "", type = "", date = "", subject = ""] =
				line.split("\0");
			if (!name || !sha) continue;
			tags.push({
				name,
				sha,
				annotated: type === "tag",
				...(date ? { date } : {}),
				...(subject ? { subject } : {}),
			});
			if (tags.length >= 200) break;
		}
		return { repository, tags };
	} catch {
		return { repository, tags: [], note: "unavailable" };
	}
}

export async function readGitStashes(
	repository: string,
	signal: AbortSignal,
): Promise<GitStashes> {
	try {
		const listed = await capture(
			repository,
			["stash", "list", "--format=%gd%x00%ci%x00%gs"],
			signal,
			5000,
		);
		if (listed.timedOut || (listed.code !== 0 && !listed.stdout))
			return { repository, stashes: [], note: "unavailable" };
		const stashes: GitStash[] = [];
		for (const line of listed.stdout.split("\n")) {
			if (!line) continue;
			const [ref = "", date = "", subject = ""] = line.split("\0");
			const match = /^stash@\{(\d+)\}$/.exec(ref);
			if (!match?.[1]) continue;
			const details = /^(?:On|WIP on) ([^:]+): ?(.*)$/.exec(subject);
			stashes.push({
				index: Number(match[1]),
				ref,
				...(details?.[1] ? { branch: details[1] } : {}),
				message: details?.[2] || subject,
				...(date ? { date } : {}),
			});
			if (stashes.length >= 100) break;
		}
		return { repository, stashes };
	} catch {
		return { repository, stashes: [], note: "unavailable" };
	}
}

function redactRemoteCredentials(value: string) {
	return value.replace(/(https?:\/\/)[^/@\s]+@/gi, "$1");
}

function redactSecret(value: string, secret: string | undefined) {
	return secret ? value.split(secret).join("[REDACTED]") : value;
}

/** Build a private, one-shot SSH askpass helper. The passphrase is written to
 * a 0600 file inside a 0700 temporary directory and is never placed in argv. */
export function createSshAskpass(passphrase: string) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "env-mcp-askpass-"));
	fs.chmodSync(directory, 0o700);
	const passphraseFile = path.join(directory, "passphrase");
	fs.writeFileSync(passphraseFile, passphrase, { mode: 0o600 });
	fs.chmodSync(passphraseFile, 0o600);
	const script = path.join(directory, "askpass.sh");
	fs.writeFileSync(script, '#!/bin/sh\ncat "$ENV_MCP_SSH_PASSPHRASE_FILE"\n', {
		mode: 0o700,
	});
	fs.chmodSync(script, 0o700);
	return {
		env: {
			SSH_ASKPASS: script,
			SSH_ASKPASS_REQUIRE: "force",
			DISPLAY: process.env.DISPLAY || ":0",
			ENV_MCP_SSH_PASSPHRASE_FILE: passphraseFile,
		},
		cleanup: () => {
			try {
				fs.rmSync(directory, { recursive: true, force: true });
			} catch {
				// The temporary directory remains private to the service user.
			}
		},
	};
}

const passphraseRequiredPattern =
	/Enter passphrase|incorrect passphrase|passphrase.*(?:key|supplied)|Permission denied \(publickey\)|No such device or address|Load key .*passphrase/i;

async function hasCustomSshCommand(repository: string, signal: AbortSignal) {
	if (process.env.GIT_SSH_COMMAND || process.env.GIT_SSH) return true;
	const configured = await capture(
		repository,
		["config", "--get", "core.sshCommand"],
		signal,
		1000,
	);
	return configured.code === 0 && configured.stdout.trim().length > 0;
}

async function sshEnvForRemote(
	repository: string,
	signal: AbortSignal,
	passphrase?: string,
) {
	const customSsh = await hasCustomSshCommand(repository, signal);
	if (passphrase) {
		const askpass = createSshAskpass(passphrase);
		return {
			env: {
				...askpass.env,
				...(!customSsh
					? { GIT_SSH_COMMAND: "ssh -o BatchMode=no -o ConnectTimeout=10" }
					: {}),
			},
			cleanup: askpass.cleanup,
		};
	}
	return {
		env: {
			SSH_ASKPASS_REQUIRE: "never",
			...(!customSsh
				? { GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=10" }
				: {}),
		},
		cleanup: () => {},
	};
}

function reasonFrom(output: string, remoteAction = false) {
	if (remoteAction && passphraseRequiredPattern.test(output))
		return "passphrase-required";
	if (
		remoteAction &&
		/Authentication failed|Permission denied|could not read Username|terminal prompts disabled/i.test(
			output,
		)
	)
		return "authentication-required";
	if (
		remoteAction &&
		/does not appear to be a git repository|Could not read from remote/i.test(
			output,
		)
	)
		return "remote-unavailable";
	if (
		/already checked out at|is already checked out|already used by worktree/i.test(
			output,
		)
	)
		return "branch-in-use";
	if (/contains modified or untracked files|would be overwritten/i.test(output))
		return "dirty-worktree";
	if (/already exists/i.test(output)) return "path-exists";
	if (/is a main working tree|is the current working tree/i.test(output))
		return "current-worktree";
	if (/locked working tree/i.test(output)) return "worktree-locked";
	if (
		/not a valid|did not match|unknown revision|invalid reference/i.test(output)
	)
		return "branch-not-found";
	return undefined;
}

export async function runGitAction(
	repository: string,
	request: GitActionRequest,
	signal: AbortSignal,
): Promise<GitActionOutcome> {
	if (request.action === "conflict-abort") {
		const state = await readGitOperation(repository, signal);
		if (!state)
			return {
				repository,
				action: request.action,
				status: "refused",
				output: "",
				truncated: false,
				reason: "no-conflict",
			};
		const args =
			state.operation === "cherry-pick"
				? ["cherry-pick", "--abort"]
				: state.operation === "rebase"
					? ["rebase", "--abort"]
					: state.operation === "revert"
						? ["revert", "--abort"]
						: ["merge", "--abort"];
		const result = await capture(repository, args, signal, 60_000);
		const output = redactRemoteCredentials(
			[result.stdout, result.stderr]
				.filter((value) => value.trim())
				.join("\n")
				.trim(),
		);
		return {
			repository,
			action: request.action,
			status: result.code === 0 ? "completed" : "failed",
			output,
			truncated: result.truncated,
			operation: state.operation,
			...(result.code === 0
				? {}
				: { reason: result.timedOut ? "timeout" : "git-failed" }),
		};
	}
	let args: string[];
	let timeoutMs: number;
	switch (request.action) {
		case "fetch":
			args = ["fetch"];
			timeoutMs = 60_000;
			break;
		case "pull":
			args = ["pull", "--ff-only"];
			timeoutMs = 60_000;
			break;
		case "checkout":
			args = ["switch", request.branch];
			timeoutMs = 30_000;
			break;
		case "checkout-remote":
			args = [
				"switch",
				"--track",
				"-c",
				request.local ?? request.branch.split("/").slice(1).join("/"),
				request.branch,
			];
			timeoutMs = 30_000;
			break;
		case "branch-delete":
			args = ["branch", "-d", request.branch];
			timeoutMs = 30_000;
			break;
		case "remote-add":
			args = ["remote", "add", request.name, request.url];
			timeoutMs = 30_000;
			break;
		case "remote-remove":
			args = ["remote", "remove", request.name];
			timeoutMs = 30_000;
			break;
		case "stage":
			args = ["add", "--", request.path];
			timeoutMs = 15_000;
			break;
		case "unstage":
			args = ["restore", "--staged", "--", request.path];
			timeoutMs = 15_000;
			break;
		case "stage-all":
			args = ["add", "-A"];
			timeoutMs = 30_000;
			break;
		case "unstage-all":
			args = ["reset"];
			timeoutMs = 15_000;
			break;
		case "worktree-add":
			args = ["worktree", "add"];
			if (request.create) args.push("-b", request.branch);
			args.push(request.path);
			if (!request.create) args.push(request.branch);
			timeoutMs = 30_000;
			break;
		case "worktree-remove":
			args = ["worktree", "remove", request.path];
			timeoutMs = 30_000;
			break;
		case "cherry-pick":
			args = ["cherry-pick", "--empty=drop", ...request.commits];
			timeoutMs = 120_000;
			break;
	}
	try {
		const isRemoteAction =
			request.action === "fetch" || request.action === "pull";
		const passphrase = isRemoteAction ? request.passphrase : undefined;
		const ssh = isRemoteAction
			? await sshEnvForRemote(repository, signal, passphrase)
			: undefined;
		let result: Awaited<ReturnType<typeof capture>>;
		try {
			result = await capture(repository, args, signal, timeoutMs, ssh?.env);
		} finally {
			ssh?.cleanup();
		}
		const output = redactSecret(
			redactRemoteCredentials(
				[result.stdout, result.stderr]
					.filter((value) => value.trim())
					.join("\n")
					.trim(),
			),
			passphrase,
		);
		let reason = result.timedOut
			? "timeout"
			: result.code === 0
				? undefined
				: (reasonFrom(output, isRemoteAction) ?? "git-failed");
		const state =
			request.action === "cherry-pick" && result.code !== 0
				? await readGitOperation(repository, signal)
				: undefined;
		if (state?.operation === "cherry-pick") reason = "cherry-pick-conflict";
		return {
			repository,
			action: request.action,
			status: result.code === 0 ? "completed" : "failed",
			output,
			truncated: result.truncated,
			...(reason ? { reason } : {}),
			...(state
				? { operation: state.operation, conflicts: state.conflicts }
				: {}),
			...(request.action === "checkout" ||
			request.action === "checkout-remote" ||
			request.action === "branch-delete"
				? {
						branch:
							request.action === "checkout-remote"
								? (request.local ?? request.branch)
								: request.branch,
					}
				: request.action === "worktree-add"
					? { branch: request.branch, path: request.path }
					: request.action === "worktree-remove"
						? { path: request.path }
						: request.action === "cherry-pick"
							? { branch: request.branch }
							: {}),
		};
	} catch {
		return {
			repository,
			action: request.action,
			status: "failed",
			output: "",
			truncated: false,
			reason: "unavailable",
		};
	}
}

function writeReason(action: GitWriteRequest["action"], output: string) {
	const pushAction =
		action === "push" || action === "push-force" || action === "push-tag";
	if (action === "merge" && /CONFLICT|Automatic merge failed/i.test(output))
		return "merge-conflict";
	if (
		(action === "rebase" || action === "rebase-interactive") &&
		/CONFLICT|could not apply|Resolve all conflicts/i.test(output)
	)
		return "rebase-conflict";
	if (
		action === "revert" &&
		/CONFLICT|could not revert|Resolve all conflicts/i.test(output)
	)
		return "revert-conflict";
	if (
		pushAction &&
		/Enter passphrase|incorrect passphrase|passphrase.*(?:key|supplied)|Permission denied \(publickey\)|No such device or address|Load key .*passphrase/i.test(
			output,
		)
	)
		return "passphrase-required";
	if (
		pushAction &&
		/Authentication failed|Permission denied|could not read Username|terminal prompts disabled/i.test(
			output,
		)
	)
		return "authentication-required";
	if (
		pushAction &&
		/does not appear to be a git repository|Could not read from remote/i.test(
			output,
		)
	)
		return "remote-unavailable";
	if (
		(action === "push" || action === "push-force") &&
		/rejected|non-fast-forward|failed to push/i.test(output)
	)
		return "push-rejected";
	if (action === "push-force" && /stale info|force-with-lease/i.test(output))
		return "force-lease-stale";
	if (action === "rebase-abort" && /no rebase in progress/i.test(output))
		return "no-rebase";
	if (
		(action === "commit-amend" || action === "commit-amend-paths") &&
		/nothing to amend|no commit to amend/i.test(output)
	)
		return "nothing-to-amend";
	if (
		(action === "commit" ||
			action === "commit-all" ||
			action === "commit-paths" ||
			action === "commit-amend" ||
			action === "commit-amend-paths") &&
		/nothing to commit|no changes added|nothing added to commit/i.test(output)
	)
		return "nothing-to-commit";
	if (
		(action === "commit" ||
			action === "commit-all" ||
			action === "commit-paths" ||
			action === "commit-amend" ||
			action === "commit-amend-paths") &&
		/Please tell me who you are|Author identity unknown/i.test(output)
	)
		return "identity-missing";
	if (action === "stash" && /No local changes/i.test(output))
		return "nothing-to-stash";
	if (action === "tag" && /already exists/i.test(output)) return "tag-exists";
	if (action === "tag-delete" && /not found|did not match/i.test(output))
		return "tag-not-found";
	if (
		(action === "stash-pop" ||
			action === "stash-apply" ||
			action === "stash-drop") &&
		/no stash entries|not a valid reference/i.test(output)
	)
		return "stash-not-found";
	if (action === "branch-rename" && /already exists/i.test(output))
		return "branch-exists";
	if (action === "remote-set-url" && /No such remote/i.test(output))
		return "remote-not-found";
	return undefined;
}

/** Compute the exact sequence of custom messages corresponding 1-to-1 with
 * `git rebase -i`'s `GIT_EDITOR` invocations: one per `reword`, and one at the
 * end of each contiguous `squash`/`fixup` chain (ignoring `drop`) containing at
 * least one `squash`. `undefined` leaves Git's default message untouched. */
export function interactiveRebaseEditorMessages(
	entries: readonly GitRebaseTodoEntry[],
): (string | undefined)[] {
	const kept = entries.filter((entry) => entry.action !== "drop");
	const messages: (string | undefined)[] = [];
	let i = 0;
	while (i < kept.length) {
		const entry = kept[i];
		if (!entry) break;
		if (entry.action === "reword") {
			const msg = entry.message?.trim();
			messages.push(msg || undefined);
			i += 1;
			continue;
		}
		if (entry.action === "squash" || entry.action === "fixup") {
			let hasSquash = false;
			const custom: string[] = [];
			while (
				i < kept.length &&
				(kept[i]?.action === "squash" || kept[i]?.action === "fixup")
			) {
				const curr = kept[i];
				if (curr?.action === "squash") {
					hasSquash = true;
					const msg = curr.message?.trim();
					if (msg) custom.push(msg);
				}
				i += 1;
			}
			if (hasSquash) {
				messages.push(custom.length ? custom.join("\n\n") : undefined);
			}
			continue;
		}
		i += 1;
	}
	return messages;
}

function createInteractiveRebaseEnv(entries: readonly GitRebaseTodoEntry[]) {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "env-mcp-rebase-"));
	fs.chmodSync(directory, 0o700);
	const todoFile = path.join(directory, "todo");
	const todoLines = entries.map((entry) => `${entry.action} ${entry.sha}`);
	fs.writeFileSync(todoFile, `${todoLines.join("\n")}\n`, { mode: 0o600 });
	fs.writeFileSync(path.join(directory, "counter"), "0\n", { mode: 0o600 });
	const editorMessages = interactiveRebaseEditorMessages(entries);
	for (let idx = 0; idx < editorMessages.length; idx += 1) {
		const message = editorMessages[idx];
		if (message) {
			fs.writeFileSync(path.join(directory, `msg_${idx}`), `${message}\n`, {
				mode: 0o600,
			});
		}
	}
	const seqScript = path.join(directory, "sequence-editor.sh");
	fs.writeFileSync(seqScript, '#!/bin/sh\ncp "$ENV_MCP_REBASE_TODO" "$1"\n', {
		mode: 0o700,
	});
	fs.chmodSync(seqScript, 0o700);
	const msgScript = path.join(directory, "msg-editor.sh");
	fs.writeFileSync(
		msgScript,
		[
			"#!/bin/sh",
			'n=$(cat "$ENV_MCP_REBASE_DIR/counter")',
			'echo $((n + 1)) > "$ENV_MCP_REBASE_DIR/counter"',
			'if [ -f "$ENV_MCP_REBASE_DIR/msg_$n" ]; then',
			'  cp "$ENV_MCP_REBASE_DIR/msg_$n" "$1"',
			"fi",
			"",
		].join("\n"),
		{ mode: 0o700 },
	);
	fs.chmodSync(msgScript, 0o700);
	return {
		env: {
			GIT_SEQUENCE_EDITOR: 'sh "$ENV_MCP_REBASE_DIR/sequence-editor.sh"',
			GIT_EDITOR: 'sh "$ENV_MCP_REBASE_DIR/msg-editor.sh"',
			ENV_MCP_REBASE_TODO: todoFile,
			ENV_MCP_REBASE_DIR: directory,
		},
		cleanup: () => {
			try {
				fs.rmSync(directory, { recursive: true, force: true });
			} catch {
				// Temporary directory remains private to the service user.
			}
		},
	};
}

export async function runGitWrite(
	repository: string,
	request: GitWriteRequest,
	signal: AbortSignal,
): Promise<GitActionOutcome> {
	try {
		if (request.action === "discard-paths") {
			const literalEnv = { GIT_LITERAL_PATHSPECS: "1" };
			const changes = await readGitChanges(repository, signal);
			if (changes.note) {
				return {
					repository,
					action: request.action,
					status: "failed",
					output: "",
					truncated: false,
					reason: "unavailable",
				};
			}
			const byPath = new Map(
				changes.changes.map((change) => [change.path, change]),
			);
			const headCheck = await capture(
				repository,
				["rev-parse", "--verify", "HEAD"],
				signal,
				3000,
			);
			const hasHead = headCheck.code === 0;
			const untracked: string[] = [];
			const nonUntracked: string[] = [];
			const renameSources: string[] = [];
			for (const file of request.paths) {
				const change = byPath.get(file);
				if (change?.kind === "untracked") {
					untracked.push(file);
				} else {
					nonUntracked.push(file);
					if (change?.kind === "renamed" && change.originalPath) {
						renameSources.push(change.originalPath);
					}
				}
			}
			const inHead = new Set<string>();
			if (hasHead && (nonUntracked.length > 0 || renameSources.length > 0)) {
				const candidates = [...new Set([...nonUntracked, ...renameSources])];
				const lsRes = await capture(
					repository,
					["ls-tree", "--name-only", "-z", "HEAD", "--", ...candidates],
					signal,
					10_000,
					literalEnv,
				);
				if (lsRes.code !== 0 || lsRes.truncated) {
					return {
						repository,
						action: request.action,
						status: "failed",
						output: redactRemoteCredentials(lsRes.stderr.trim()),
						truncated: lsRes.truncated,
						reason: lsRes.timedOut ? "timeout" : "git-failed",
					};
				}
				for (const entry of lsRes.stdout.split("\0")) {
					if (entry) inHead.add(entry);
				}
			}
			const toRemove: string[] = [];
			const toRestoreSet = new Set<string>();
			for (const file of nonUntracked) {
				if (inHead.has(file)) {
					toRestoreSet.add(file);
				} else {
					toRemove.push(file);
				}
			}
			for (const src of renameSources) {
				if (inHead.has(src)) {
					toRestoreSet.add(src);
				}
			}
			const toRestore = [...toRestoreSet];
			const steps: string[][] = [];
			if (toRemove.length > 0) {
				steps.push(["rm", "-f", "--ignore-unmatch", "--", ...toRemove]);
			}
			if (toRestore.length > 0) {
				steps.push([
					"restore",
					"--source=HEAD",
					"--staged",
					"--worktree",
					"--",
					...toRestore,
				]);
			}
			if (untracked.length > 0) {
				steps.push(["clean", "-fd", "--", ...untracked]);
			}
			const outputs: string[] = [];
			let truncated = false;
			for (const step of steps) {
				const stepRes = await capture(
					repository,
					step,
					signal,
					30_000,
					literalEnv,
				);
				truncated = truncated || stepRes.truncated;
				const text = redactRemoteCredentials(
					[stepRes.stdout, stepRes.stderr]
						.filter((value) => value.trim())
						.join("\n")
						.trim(),
				);
				if (text) outputs.push(text);
				if (stepRes.code !== 0) {
					return {
						repository,
						action: request.action,
						status: "failed",
						output: outputs.join("\n"),
						truncated,
						reason: stepRes.timedOut ? "timeout" : "git-failed",
					};
				}
			}
			return {
				repository,
				action: request.action,
				status: "completed",
				output: outputs.join("\n"),
				truncated,
			};
		}
		const stagesAll =
			request.action === "commit-all" || request.action === "commit-amend";
		const stagesPaths =
			request.action === "commit-paths" ||
			request.action === "commit-amend-paths";
		if (stagesAll || stagesPaths) {
			const staged = await capture(
				repository,
				stagesPaths ? ["add", "-A", "--", ...request.paths] : ["add", "-A"],
				signal,
				30_000,
			);
			if (staged.code !== 0) {
				const output = redactRemoteCredentials(staged.stderr.trim());
				return {
					repository,
					action: request.action,
					status: "failed",
					output,
					truncated: staged.truncated,
					reason: staged.timedOut ? "timeout" : "git-failed",
				};
			}
		}
		const lease = request.action === "push-force" ? request.lease : undefined;
		if (request.action === "push-force" && !lease)
			return {
				repository,
				action: request.action,
				status: "failed",
				output: "",
				truncated: false,
				reason: "force-lease-missing",
			};
		const { args, timeoutMs } = gitWriteArgs(request, lease);
		const isRemoteWrite =
			request.action === "push" ||
			request.action === "push-force" ||
			request.action === "push-tag";
		const passphrase = isRemoteWrite ? request.passphrase : undefined;
		const ssh = isRemoteWrite
			? await sshEnvForRemote(repository, signal, passphrase)
			: undefined;
		const rebaseEnv =
			request.action === "rebase-interactive"
				? createInteractiveRebaseEnv(request.entries)
				: undefined;
		const literalEnv =
			request.action === "stash" && request.paths?.length
				? { GIT_LITERAL_PATHSPECS: "1" }
				: undefined;
		const execEnv =
			ssh?.env || rebaseEnv?.env || literalEnv
				? { ...ssh?.env, ...rebaseEnv?.env, ...literalEnv }
				: undefined;
		let result: Awaited<ReturnType<typeof capture>>;
		try {
			result = await capture(repository, args, signal, timeoutMs, execEnv);
		} finally {
			ssh?.cleanup();
			rebaseEnv?.cleanup();
		}
		const output = redactSecret(
			redactRemoteCredentials(
				[result.stdout, result.stderr]
					.filter((value) => value.trim())
					.join("\n")
					.trim(),
			),
			passphrase,
		);
		const reason = result.timedOut
			? "timeout"
			: result.code === 0
				? undefined
				: (writeReason(request.action, output) ?? "git-failed");
		let head: string | undefined;
		if (
			(request.action === "commit" ||
				request.action === "commit-all" ||
				request.action === "commit-paths" ||
				request.action === "commit-amend" ||
				request.action === "commit-amend-paths" ||
				request.action === "reword" ||
				request.action === "rebase-interactive") &&
			result.code === 0
		) {
			const resolved = await capture(
				repository,
				["rev-parse", "HEAD"],
				signal,
				3000,
			);
			if (resolved.code === 0) head = resolved.stdout.trim() || undefined;
		}
		const conflictState =
			result.code !== 0 &&
			(request.action === "rebase" ||
				request.action === "rebase-interactive" ||
				request.action === "merge" ||
				request.action === "revert")
				? await readGitOperation(repository, signal)
				: undefined;
		return {
			repository,
			action: request.action,
			status: result.code === 0 ? "completed" : "failed",
			output,
			truncated: result.truncated,
			...(reason ? { reason } : {}),
			...(conflictState
				? {
						operation: conflictState.operation,
						conflicts: conflictState.conflicts,
					}
				: {}),
			...(request.action === "push" ||
			request.action === "branch-rename" ||
			request.action === "branch-create"
				? {
						branch: request.action === "push" ? request.branch : request.name,
					}
				: {}),
			...(head ? { head } : {}),
		};
	} catch {
		return {
			repository,
			action: request.action,
			status: "failed",
			output: "",
			truncated: false,
			reason: "unavailable",
		};
	}
}
