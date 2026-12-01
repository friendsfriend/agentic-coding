import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	readGitChanges,
	readGitChangesWithStats,
	readGitDiff,
	readGitStatus,
} from "../src/adapters/process/git-status.ts";
import {
	parseGitChangesOutput,
	parseGitNumstatOutput,
	parseGitStatusOutput,
} from "../src/domain/git-status.ts";

test("parses porcelain v2 branch, sync and dirty states", () => {
	const clean = parseGitStatusOutput(
		"/repo",
		`# branch.oid ${"a".repeat(40)}\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n`,
	);
	expect(clean).toMatchObject({
		state: "clean",
		branch: "main",
		head: "aaaaaaaa",
		ahead: 2,
		behind: 1,
		changed: 0,
	});
	const dirty = parseGitStatusOutput(
		"/repo",
		`# branch.oid ${"b".repeat(40)}\n# branch.head (detached)\n1 .M N... 100644 100644 100644 ${"c".repeat(40)} ${"c".repeat(40)} file.txt\n1 .D N... 100644 100644 100644 ${"c".repeat(40)} ${"c".repeat(40)} gone.txt\n? new.txt\nu UU N... 100644 100644 100644 100644 ${"d".repeat(40)} ${"e".repeat(40)} ${"f".repeat(40)} conflict.txt\n`,
	);
	expect(dirty).toMatchObject({
		state: "dirty",
		detached: true,
		modified: 2,
		added: 1,
		deleted: 1,
		changed: 4,
	});
});

