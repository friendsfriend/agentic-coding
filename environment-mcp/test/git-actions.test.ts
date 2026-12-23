import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	createSshAskpass,
	readGitBranches,
	readGitCherryPlan,
	readGitCommit,
	readGitLog,
	readGitOperation,
	readGitReflog,
	readGitWorktrees,
} from "../src/adapters/process/git-actions.ts";
import type { GitWriteRequest } from "../src/domain/git-actions.ts";
import { createGitActionService } from "../src/services/git-action-service.ts";

function git(repository: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", repository, ...args], {
		stdout: "pipe",
		stderr: "pipe",
	});
	if (child.exitCode !== 0)
		throw new Error(`Fixture git ${args.join(" ")} failed: ${child.stderr}`);
	return child.stdout.toString().trim();
}

function repository(root: string) {
	const directory = path.join(root, "repo");
	fs.mkdirSync(directory);
	git(directory, "init", "--quiet", "--initial-branch=main");
	// Disposable local identity; do not inherit signing or hooks from the user.
	fs.appendFileSync(
		path.join(directory, ".git", "config"),
		"\n[user]\nname = Fixture\nemail = fixture@example.invalid\n[commit]\ngpgsign = false\n[tag]\ngpgsign = false\n[core]\nhooksPath = /dev/null\n",
	);
	return directory;
}

const signal = () => new AbortController().signal;

async function confirmed(
	service: ReturnType<typeof createGitActionService>,
	directory: string,
	request: GitWriteRequest,
	requestId: string,
) {
	const preview = await service.write(
		directory,
		request,
		requestId,
		undefined,
		signal(),
	);
	if (preview.status !== "confirmation-required")
		throw new Error("Expected a confirmation preview");
	return service.write(directory, request, requestId, preview.digest, signal());
}

