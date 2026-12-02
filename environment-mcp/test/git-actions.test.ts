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
	readGitRemotes,
	readGitWorktrees,
} from "../src/adapters/process/git-actions.ts";
import { createGitActionService } from "../src/services/git-action-service.ts";

test("amends the last commit with all changes and message-only edits", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-amend-"));
	const signal = new AbortController().signal;
	const service = createGitActionService();
	const git = (...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", root, ...args], {
			stdout: "ignore",
			stderr: "ignore",
		});
		if (child.exitCode !== 0) throw new Error("Fixture Git failed");
	};
	try {
		git("init", "--quiet", "-b", "main");
		git("config", "user.name", "Fixture");
		git("config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(root, "file.txt"), "one\n");
		git("add", ".");
		git("commit", "--quiet", "-m", "initial subject");
		fs.writeFileSync(path.join(root, "file.txt"), "one\ntwo\n");
		fs.writeFileSync(path.join(root, "new.txt"), "new\n");

		const preview = await service.write(
			root,
			{ action: "commit-amend", message: "amended subject" },
			"amend-all",
			undefined,
			signal,
		);
		expect(preview.status).toBe("confirmation-required");
		if (preview.status !== "confirmation-required") return;
		const amended = await service.write(
			root,
			{ action: "commit-amend", message: "amended subject" },
			"amend-all",
			preview.digest,
			signal,
		);
		expect(amended.status).toBe("completed");
		if (amended.status !== "completed") return;
		expect(amended.outcome.status).toBe("completed");
		expect(
			Bun.spawnSync([
				"git",
				"-C",
				root,
				"status",
				"--porcelain",
			]).stdout.toString(),
		).toBe("");
		let log = await readGitLog(root, signal);
		expect(log.commits).toHaveLength(1);
		expect(log.commits[0]?.subject).toBe("amended subject");

		const messagePreview = await service.write(
			root,
			{ action: "commit-amend", message: "message only" },
			"amend-message",
			undefined,
			signal,
		);
		if (messagePreview.status !== "confirmation-required") return;
		const messageOnly = await service.write(
			root,
			{ action: "commit-amend", message: "message only" },
			"amend-message",
			messagePreview.digest,
			signal,
		);
		expect(messageOnly.status).toBe("completed");
		log = await readGitLog(root, signal);
		expect(log.commits).toHaveLength(1);
		expect(log.commits[0]?.subject).toBe("message only");

		fs.writeFileSync(path.join(root, "file.txt"), "one\ntwo\nthree\n");
		fs.writeFileSync(path.join(root, "new.txt"), "changed\n");
		const pathsPreview = await service.write(
			root,
			{
				action: "commit-amend-paths",
				paths: ["file.txt"],
				message: "path amend",
			},
			"amend-paths",
			undefined,
			signal,
		);
		if (pathsPreview.status !== "confirmation-required") return;
		const pathsAmended = await service.write(
			root,
			{
				action: "commit-amend-paths",
				paths: ["file.txt"],
				message: "path amend",
			},
			"amend-paths",
			pathsPreview.digest,
			signal,
		);
		expect(pathsAmended.status).toBe("completed");
		expect(
			Bun.spawnSync([
				"git",
				"-C",
				root,
				"status",
				"--porcelain",
			]).stdout.toString(),
		).toBe(" M new.txt\n");
		log = await readGitLog(root, signal);
		expect(log.commits).toHaveLength(1);
		expect(log.commits[0]?.subject).toBe("path amend");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("creates a private one-shot SSH askpass helper", () => {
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

test("excludes a push passphrase from the confirmation digest", async () => {
	const repository = fs.mkdtempSync(
		path.join(os.tmpdir(), "mcp-git-passphrase-"),
	);
	const signal = new AbortController().signal;
	const service = createGitActionService();
	try {
		Bun.spawnSync(["git", "-C", repository, "init", "--quiet", "-b", "main"], {
			stdout: "ignore",
			stderr: "ignore",
		});
		const withSecret = await service.write(
			repository,
			{
				action: "push",
				branch: "main",
				remote: "origin",
				setUpstream: false,
				passphrase: "secret",
			},
			"passphrase-with-secret",
			undefined,
			signal,
		);
		const withoutSecret = await service.write(
			repository,
			{
				action: "push",
				branch: "main",
				remote: "origin",
				setUpstream: false,
			},
			"passphrase-without-secret",
			undefined,
			signal,
		);
		expect(withSecret.status).toBe("confirmation-required");
		expect(withoutSecret.status).toBe("confirmation-required");
		if (
			withSecret.status !== "confirmation-required" ||
			withoutSecret.status !== "confirmation-required"
		)
			return;
		expect(withSecret.digest).toBe(withoutSecret.digest);
		expect(JSON.stringify(withSecret)).not.toContain("secret");
	} finally {
		fs.rmSync(repository, { recursive: true, force: true });
	}
});

test("git actions guard dirty state, switch branches and manage worktrees", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-actions-")),
	);
	const remote = path.join(root, "remote.git");
	const repository = path.join(root, "repo");
	const clone = path.join(root, "clone");
	const linked = path.join(root, "linked");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "ignore",
			stderr: "ignore",
		});
		if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	try {
		fs.mkdirSync(remote);
		git(remote, "init", "--bare", "--initial-branch=main");
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "tracked.txt"), "one\n");
		git(repository, "add", "tracked.txt");
		git(repository, "commit", "--quiet", "-m", "initial");
		git(repository, "remote", "add", "origin", remote);
		git(repository, "push", "--quiet", "-u", "origin", "main");
		git(repository, "branch", "feature");

		const initial = await readGitBranches(repository, signal);
		expect(initial.current).toBe("main");
		expect(initial.branches.map((branch) => branch.name)).toEqual([
			"main",
			"feature",
		]);
		const checkout = await service.run(
			repository,
			{ action: "checkout", branch: "feature" },
			signal,
		);
		expect(checkout.status).toBe("completed");
		expect((await readGitBranches(repository, signal)).current).toBe("feature");

		fs.writeFileSync(path.join(repository, "untracked.txt"), "dirty\n");
		const refused = await service.run(
			repository,
			{ action: "checkout", branch: "main" },
			signal,
		);
		expect(refused).toMatchObject({
			status: "refused",
			reason: "dirty-worktree",
		});
		fs.rmSync(path.join(repository, "untracked.txt"));

		const added = await service.run(
			repository,
			{ action: "worktree-add", path: linked, branch: "main", create: false },
			signal,
		);
		expect(added.status).toBe("completed");
		const worktrees = await readGitWorktrees(repository, signal);
		expect(worktrees.worktrees.map((entry) => entry.path)).toEqual([
			repository,
			linked,
		]);
		expect(worktrees.worktrees.map((entry) => entry.main)).toEqual([
			true,
			false,
		]);
		expect(worktrees.worktrees.map((entry) => entry.current)).toEqual([
			true,
			false,
		]);
		fs.writeFileSync(path.join(linked, "dirty.txt"), "dirty\n");
		const dirtyRemoval = await service.run(
			repository,
			{ action: "worktree-remove", path: linked },
			signal,
		);
		expect(dirtyRemoval).toMatchObject({
			status: "refused",
			reason: "dirty-worktree",
		});
		fs.rmSync(path.join(linked, "dirty.txt"));
		const currentRemoval = await service.run(
			repository,
			{ action: "worktree-remove", path: repository },
			signal,
		);
		expect(currentRemoval).toMatchObject({
			status: "refused",
			reason: "current-worktree",
		});
		const removed = await service.run(
			repository,
			{ action: "worktree-remove", path: linked },
			signal,
		);
		expect(removed.status).toBe("completed");
		expect(fs.existsSync(linked)).toBe(false);

		const created = await service.run(
			repository,
			{
				action: "worktree-add",
				path: linked,
				branch: "worktree-new",
				create: true,
			},
			signal,
		);
		expect(created.status).toBe("completed");
		expect(
			(await readGitBranches(repository, signal)).branches.some(
				(branch) => branch.name === "worktree-new",
			),
		).toBe(true);
		expect(
			(
				await service.run(
					repository,
					{ action: "worktree-remove", path: linked },
					signal,
				)
			).status,
		).toBe("completed");
		const deleted = await service.run(
			repository,
			{ action: "branch-delete", branch: "worktree-new" },
			signal,
		);
		expect(deleted.status).toBe("completed");
		expect(
			(await readGitBranches(repository, signal)).branches.some(
				(branch) => branch.name === "worktree-new",
			),
		).toBe(false);
		const currentDelete = await service.run(
			repository,
			{ action: "branch-delete", branch: "feature" },
			signal,
		);
		expect(currentDelete).toMatchObject({
			status: "refused",
			reason: "current-branch",
		});

		expect((await readGitRemotes(repository, signal)).remotes[0]?.name).toBe(
			"origin",
		);
		const addedRemote = await service.run(
			repository,
			{ action: "remote-add", name: "mirror", url: remote },
			signal,
		);
		expect(addedRemote.status).toBe("completed");
		expect(
			(await readGitRemotes(repository, signal)).remotes.map(
				(entry) => entry.name,
			),
		).toContain("mirror");
		expect(
			(
				await service.run(
					repository,
					{
						action: "remote-add",
						name: "bad",
						url: "https://user:token@example.invalid/repo.git",
					},
					signal,
				)
			).reason,
		).toBe("remote-invalid");
		expect(
			(
				await service.run(
					repository,
					{ action: "remote-remove", name: "mirror" },
					signal,
				)
			).status,
		).toBe("completed");
		expect(
			(await readGitRemotes(repository, signal)).remotes.map(
				(entry) => entry.name,
			),
		).not.toContain("mirror");

		git(repository, "switch", "--quiet", "main");
		Bun.spawnSync(["git", "clone", "--quiet", remote, clone], {
			stdout: "ignore",
			stderr: "ignore",
		});
		git(clone, "config", "user.name", "Fixture");
		git(clone, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(clone, "remote.txt"), "remote\n");
		git(clone, "add", "remote.txt");
		git(clone, "commit", "--quiet", "-m", "remote");
		git(clone, "push", "--quiet", "origin", "main");

		expect(
			(await service.run(repository, { action: "fetch" }, signal)).status,
		).toBe("completed");
		const behind = (await readGitBranches(repository, signal)).branches.find(
			(branch) => branch.name === "main",
		);
		expect(behind?.behind).toBe(1);
		expect(
			(await service.run(repository, { action: "pull" }, signal)).status,
		).toBe("completed");
		expect(fs.existsSync(path.join(repository, "remote.txt"))).toBe(true);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("guarded git writes preview, confirm and refuse unsafe state", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-writes-")),
	);
	const remote = path.join(root, "remote.git");
	const mirror = path.join(root, "mirror.git");
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	const write = async (
		request: Parameters<typeof service.write>[1],
		requestId: string,
	) => {
		const preview = await service.write(
			repository,
			request,
			requestId,
			undefined,
			signal,
		);
		if (preview.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		return await service.write(
			repository,
			request,
			requestId,
			preview.digest,
			signal,
		);
	};
	try {
		fs.mkdirSync(remote);
		git(remote, "init", "--bare", "--initial-branch=main");
		fs.mkdirSync(mirror);
		git(mirror, "init", "--bare", "--initial-branch=main");
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "tracked.txt"), "one\n");
		git(repository, "add", "tracked.txt");
		git(repository, "commit", "--quiet", "-m", "initial");
		git(repository, "remote", "add", "origin", remote);
		git(repository, "remote", "add", "mirror", mirror);
		git(repository, "push", "--quiet", "-u", "origin", "main");
		git(repository, "branch", "feature");

		const tagged = await write({ action: "tag", name: "v1" }, "tag-1");
		expect(tagged).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "tag" },
		});
		expect(git(repository, "tag", "--list")).toContain("v1");
		if (tagged.status !== "completed") throw new Error("tag not completed");
		expect(
			await service.write(
				repository,
				{ action: "tag", name: "v1" },
				"tag-1",
				tagged.digest,
				signal,
			),
		).toMatchObject({ status: "replayed" });
		const different = await service.write(
			repository,
			{ action: "tag", name: "v2" },
			"tag-1",
			undefined,
			signal,
		);
		if (different.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		await expect(
			service.write(
				repository,
				{ action: "tag", name: "v2" },
				"tag-1",
				different.digest,
				signal,
			),
		).rejects.toMatchObject({ code: "request-conflict" });

		expect(
			await write(
				{ action: "branch-rename", branch: "feature", name: "renamed" },
				"rename-1",
			),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", branch: "main" },
		});
		expect(git(repository, "branch", "--list", "renamed")).not.toBe("");

		const before = git(repository, "rev-parse", "HEAD");
		fs.writeFileSync(path.join(repository, "committed.txt"), "new\n");
		expect(
			await write(
				{ action: "commit-all", message: "add committed" },
				"commit-1",
			),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "commit-all" },
		});
		expect(git(repository, "rev-parse", "HEAD")).not.toBe(before);
		expect(git(repository, "log", "-1", "--format=%s")).toBe("add committed");

		expect(
			await write(
				{
					action: "remote-set-url",
					name: "mirror",
					url: remote,
				},
				"remote-url-1",
			),
		).toMatchObject({ status: "completed" });
		expect(git(repository, "remote", "get-url", "mirror")).toBe(remote);

		expect(
			await write(
				{
					action: "push",
					branch: "main",
					remote: "origin",
					setUpstream: false,
				},
				"push-1",
			),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "push" },
		});
		expect(git(remote, "rev-parse", "main")).toBe(
			git(repository, "rev-parse", "main"),
		);

		git(repository, "checkout", "--quiet", "-b", "merge-me");
		fs.writeFileSync(path.join(repository, "merged.txt"), "merged\n");
		git(repository, "add", "merged.txt");
		git(repository, "commit", "--quiet", "-m", "merge me");
		git(repository, "checkout", "--quiet", "main");
		expect(
			await write({ action: "merge", branch: "merge-me" }, "merge-1"),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "merge" },
		});
		expect(git(repository, "log", "--format=%s")).toContain("merge me");

		git(repository, "checkout", "--quiet", "-b", "topic");
		fs.writeFileSync(path.join(repository, "topic.txt"), "topic\n");
		git(repository, "add", "topic.txt");
		git(repository, "commit", "--quiet", "-m", "topic work");
		git(repository, "checkout", "--quiet", "main");
		fs.writeFileSync(path.join(repository, "main.txt"), "main\n");
		git(repository, "add", "main.txt");
		git(repository, "commit", "--quiet", "-m", "main work");
		git(repository, "checkout", "--quiet", "topic");
		expect(
			await write({ action: "rebase", branch: "main" }, "rebase-1"),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "rebase" },
		});
		expect(
			Bun.spawnSync(
				[
					"git",
					"-C",
					repository,
					"merge-base",
					"--is-ancestor",
					"main",
					"topic",
				],
				{ stdout: "ignore", stderr: "ignore" },
			).exitCode,
		).toBe(0);

		fs.writeFileSync(path.join(repository, "tracked.txt"), "dirty\n");
		const dirtyMerge = await write(
			{ action: "merge", branch: "main" },
			"merge-dirty",
		);
		expect(dirtyMerge).toMatchObject({
			status: "completed",
			outcome: { status: "refused", reason: "dirty-worktree" },
		});
		const stashed = await write(
			{ action: "stash", message: "fixture stash" },
			"stash-1",
		);
		expect(stashed).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "stash" },
		});
		expect(git(repository, "status", "--porcelain")).toBe("");
		expect(git(repository, "stash", "list")).toContain("fixture stash");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("tags, stashes and staging writes", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-staging-")),
	);
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	const write = async (
		request: Parameters<typeof service.write>[1],
		requestId: string,
	) => {
		const preview = await service.write(
			repository,
			request,
			requestId,
			undefined,
			signal,
		);
		if (preview.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		return await service.write(
			repository,
			request,
			requestId,
			preview.digest,
			signal,
		);
	};
	try {
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "tracked.txt"), "one\n");
		git(repository, "add", "tracked.txt");
		git(repository, "commit", "--quiet", "-m", "initial");

		fs.writeFileSync(path.join(repository, "untracked.txt"), "new\n");
		expect(
			await service.run(repository, { action: "stage-all" }, signal),
		).toMatchObject({ status: "completed" });
		expect((await service.tags(repository, signal)).tags.length).toBe(0);
		const staged = await service.run(
			repository,
			{ action: "unstage", path: "untracked.txt" },
			signal,
		);
		expect(staged.status).toBe("completed");
		expect(
			(
				await service.run(
					repository,
					{ action: "unstage", path: "untracked.txt" },
					signal,
				)
			).reason,
		).toBe("not-staged");
		expect(
			await service.run(
				repository,
				{ action: "stage", path: "untracked.txt" },
				signal,
			),
		).toMatchObject({ status: "completed" });
		expect(
			(
				await service.run(
					repository,
					{ action: "stage", path: "../outside" },
					signal,
				)
			).reason,
		).toBe("path-invalid");

		const stagedCommit = await write(
			{ action: "commit", message: "staged commit" },
			"commit-staged",
		);
		expect(stagedCommit).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "commit" },
		});
		expect(git(repository, "log", "-1", "--format=%s")).toBe("staged commit");

		fs.writeFileSync(path.join(repository, "all.txt"), "all\n");
		const allCommit = await write(
			{ action: "commit-all", message: "all commit" },
			"commit-all",
		);
		expect(allCommit).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "commit-all" },
		});
		expect(git(repository, "log", "-1", "--format=%s")).toBe("all commit");
		fs.writeFileSync(path.join(repository, "nothing.txt"), "nothing\n");
		const nothingStaged = await write(
			{ action: "commit", message: "nothing staged" },
			"commit-nothing",
		);
		expect(nothingStaged).toMatchObject({
			status: "completed",
			outcome: { status: "refused", reason: "nothing-staged" },
		});
		fs.rmSync(path.join(repository, "nothing.txt"));

		expect(
			await write(
				{ action: "tag", name: "v1", message: "release one" },
				"tag-annotated",
			),
		).toMatchObject({ status: "completed" });
		const tags = await service.tags(repository, signal);
		expect(tags.tags).toEqual([
			{
				name: "v1",
				sha: expect.any(String),
				annotated: true,
				date: expect.any(String),
				subject: "release one",
			},
		]);
		expect(
			await write({ action: "tag-delete", name: "v1" }, "tag-delete"),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "tag-delete" },
		});
		expect((await service.tags(repository, signal)).tags).toEqual([]);

		fs.writeFileSync(path.join(repository, "tracked.txt"), "stash one\n");
		expect(
			await write({ action: "stash", message: "first stash" }, "stash-first"),
		).toMatchObject({ status: "completed" });
		expect(git(repository, "status", "--porcelain")).toBe("");
		const stashes = await service.stashes(repository, signal);
		expect(stashes.stashes).toEqual([
			{
				index: 0,
				ref: "stash@{0}",
				branch: "main",
				message: "first stash",
				date: expect.any(String),
			},
		]);
		expect(
			await write({ action: "stash-apply", index: 0 }, "stash-apply"),
		).toMatchObject({ status: "completed" });
		expect(git(repository, "status", "--porcelain")).toContain("tracked.txt");
		expect((await service.stashes(repository, signal)).stashes.length).toBe(1);
		git(repository, "checkout", "--", "tracked.txt");
		expect(
			await write({ action: "stash-pop", index: 0 }, "stash-pop"),
		).toMatchObject({ status: "completed" });
		expect((await service.stashes(repository, signal)).stashes).toEqual([]);
		expect(git(repository, "status", "--porcelain")).toContain("tracked.txt");

		git(repository, "checkout", "--", "tracked.txt");
		fs.writeFileSync(path.join(repository, "tracked.txt"), "stash two\n");
		expect(
			await write({ action: "stash", message: "second stash" }, "stash-second"),
		).toMatchObject({ status: "completed" });
		expect(
			await write({ action: "stash-drop", index: 0 }, "stash-drop"),
		).toMatchObject({ status: "completed" });
		expect((await service.stashes(repository, signal)).stashes).toEqual([]);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("force-with-lease push and rebase abort are guarded", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-force-")),
	);
	const remote = path.join(root, "remote.git");
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	const write = async (
		request: Parameters<typeof service.write>[1],
		requestId: string,
	) => {
		const preview = await service.write(
			repository,
			request,
			requestId,
			undefined,
			signal,
		);
		if (preview.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		return await service.write(
			repository,
			request,
			requestId,
			preview.digest,
			signal,
		);
	};
	try {
		fs.mkdirSync(remote);
		git(remote, "init", "--bare", "--initial-branch=main");
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "file.txt"), "one\n");
		git(repository, "add", "file.txt");
		git(repository, "commit", "--quiet", "-m", "one");
		git(repository, "remote", "add", "origin", remote);
		git(repository, "push", "--quiet", "-u", "origin", "main");
		fs.writeFileSync(path.join(repository, "file.txt"), "two\n");
		git(repository, "commit", "--quiet", "-am", "two");
		git(repository, "push", "--quiet");
		git(repository, "reset", "--hard", "--quiet", "HEAD~1");
		const forcePreview = await service.write(
			repository,
			{ action: "push-force", branch: "main", remote: "origin" },
			"force-push-1",
			undefined,
			signal,
		);
		if (forcePreview.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		expect(forcePreview.intent.target).toMatch(
			/^main → origin \(force-with-lease @[a-f0-9]{8}\)$/,
		);
		expect(
			await service.write(
				repository,
				{ action: "push-force", branch: "main", remote: "origin" },
				"force-push-1",
				forcePreview.digest,
				signal,
			),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "push-force" },
		});
		expect(git(remote, "rev-parse", "main")).toBe(
			git(repository, "rev-parse", "main"),
		);

		fs.writeFileSync(path.join(repository, "file.txt"), "three\n");
		git(repository, "commit", "--quiet", "-am", "three");
		const three = git(repository, "rev-parse", "HEAD");
		const one = git(repository, "rev-parse", "HEAD~1");
		git(repository, "update-ref", "refs/remotes/origin/main", three);
		const moving = await service.write(
			repository,
			{ action: "push-force", branch: "main", remote: "origin" },
			"force-push-3",
			undefined,
			signal,
		);
		if (moving.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		git(repository, "update-ref", "refs/remotes/origin/main", one);
		expect(
			await service.write(
				repository,
				{ action: "push-force", branch: "main", remote: "origin" },
				"force-push-3",
				moving.digest,
				signal,
			),
		).toMatchObject({
			status: "confirmation-required",
			intent: { target: expect.stringContaining(one.slice(0, 8)) },
		});

		git(repository, "branch", "no-upstream");
		await expect(
			write(
				{ action: "push-force", branch: "no-upstream", remote: "origin" },
				"force-push-2",
			),
		).rejects.toMatchObject({ code: "force-lease-missing" });

		git(repository, "checkout", "--quiet", "-b", "topic");
		fs.writeFileSync(path.join(repository, "conflict.txt"), "topic\n");
		git(repository, "add", "conflict.txt");
		git(repository, "commit", "--quiet", "-m", "topic");
		git(repository, "checkout", "--quiet", "main");
		fs.writeFileSync(path.join(repository, "conflict.txt"), "main\n");
		git(repository, "add", "conflict.txt");
		git(repository, "commit", "--quiet", "-m", "main");
		git(repository, "checkout", "--quiet", "topic");
		const rebase = Bun.spawnSync(["git", "-C", repository, "rebase", "main"], {
			stdout: "ignore",
			stderr: "ignore",
		});
		expect(rebase.exitCode).not.toBe(0);
		expect(
			await write({ action: "rebase-abort" }, "rebase-abort-1"),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "rebase-abort" },
		});
		expect(git(repository, "status", "--porcelain")).toBe("");
		expect(git(repository, "branch", "--show-current")).toBe("topic");
		const noRebase = await write({ action: "rebase-abort" }, "rebase-abort-2");
		expect(noRebase).toMatchObject({
			status: "completed",
			outcome: { status: "refused", reason: "no-rebase" },
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("reads current-branch commit history with refs", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-log-")),
	);
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	try {
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "file.txt"), "one\n");
		git(repository, "add", "file.txt");
		git(repository, "commit", "--quiet", "-m", "one");
		fs.writeFileSync(path.join(repository, "file.txt"), "two\n");
		git(repository, "commit", "--quiet", "-am", "two", "-m", "body line");
		git(repository, "tag", "v1");
		const log = await readGitLog(repository, signal);
		expect(log.commits).toHaveLength(2);
		expect(log.commits[0]).toMatchObject({
			subject: "two",
			author: "Fixture",
		});
		expect(log.commits[0]?.sha).toHaveLength(40);
		expect(log.commits[0]?.shortSha).toBe(log.commits[0]?.sha.slice(0, 7));
		expect(log.commits[0]?.refs?.join(" ")).toContain("tag: v1");
		expect(log.commits[1]?.subject).toBe("one");
		const detail = await readGitCommit(
			repository,
			log.commits[0]?.sha ?? "",
			signal,
		);
		expect(detail).toMatchObject({
			shortSha: log.commits[0]?.shortSha,
			subject: "two",
			author: "Fixture",
			email: "fixture@example.invalid",
		});
		expect(detail.body).toContain("body line");
		expect(detail.parents).toHaveLength(1);
		expect(detail.files).toEqual([
			{ path: "file.txt", additions: 1, deletions: 1 },
		]);
		expect(detail.diff).toContain("-one");
		expect(detail.diff).toContain("+two");
		expect(detail.truncated).toBe(false);
		const reflog = await readGitReflog(repository, signal);
		expect(reflog.entries.length).toBeGreaterThanOrEqual(2);
		expect(reflog.entries[0]?.selector).toStartWith("HEAD@{");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("bounds large commit details below the capability result limit", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-large-commit-")),
	);
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
	};
	const signal = new AbortController().signal;
	try {
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		const before = Array.from({ length: 4000 }, (_, index) => `line ${index}`);
		fs.writeFileSync(
			path.join(repository, "big.txt"),
			`${before.join("\n")}\n`,
		);
		git(repository, "add", "big.txt");
		git(repository, "commit", "--quiet", "-m", "large");
		const after = Array.from(
			{ length: 4000 },
			(_, index) => `changed ${index}`,
		);
		fs.writeFileSync(path.join(repository, "big.txt"), `${after.join("\n")}\n`);
		git(repository, "commit", "--quiet", "-am", "large change");
		const log = await readGitLog(repository, signal);
		const detail = await readGitCommit(
			repository,
			log.commits[0]?.sha ?? "",
			signal,
		);
		expect(detail.truncated).toBe(true);
		expect(Buffer.byteLength(detail.diff)).toBeLessThanOrEqual(48 * 1024);
		expect(Buffer.byteLength(JSON.stringify(detail))).toBeLessThanOrEqual(
			120 * 1024,
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("plans and applies cherry-picks, then aborts a conflict cleanly", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-cherry-pick-")),
	);
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	try {
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "shared.txt"), "base\n");
		git(repository, "add", "shared.txt");
		git(repository, "commit", "--quiet", "-m", "base");
		git(repository, "switch", "--quiet", "-c", "feature");
		fs.writeFileSync(path.join(repository, "feature.txt"), "feature\n");
		git(repository, "add", "feature.txt");
		git(repository, "commit", "--quiet", "-m", "feature work");
		const featureSha = git(repository, "rev-parse", "HEAD");
		git(repository, "switch", "--quiet", "main");
		fs.writeFileSync(path.join(repository, "main-only.txt"), "main\n");
		git(repository, "add", "main-only.txt");
		git(repository, "commit", "--quiet", "-m", "main only");
		const mainOnlySha = git(repository, "rev-parse", "HEAD");

		const plan = await readGitCherryPlan(repository, "feature", signal);
		expect(plan.target).toBe("main");
		expect(plan.missing).toContain(featureSha);
		expect(plan.sourceCommits[0]?.sha).toBe(featureSha);
		expect(plan.targetOnly).toContain(mainOnlySha);

		const applied = await service.run(
			repository,
			{ action: "cherry-pick", branch: "feature", commits: [featureSha] },
			signal,
		);
		expect(applied.status).toBe("completed");
		expect(fs.readFileSync(path.join(repository, "feature.txt"), "utf8")).toBe(
			"feature\n",
		);
		const after = await readGitCherryPlan(repository, "feature", signal);
		expect(after.missing).not.toContain(featureSha);
		expect(after.present).toContain(featureSha);

		git(repository, "switch", "--quiet", "feature");
		fs.writeFileSync(path.join(repository, "shared.txt"), "feature\n");
		git(repository, "commit", "--quiet", "-am", "feature conflict");
		const conflictSha = git(repository, "rev-parse", "HEAD");
		git(repository, "switch", "--quiet", "main");
		fs.writeFileSync(path.join(repository, "shared.txt"), "main\n");
		git(repository, "commit", "--quiet", "-am", "main conflict");

		const conflicted = await service.run(
			repository,
			{ action: "cherry-pick", branch: "feature", commits: [conflictSha] },
			signal,
		);
		expect(conflicted).toMatchObject({
			status: "failed",
			reason: "cherry-pick-conflict",
			operation: "cherry-pick",
			conflicts: ["shared.txt"],
		});
		const operation = await readGitOperation(repository, signal);
		expect(operation?.operation).toBe("cherry-pick");
		expect(operation?.conflicts).toContain("shared.txt");
		expect(operation?.diff).toContain("<<<<<<<");

		const aborted = await service.run(
			repository,
			{ action: "conflict-abort" },
			signal,
		);
		expect(aborted.status).toBe("completed");
		expect(await readGitOperation(repository, signal)).toBeUndefined();
		expect(git(repository, "status", "--porcelain")).toBe("");

		git(repository, "switch", "--quiet", "feature");
		git(repository, "switch", "--quiet", "-c", "side");
		fs.writeFileSync(path.join(repository, "side.txt"), "side\n");
		git(repository, "add", "side.txt");
		git(repository, "commit", "--quiet", "-m", "side work");
		git(repository, "switch", "--quiet", "feature");
		git(repository, "merge", "--quiet", "--no-ff", "-m", "merge side", "side");
		const mergeSha = git(repository, "rev-parse", "HEAD");
		git(repository, "switch", "--quiet", "main");
		const refusedMerge = await service.run(
			repository,
			{ action: "cherry-pick", branch: "feature", commits: [mergeSha] },
			signal,
		);
		expect(refusedMerge).toMatchObject({
			status: "refused",
			reason: "merge-commit",
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("lists remote branches and checks out a local tracking branch", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-remote-branches-")),
	);
	const remote = path.join(root, "remote.git");
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	try {
		fs.mkdirSync(remote);
		git(remote, "init", "--bare", "--initial-branch=main");
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "file.txt"), "base\n");
		git(repository, "add", "file.txt");
		git(repository, "commit", "--quiet", "-m", "base");
		git(repository, "remote", "add", "origin", remote);
		git(repository, "push", "--quiet", "-u", "origin", "main");
		git(repository, "switch", "--quiet", "-c", "feature");
		fs.writeFileSync(path.join(repository, "feature.txt"), "feature\n");
		git(repository, "add", "feature.txt");
		git(repository, "commit", "--quiet", "-m", "feature");
		git(repository, "push", "--quiet", "-u", "origin", "feature");
		git(repository, "switch", "--quiet", "main");
		git(repository, "branch", "--quiet", "-D", "feature");

		const branches = await readGitBranches(repository, signal);
		expect(branches.branches.map((branch) => branch.name)).toEqual(["main"]);
		expect(branches.remoteBranches.map((branch) => branch.name)).toContain(
			"origin/feature",
		);
		expect(branches.remoteBranches.map((branch) => branch.name)).not.toContain(
			"origin/HEAD",
		);

		const outcome = await service.run(
			repository,
			{ action: "checkout-remote", branch: "origin/feature" },
			signal,
		);
		expect(outcome.status).toBe("completed");
		const after = await readGitBranches(repository, signal);
		expect(after.current).toBe("feature");
		expect(
			after.branches.find((branch) => branch.name === "feature"),
		).toMatchObject({
			current: true,
			upstream: "origin/feature",
		});

		const again = await service.run(
			repository,
			{ action: "checkout-remote", branch: "origin/feature" },
			signal,
		);
		expect(again).toMatchObject({
			status: "refused",
			reason: "branch-exists",
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("commits only marked paths", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-commit-paths-")),
	);
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	try {
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "a.txt"), "a\n");
		fs.writeFileSync(path.join(repository, "b.txt"), "b\n");
		git(repository, "add", ".");
		git(repository, "commit", "--quiet", "-m", "base");
		fs.writeFileSync(path.join(repository, "a.txt"), "a changed\n");
		fs.writeFileSync(path.join(repository, "b.txt"), "b changed\n");
		fs.writeFileSync(path.join(repository, "c.txt"), "c new\n");

		const request = {
			action: "commit-paths" as const,
			paths: ["a.txt", "c.txt"],
			message: "only marked",
		};
		const preview = await service.write(
			repository,
			request,
			"marked",
			undefined,
			signal,
		);
		expect(preview.status).toBe("confirmation-required");
		if (preview.status !== "confirmation-required") return;
		const result = await service.write(
			repository,
			request,
			"marked",
			preview.digest,
			signal,
		);
		expect(result.status).toBe("completed");
		if (result.status !== "completed") return;
		expect(result.outcome.status).toBe("completed");
		expect(git(repository, "show", "--name-only", "--format=", "HEAD")).toBe(
			"a.txt\nc.txt",
		);
		expect(git(repository, "status", "--porcelain")).toBe("M b.txt");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("creates branches and pushes tags", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-branch-tag-")),
	);
	const remote = path.join(root, "remote.git");
	const repository = path.join(root, "repo");
	const git = (cwd: string, ...args: string[]) => {
		const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
			stdout: "pipe",
			stderr: "pipe",
		});
		if (child.exitCode !== 0)
			throw new Error(`git ${args.join(" ")} failed: ${child.stderr}`);
		return child.stdout.toString().trim();
	};
	const signal = new AbortController().signal;
	const service = createGitActionService();
	const write = async (
		request: Parameters<typeof service.write>[1],
		requestId: string,
	) => {
		const preview = await service.write(
			repository,
			request,
			requestId,
			undefined,
			signal,
		);
		if (preview.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		return await service.write(
			repository,
			request,
			requestId,
			preview.digest,
			signal,
		);
	};
	try {
		fs.mkdirSync(remote);
		git(remote, "init", "--bare", "--initial-branch=main");
		git(root, "init", "--initial-branch=main", repository);
		git(repository, "config", "user.name", "Fixture");
		git(repository, "config", "user.email", "fixture@example.invalid");
		fs.writeFileSync(path.join(repository, "file.txt"), "one\n");
		git(repository, "add", "file.txt");
		git(repository, "commit", "--quiet", "-m", "one");
		git(repository, "remote", "add", "origin", remote);
		git(repository, "push", "--quiet", "-u", "origin", "main");
		git(repository, "tag", "v1");

		expect(
			await write({ action: "branch-create", name: "feature" }, "branch-1"),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", branch: "feature" },
		});
		expect(git(repository, "branch", "--list", "feature")).not.toBe("");
		expect(
			await write({ action: "branch-create", name: "feature" }, "branch-2"),
		).toMatchObject({
			status: "completed",
			outcome: { status: "refused", reason: "branch-exists" },
		});

		const preview = await service.write(
			repository,
			{ action: "push-tag", name: "v1", remote: "origin" },
			"tag-push-1",
			undefined,
			signal,
		);
		if (preview.status !== "confirmation-required")
			throw new Error("no confirmation digest");
		expect(preview.intent.target).toBe("tag v1 → origin");
		expect(
			await service.write(
				repository,
				{ action: "push-tag", name: "v1", remote: "origin" },
				"tag-push-1",
				preview.digest,
				signal,
			),
		).toMatchObject({
			status: "completed",
			outcome: { status: "completed", action: "push-tag" },
		});
		expect(git(remote, "tag", "--list")).toContain("v1");
		expect(
			await write(
				{ action: "push-tag", name: "missing", remote: "origin" },
				"tag-push-2",
			),
		).toMatchObject({
			status: "completed",
			outcome: { status: "refused", reason: "tag-not-found" },
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