test("parses changed paths, kinds and rename originals", () => {
	const b = "b".repeat(40);
	const parsed = parseGitChangesOutput(
		"/repo",
		`${[
			`# branch.oid ${"a".repeat(40)}`,
			"# branch.head main",
			`1 .M N... 100644 100644 100644 ${b} ${b} src/file.ts`,
			`1 .D N... 100644 100644 100644 ${b} ${b} gone.ts`,
			"? new file.txt",
			`2 R. N... 100644 100644 100644 ${b} ${b} R100 new/path.ts`,
			"old/path.ts",
			`u UU N... 100644 100644 100644 100644 ${b} ${"c".repeat(40)} ${"d".repeat(40)} conflict.ts`,
		].join("\0")}\0`,
	);
	expect(parsed.changes).toMatchObject([
		{ path: "src/file.ts", kind: "modified", staged: false, worktree: true },
		{ path: "gone.ts", kind: "deleted" },
		{ path: "new file.txt", kind: "untracked", staged: false },
		{
			path: "new/path.ts",
			originalPath: "old/path.ts",
			kind: "renamed",
			staged: true,
		},
		{ path: "conflict.ts", kind: "conflicted" },
	]);
	const limited = parseGitChangesOutput(
		"/repo",
		"1 .M N... 100644 100644 100644 a a one\0? two\0? three\0",
		2,
	);
	expect(limited.changes).toHaveLength(2);
	expect(limited.truncated).toBe(true);
});

test("parses numstat counts, renames and binary entries", () => {
	expect(
		parseGitNumstatOutput(
			"2\t1\tmodified.txt\u0000-\t-\timage.bin\u00000\t1\tdeleted.txt\u00000\t0\t\u0000old.txt\u0000renamed.txt\u0000",
		),
	).toEqual([
		{ path: "modified.txt", additions: 2, deletions: 1 },
		{ path: "deleted.txt", additions: 0, deletions: 1 },
		{ path: "renamed.txt", additions: 0, deletions: 0 },
	]);
});

test("reads tracked and untracked line stats for changes", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-stats-"));
	const signal = new AbortController().signal;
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
		fs.writeFileSync(path.join(root, "modified.txt"), "one\n");
		fs.writeFileSync(path.join(root, "deleted.txt"), "gone\n");
		git("add", ".");
		git("commit", "--quiet", "-m", "initial");
		fs.writeFileSync(path.join(root, "modified.txt"), "one\ntwo\n");
		git("rm", "--quiet", "deleted.txt");
		fs.writeFileSync(path.join(root, "staged.txt"), "a\nb\n");
		git("add", "staged.txt");
		fs.writeFileSync(path.join(root, "untracked.txt"), "u1\nu2\n");

		const plain = await readGitChanges(root, signal);
		expect(
			plain.changes.find((entry) => entry.path === "modified.txt")?.additions,
		).toBeUndefined();
		const changes = await readGitChangesWithStats(root, signal);
		expect(
			changes.changes.find((entry) => entry.path === "modified.txt"),
		).toMatchObject({ additions: 1, deletions: 0 });
		expect(
			changes.changes.find((entry) => entry.path === "staged.txt"),
		).toMatchObject({ additions: 2, deletions: 0 });
		expect(
			changes.changes.find((entry) => entry.path === "deleted.txt"),
		).toMatchObject({ additions: 0, deletions: 1 });
		expect(
			changes.changes.find((entry) => entry.path === "untracked.txt"),
		).toMatchObject({ additions: 2, deletions: 0 });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("reads a real repository without mutating it", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-"));
	const signal = new AbortController().signal;
	try {
		for (const args of [
			["init", "--quiet"],
			[
				"-c",
				"user.name=Fixture",
				"-c",
				"user.email=fixture@example.invalid",
				"commit",
				"--allow-empty",
				"--quiet",
				"-m",
				"fixture",
			],
		]) {
			const child = Bun.spawnSync(["git", "-C", root, ...args], {
				stdout: "ignore",
				stderr: "ignore",
			});
			if (child.exitCode !== 0) throw new Error("Fixture Git failed");
		}
		const clean = await readGitStatus(root, signal);
		expect(clean.state).toBe("clean");
		expect(clean.head).toHaveLength(8);
		fs.writeFileSync(path.join(root, "changed.txt"), "x");
		const dirty = await readGitStatus(root, signal);
		expect(dirty.state).toBe("dirty");
		expect(dirty.added).toBe(1);
		expect(dirty.changed).toBeGreaterThan(0);
		const changes = await readGitChanges(root, signal);
		const untracked = changes.changes.find(
			(change) => change.path === "changed.txt",
		);
		expect(untracked).toMatchObject({ kind: "untracked" });
		if (!untracked) throw new Error("expected untracked change");
		const diff = await readGitDiff(root, untracked, signal);
		expect(diff.diff).toContain("+x");
		const invalid = await readGitDiff(
			root,
			{ ...untracked, path: "../etc/passwd" },
			signal,
		);
		expect(invalid.note).toBe("invalid-path");
		const missing = await readGitStatus(path.join(root, "missing"), signal);
		expect(missing).toMatchObject({
			state: "unknown",
			reason: "not-a-repository",
		});
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("reads staged, worktree and combined diffs", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-sides-"));
	const signal = new AbortController().signal;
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
		fs.writeFileSync(path.join(root, "tracked.txt"), "one\n");
		git("add", "tracked.txt");
		git("commit", "--quiet", "-m", "initial");
		fs.writeFileSync(path.join(root, "tracked.txt"), "index\n");
		git("add", "tracked.txt");
		fs.writeFileSync(path.join(root, "tracked.txt"), "worktree\n");
		const change = (await readGitChanges(root, signal)).changes.find(
			(entry) => entry.path === "tracked.txt",
		);
		if (!change) throw new Error("expected tracked change");
		const staged = await readGitDiff(root, change, signal, "staged");
		expect(staged.side).toBe("staged");
		expect(staged.diff).toContain("+index");
		expect(staged.diff).not.toContain("+worktree");
		const worktree = await readGitDiff(root, change, signal, "worktree");
		expect(worktree.diff).toContain("+worktree");
		const all = await readGitDiff(root, change, signal, "all");
		expect(all.diff).toContain("+worktree");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