test("confirmed writes preserve marked paths, replay once and refuse unsafe changes", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-write-")),
	);
	try {
		const repo = repository(root);
		const service = createGitActionService();
		fs.writeFileSync(path.join(repo, "a.txt"), "a\n");
		fs.writeFileSync(path.join(repo, "b.txt"), "b\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "base");
		git(repo, "branch", "feature");

		const request: GitWriteRequest = { action: "tag", name: "v1" };
		const preview = await service.write(
			repo,
			request,
			"tag",
			undefined,
			signal(),
		);
		expect(preview.status).toBe("confirmation-required");
		if (preview.status !== "confirmation-required")
			throw new Error("Missing preview");
		expect(git(repo, "tag", "--list")).toBe("");
		const tagged = await service.write(
			repo,
			request,
			"tag",
			preview.digest,
			signal(),
		);
		expect(tagged).toMatchObject({
			status: "completed",
			outcome: { status: "completed" },
		});
		expect(
			await service.write(repo, request, "tag", preview.digest, signal()),
		).toMatchObject({ status: "replayed" });
		const other = { action: "tag" as const, name: "v2" };
		const conflict = await service.write(
			repo,
			other,
			"tag",
			undefined,
			signal(),
		);
		if (conflict.status !== "confirmation-required")
			throw new Error("Missing preview");
		await expect(
			service.write(repo, other, "tag", conflict.digest, signal()),
		).rejects.toMatchObject({ code: "request-conflict" });
		expect(git(repo, "tag", "--list")).toBe("v1");

		fs.writeFileSync(path.join(repo, "a.txt"), "a changed\n");
		fs.writeFileSync(path.join(repo, "b.txt"), "b changed\n");
		fs.writeFileSync(path.join(repo, "c.txt"), "c new\n");
		expect(
			await service.run(repo, { action: "stage", path: "b.txt" }, signal()),
		).toMatchObject({ status: "completed" });
		expect(
			await service.run(repo, { action: "unstage", path: "b.txt" }, signal()),
		).toMatchObject({ status: "completed" });
		expect(
			await service.run(repo, { action: "unstage", path: "b.txt" }, signal()),
		).toMatchObject({ status: "refused", reason: "not-staged" });
		expect(
			await confirmed(
				service,
				repo,
				{
					action: "commit-paths",
					paths: ["a.txt", "c.txt"],
					message: "only marked",
				},
				"marked",
			),
		).toMatchObject({ status: "completed", outcome: { status: "completed" } });
		expect(git(repo, "show", "--name-only", "--format=", "HEAD")).toBe(
			"a.txt\nc.txt",
		);
		expect(git(repo, "status", "--porcelain")).toBe("M b.txt");
		expect(
			await confirmed(
				service,
				repo,
				{ action: "commit", message: "must not commit unmarked changes" },
				"nothing-staged",
			),
		).toMatchObject({
			outcome: { status: "refused", reason: "nothing-staged" },
		});

		fs.writeFileSync(path.join(repo, "a.txt"), "amended a\n");
		expect(
			await confirmed(
				service,
				repo,
				{
					action: "commit-amend-paths",
					paths: ["a.txt"],
					message: "amended marked",
				},
				"amend",
			),
		).toMatchObject({ status: "completed", outcome: { status: "completed" } });
		expect(git(repo, "rev-list", "--count", "HEAD")).toBe("2");
		expect(git(repo, "show", "HEAD:a.txt")).toBe("amended a");
		expect(git(repo, "show", "HEAD:b.txt")).toBe("b");
		expect(git(repo, "status", "--porcelain")).toBe("M b.txt");
		expect(
			await confirmed(
				service,
				repo,
				{ action: "merge", branch: "feature" },
				"dirty-merge",
			),
		).toMatchObject({
			outcome: { status: "refused", reason: "dirty-worktree" },
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("checkout and worktree removal refuse dirty or current worktrees", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-worktree-")),
	);
	try {
		const repo = repository(root);
		const linked = path.join(root, "linked");
		const service = createGitActionService();
		git(repo, "commit", "--allow-empty", "--quiet", "-m", "base");
		git(repo, "branch", "feature");
		expect(
			await service.run(
				repo,
				{ action: "checkout", branch: "feature" },
				signal(),
			),
		).toMatchObject({ status: "completed" });
		fs.writeFileSync(path.join(repo, "dirty.txt"), "dirty\n");
		expect(
			await service.run(repo, { action: "checkout", branch: "main" }, signal()),
		).toMatchObject({ status: "refused", reason: "dirty-worktree" });
		expect(git(repo, "branch", "--show-current")).toBe("feature");
		fs.rmSync(path.join(repo, "dirty.txt"));
		expect(
			await service.run(
				repo,
				{ action: "worktree-add", path: linked, branch: "main", create: false },
				signal(),
			),
		).toMatchObject({ status: "completed" });
		const listed = await readGitWorktrees(repo, signal());
		expect(listed.worktrees).toEqual([
			expect.objectContaining({ path: repo, current: true, main: true }),
			expect.objectContaining({
				path: linked,
				current: false,
				main: false,
				merged: true,
			}),
		]);
		expect(listed.worktrees[1]?.updatedAt).toBeString();
		fs.writeFileSync(path.join(linked, "dirty.txt"), "dirty\n");
		expect(
			await service.run(
				repo,
				{ action: "worktree-remove", path: linked },
				signal(),
			),
		).toMatchObject({ status: "refused", reason: "dirty-worktree" });
		expect(fs.existsSync(path.join(linked, "dirty.txt"))).toBe(true);
		expect(
			await service.run(
				repo,
				{ action: "worktree-remove", path: repo },
				signal(),
			),
		).toMatchObject({ status: "refused", reason: "current-worktree" });
		fs.rmSync(path.join(linked, "dirty.txt"));
		expect(
			await service.run(
				repo,
				{ action: "worktree-remove", path: linked },
				signal(),
			),
		).toMatchObject({ status: "completed" });
		expect(fs.existsSync(linked)).toBe(false);
		expect(
			await service.run(
				repo,
				{ action: "branch-delete", branch: "feature" },
				signal(),
			),
		).toMatchObject({ status: "refused", reason: "current-branch" });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("force pushes freeze the lease, require fresh confirmation after changes and abort rebase conflicts", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-force-")),
	);
	try {
		const repo = repository(root);
		const remote = path.join(root, "remote.git");
		fs.mkdirSync(remote);
		git(remote, "init", "--bare", "--quiet", "--initial-branch=main");
		const service = createGitActionService();
		fs.writeFileSync(path.join(repo, "file.txt"), "one\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "one");
		const one = git(repo, "rev-parse", "HEAD");
		git(repo, "remote", "add", "origin", remote);
		git(repo, "push", "--quiet", "-u", "origin", "main");
		fs.writeFileSync(path.join(repo, "file.txt"), "two\n");
		git(repo, "commit", "--quiet", "-am", "two");
		const two = git(repo, "rev-parse", "HEAD");
		git(repo, "push", "--quiet");
		git(repo, "reset", "--hard", "--quiet", one);
		const request: GitWriteRequest = {
			action: "push-force",
			branch: "main",
			remote: "origin",
		};
		expect(await confirmed(service, repo, request, "force")).toMatchObject({
			outcome: { status: "completed", action: "push-force" },
		});
		expect(git(remote, "rev-parse", "main")).toBe(one);

		git(repo, "update-ref", "refs/remotes/origin/main", two);
		const preview = await service.write(
			repo,
			request,
			"moving",
			undefined,
			signal(),
		);
		if (preview.status !== "confirmation-required")
			throw new Error("Missing preview");
		git(repo, "update-ref", "refs/remotes/origin/main", one);
		expect(
			await service.write(repo, request, "moving", preview.digest, signal()),
		).toMatchObject({
			status: "confirmation-required",
			intent: { target: expect.stringContaining(one.slice(0, 8)) },
		});
		git(repo, "branch", "no-upstream");
		await expect(
			confirmed(
				service,
				repo,
				{ action: "push-force", branch: "no-upstream", remote: "origin" },
				"missing-lease",
			),
		).rejects.toMatchObject({ code: "force-lease-missing" });

		git(repo, "switch", "--quiet", "-c", "topic");
		fs.writeFileSync(path.join(repo, "file.txt"), "topic\n");
		git(repo, "commit", "--quiet", "-am", "topic");
		git(repo, "switch", "--quiet", "main");
		fs.writeFileSync(path.join(repo, "file.txt"), "main\n");
		git(repo, "commit", "--quiet", "-am", "main");
		git(repo, "switch", "--quiet", "topic");
		const rebase = Bun.spawnSync(["git", "-C", repo, "rebase", "main"], {
			stdout: "ignore",
			stderr: "ignore",
		});
		expect(rebase.exitCode).not.toBe(0);
		expect(
			await confirmed(service, repo, { action: "rebase-abort" }, "abort"),
		).toMatchObject({ outcome: { status: "completed" } });
		expect(git(repo, "status", "--porcelain")).toBe("");
		expect(git(repo, "branch", "--show-current")).toBe("topic");
		expect(
			await confirmed(service, repo, { action: "rebase-abort" }, "no-rebase"),
		).toMatchObject({ outcome: { status: "refused", reason: "no-rebase" } });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("cherry-pick plans apply missing commits and report conflicts without losing abort recovery", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-cherry-")),
	);
	try {
		const repo = repository(root);
		const service = createGitActionService();
		fs.writeFileSync(path.join(repo, "shared.txt"), "base\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "base");
		git(repo, "switch", "--quiet", "-c", "feature");
		fs.writeFileSync(path.join(repo, "feature.txt"), "feature\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "feature work");
		const featureSha = git(repo, "rev-parse", "HEAD");
		git(repo, "switch", "--quiet", "main");
		fs.writeFileSync(path.join(repo, "main.txt"), "main\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "main work");
		const mainSha = git(repo, "rev-parse", "HEAD");
		const plan = await readGitCherryPlan(repo, "feature", signal());
		expect(plan.missing).toContain(featureSha);
		expect(plan.targetOnly).toContain(mainSha);
		expect(
			await service.run(
				repo,
				{ action: "cherry-pick", branch: "feature", commits: [featureSha] },
				signal(),
			),
		).toMatchObject({ status: "completed" });
		expect(fs.readFileSync(path.join(repo, "feature.txt"), "utf8")).toBe(
			"feature\n",
		);
		const after = await readGitCherryPlan(repo, "feature", signal());
		expect(after.missing).not.toContain(featureSha);
		expect(after.present).toContain(featureSha);

		git(repo, "switch", "--quiet", "feature");
		fs.writeFileSync(path.join(repo, "shared.txt"), "feature\n");
		git(repo, "commit", "--quiet", "-am", "feature conflict");
		const conflictSha = git(repo, "rev-parse", "HEAD");
		git(repo, "switch", "--quiet", "main");
		fs.writeFileSync(path.join(repo, "shared.txt"), "main\n");
		git(repo, "commit", "--quiet", "-am", "main conflict");
		expect(
			await service.run(
				repo,
				{ action: "cherry-pick", branch: "feature", commits: [conflictSha] },
				signal(),
			),
		).toMatchObject({
			status: "failed",
			reason: "cherry-pick-conflict",
			operation: "cherry-pick",
			conflicts: ["shared.txt"],
		});
		const operation = await readGitOperation(repo, signal());
		expect(operation?.conflicts).toContain("shared.txt");
		expect(operation?.diff).toContain("<<<<<<<");
		expect(
			await service.run(repo, { action: "conflict-abort" }, signal()),
		).toMatchObject({ status: "completed" });
		expect(await readGitOperation(repo, signal())).toBeUndefined();
		expect(git(repo, "status", "--porcelain")).toBe("");

		git(repo, "switch", "--quiet", "feature");
		git(repo, "switch", "--quiet", "-c", "side");
		fs.writeFileSync(path.join(repo, "side.txt"), "side\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "side work");
		git(repo, "switch", "--quiet", "feature");
		git(repo, "merge", "--quiet", "--no-ff", "-m", "merge side", "side");
		const mergeSha = git(repo, "rev-parse", "HEAD");
		git(repo, "switch", "--quiet", "main");
		expect(
			await service.run(
				repo,
				{ action: "cherry-pick", branch: "feature", commits: [mergeSha] },
				signal(),
			),
		).toMatchObject({ status: "refused", reason: "merge-commit" });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("history returns real commit details, refs and reflog entries", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-log-")),
	);
	try {
		const repo = repository(root);
		fs.writeFileSync(path.join(repo, "file.txt"), "one\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "one");
		fs.writeFileSync(path.join(repo, "file.txt"), "two\n");
		git(repo, "commit", "--quiet", "-am", "two", "-m", "body line");
		git(repo, "tag", "v1");
		const log = await readGitLog(repo, signal());
		expect(log.commits.map((commit) => commit.subject)).toEqual(["two", "one"]);
		const head = log.commits[0];
		if (!head) throw new Error("Missing commit");
		expect(head.refs?.join(" ")).toContain("tag: v1");
		const detail = await readGitCommit(repo, head.sha, signal());
		expect(detail).toMatchObject({
			subject: "two",
			author: "Fixture",
			email: "fixture@example.invalid",
			files: [{ path: "file.txt", additions: 1, deletions: 1 }],
			truncated: false,
		});
		expect(detail.body).toContain("body line");
		expect(detail.parents).toHaveLength(1);
		expect(detail.diff).toContain("-one");
		expect(detail.diff).toContain("+two");
		expect(
			(await readGitReflog(repo, signal())).entries.length,
		).toBeGreaterThanOrEqual(2);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("discard-paths and path-scoped stash handle modified, renamed, staged-new, untracked and bracketed paths", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-discard-")),
	);
	try {
		const repo = repository(root);
		const service = createGitActionService();
		fs.mkdirSync(path.join(repo, "app", "[id]"), { recursive: true });
		fs.writeFileSync(path.join(repo, "app", "[id]", "page.ts"), "v1\n");
		fs.writeFileSync(path.join(repo, "keep.txt"), "keep-v1\n");
		fs.writeFileSync(path.join(repo, "old.txt"), "old-v1\n");
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "base");

		// Modify bracketed path, modify keep.txt, rename old.txt -> new.txt, stage added.txt, add untracked.txt
		fs.writeFileSync(path.join(repo, "app", "[id]", "page.ts"), "v2\n");
		fs.writeFileSync(path.join(repo, "keep.txt"), "keep-v2\n");
		git(repo, "mv", "old.txt", "new.txt");
		fs.writeFileSync(path.join(repo, "added.txt"), "added\n");
		git(repo, "add", "added.txt");
		fs.writeFileSync(path.join(repo, "untracked.txt"), "temp\n");

		// Stash only app/[id]/page.ts — keep.txt must remain modified
		const stashPreview = await service.write(
			repo,
			{ action: "stash", paths: ["app/[id]/page.ts"] },
			"stash-paths-1",
			undefined,
			signal(),
		);
		expect(stashPreview.status).toBe("confirmation-required");
		const stashApplied = await service.write(
			repo,
			{ action: "stash", paths: ["app/[id]/page.ts"] },
			"stash-paths-1",
			stashPreview.digest,
			signal(),
		);
		expect(stashApplied.status).toBe("completed");
		expect(
			fs.readFileSync(path.join(repo, "app", "[id]", "page.ts"), "utf8"),
		).toBe("v1\n");
		expect(fs.readFileSync(path.join(repo, "keep.txt"), "utf8")).toBe(
			"keep-v2\n",
		);

		// Discard renamed, staged-new, and untracked paths together
		const discardReq = {
			action: "discard-paths" as const,
			paths: ["new.txt", "added.txt", "untracked.txt"],
		};
		const discardPreview = await service.write(
			repo,
			discardReq,
			"discard-paths-1",
			undefined,
			signal(),
		);
		expect(discardPreview.status).toBe("confirmation-required");
		const discardApplied = await service.write(
			repo,
			discardReq,
			"discard-paths-1",
			discardPreview.digest,
			signal(),
		);
		expect(discardApplied.status).toBe("completed");
		expect(fs.existsSync(path.join(repo, "old.txt"))).toBe(true);
		expect(fs.readFileSync(path.join(repo, "old.txt"), "utf8")).toBe(
			"old-v1\n",
		);
		expect(fs.existsSync(path.join(repo, "new.txt"))).toBe(false);
		expect(fs.existsSync(path.join(repo, "added.txt"))).toBe(false);
		expect(fs.existsSync(path.join(repo, "untracked.txt"))).toBe(false);
		// keep.txt was untouched
		expect(fs.readFileSync(path.join(repo, "keep.txt"), "utf8")).toBe(
			"keep-v2\n",
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("remote checkout creates a tracking branch but never overwrites an existing local branch", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-tracking-")),
	);
	try {
		const repo = repository(root);
		const service = createGitActionService();
		git(repo, "commit", "--allow-empty", "--quiet", "-m", "base");
		git(repo, "remote", "add", "origin", path.join(root, "unused.git"));
		git(repo, "update-ref", "refs/remotes/origin/feature", "HEAD");
		git(
			repo,
			"symbolic-ref",
			"refs/remotes/origin/HEAD",
			"refs/remotes/origin/feature",
		);
		const branches = await readGitBranches(repo, signal());
		expect(branches.remoteBranches.map((branch) => branch.name)).toEqual([
			"origin/feature",
		]);
		expect(
			await service.run(
				repo,
				{ action: "checkout-remote", branch: "origin/feature" },
				signal(),
			),
		).toMatchObject({ status: "completed" });
		expect((await readGitBranches(repo, signal())).branches).toContainEqual(
			expect.objectContaining({
				name: "feature",
				current: true,
				upstream: "origin/feature",
			}),
		);
		expect(
			await service.run(
				repo,
				{ action: "checkout-remote", branch: "origin/feature" },
				signal(),
			),
		).toMatchObject({ status: "refused", reason: "branch-exists" });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("SSH askpass reads a private one-shot credential and removes it after use", () => {
	const askpass = createSshAskpass("correct horse battery staple");
	try {
		expect(
			fs.statSync(askpass.env.ENV_MCP_SSH_PASSPHRASE_FILE).mode & 0o777,
		).toBe(0o600);
		const child = Bun.spawnSync([askpass.env.SSH_ASKPASS], {
			env: { ...process.env, ...askpass.env },
			stdout: "pipe",
			stderr: "ignore",
		});
		expect(child.exitCode).toBe(0);
		expect(child.stdout.toString()).toBe("correct horse battery staple");
	} finally {
		askpass.cleanup();
	}
	expect(fs.existsSync(askpass.env.ENV_MCP_SSH_PASSPHRASE_FILE)).toBe(false);
});
