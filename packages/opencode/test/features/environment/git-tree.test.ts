import { describe, expect, test } from "bun:test";
import {
	buildCommitTree,
	buildGitTree,
	commitDiffChunks,
	commitFilePatch,
	filterCommitFiles,
	filterGitChanges,
	filterGitCommits,
	formatGitChangeCounts,
	gitChangeLineSummary,
	gitChangeSummary,
	pathsForGitRow,
} from "../../../src/features/environment/views/git-tree.ts";
import type {
	GitChange,
	GitCommit,
	GitCommitFile,
} from "../../../src/features/environment/views/model.ts";

const change = (path: string, staged = false): GitChange => ({
	path,
	kind: "modified",
	staged,
	worktree: !staged,
});

describe("git change tree", () => {
	test("groups paths into directories with files last", () => {
		const rows = buildGitTree([
			change("README.md"),
			change("src/a.ts", true),
			change("src/lib/b.ts"),
		]);
		expect(
			rows.map((row) => [row.kind, row.name, row.depth, row.fileCount]),
		).toEqual([
			["dir", "/", 0, 3],
			["dir", "src", 1, 2],
			["dir", "lib", 2, 1],
			["file", "b.ts", 3, 1],
			["file", "a.ts", 2, 1],
			["file", "README.md", 1, 1],
		]);
		expect(rows.find((row) => row.name === "a.ts")?.change?.staged).toBe(true);
	});

	test("resolves markable paths for the root, directories and files", () => {
		const changes = [
			change("src/a.ts"),
			change("src/lib/b.ts"),
			change("README.md"),
		];
		const rows = buildGitTree(changes);
		const root = rows[0];
		if (!root) throw new Error("missing root row");
		expect(pathsForGitRow(changes, root)).toEqual([
			"src/a.ts",
			"src/lib/b.ts",
			"README.md",
		]);
		const directory = rows.find(
			(row) => row.kind === "dir" && row.name === "src",
		);
		if (!directory) throw new Error("missing src row");
		expect(pathsForGitRow(changes, directory)).toEqual([
			"src/a.ts",
			"src/lib/b.ts",
		]);
		const file = rows.find(
			(row) => row.kind === "file" && row.name === "README.md",
		);
		if (!file) throw new Error("missing README row");
		expect(pathsForGitRow(changes, file)).toEqual(["README.md"]);
	});

	test("collapsed directories hide descendants but keep counts", () => {
		const changes = [
			change("src/a.ts"),
			change("src/lib/b.ts"),
			change("README.md"),
		];
		expect(
			buildGitTree(changes, new Set(["src"])).map((row) => row.name),
		).toEqual(["/", "src", "README.md"]);
		expect(
			buildGitTree(changes, new Set(["src/lib"])).map((row) => row.name),
		).toEqual(["/", "src", "lib", "a.ts", "README.md"]);
		expect(buildGitTree(changes, new Set(["src"]))[1]).toMatchObject({
			kind: "dir",
			fileCount: 2,
			expanded: false,
		});
		const rootCollapsed = buildGitTree(changes, new Set([""]));
		expect(rootCollapsed.map((row) => row.name)).toEqual(["/"]);
		expect(rootCollapsed[0]).toMatchObject({
			kind: "dir",
			fileCount: 3,
			expanded: false,
		});
	});

	test("builds a commit file tree with collapse and metadata", () => {
		const file = (path: string, additions = 1): GitCommitFile => ({
			path,
			additions,
			deletions: 0,
		});
		const files = [
			file("README.md"),
			file("src/a.ts", 2),
			file("src/lib/b.ts", 3),
		];
		const rows = buildCommitTree(files);
		expect(
			rows.map((row) => [row.kind, row.name, row.depth, row.fileCount]),
		).toEqual([
			["dir", "src", 0, 2],
			["dir", "lib", 1, 1],
			["file", "b.ts", 2, 1],
			["file", "a.ts", 1, 1],
			["file", "README.md", 0, 1],
		]);
		expect(rows.find((row) => row.name === "a.ts")?.file?.additions).toBe(2);
		const collapsed = buildCommitTree(files, new Set(["src"]));
		expect(collapsed.map((row) => row.name)).toEqual(["src", "README.md"]);
		expect(collapsed[0]).toMatchObject({
			kind: "dir",
			fileCount: 2,
			expanded: false,
		});
		expect(buildCommitTree([])).toEqual([]);
	});

	test("filters commit files by path", () => {
		const files: GitCommitFile[] = [
			{ path: "src/lib/b.ts" },
			{ path: "README.md" },
		];
		expect(filterCommitFiles(files, "")).toBe(files);
		expect(filterCommitFiles(files, "lib/").map((file) => file.path)).toEqual([
			"src/lib/b.ts",
		]);
		expect(filterCommitFiles(files, "readme").map((file) => file.path)).toEqual(
			["README.md"],
		);
		expect(filterCommitFiles(files, "missing")).toEqual([]);
	});

	test("splits a commit diff into per-file patches", () => {
		const diff = [
			"diff --git a/src/a.ts b/src/a.ts",
			"index 111..222 100644",
			"--- a/src/a.ts",
			"+++ b/src/a.ts",
			"@@ -1 +1 @@",
			"-a",
			"+a2",
			"diff --git a/README.md b/README.md",
			"--- a/README.md",
			"+++ b/README.md",
			"@@ -1 +1 @@",
			"-readme",
			"+readme2",
		].join("\n");
		const chunks = commitDiffChunks(diff);
		expect(chunks.map((chunk) => chunk.path)).toEqual([
			"src/a.ts",
			"README.md",
		]);
		expect(chunks[0]?.diff.startsWith("diff --git a/src/a.ts")).toBe(true);
		expect(commitFilePatch(diff, "README.md")).toContain("+readme2");
		expect(commitFilePatch(diff, "missing.ts")).toBeUndefined();
	});

	test("handles empty and root-level files", () => {
		expect(buildGitTree([])).toEqual([]);
		expect(buildGitTree([change("a.ts")])).toEqual([
			{
				kind: "dir",
				name: "/",
				path: "",
				depth: 0,
				fileCount: 1,
				counts: { modified: 1, added: 0, deleted: 0, conflicted: 0 },
				expanded: true,
			},
			{
				kind: "file",
				name: "a.ts",
				path: "a.ts",
				depth: 1,
				fileCount: 1,
				counts: { modified: 1, added: 0, deleted: 0, conflicted: 0 },
				change: change("a.ts"),
			},
		]);
	});

	test("summarizes counts on every tree row", () => {
		const changes = [
			change("src/a.ts"),
			{ ...change("src/new.ts"), kind: "added" as const },
			{ ...change("src/old.ts"), kind: "deleted" as const },
			change("README.md"),
		];
		const rows = buildGitTree(changes);
		const root = rows[0];
		if (!root) throw new Error("missing root row");
		expect(root.counts).toEqual({
			modified: 2,
			added: 1,
			deleted: 1,
			conflicted: 0,
		});
		expect(formatGitChangeCounts(root.counts)).toBe("~2 +1 -1");
		const directory = rows.find(
			(row) => row.kind === "dir" && row.name === "src",
		);
		if (!directory) throw new Error("missing src row");
		expect(directory.counts).toEqual({
			modified: 1,
			added: 1,
			deleted: 1,
			conflicted: 0,
		});
		expect(formatGitChangeCounts(directory.counts)).toBe("~1 +1 -1");
		const file = rows.find((row) => row.kind === "file" && row.name === "a.ts");
		if (!file) throw new Error("missing a.ts row");
		expect(formatGitChangeCounts(file.counts)).toBe("~1");
	});

	test("uses line stats for file rows and falls back to file counts", () => {
		expect(
			gitChangeLineSummary({ ...change("a.ts"), additions: 3, deletions: 1 }),
		).toBe("+3 -1");
		expect(
			gitChangeLineSummary({ ...change("a.ts"), additions: 0, deletions: 0 }),
		).toBe("+0 -0");
		expect(gitChangeLineSummary(change("a.ts"))).toBe("~1");
		expect(
			gitChangeLineSummary({ ...change("new.ts"), kind: "added" as const }),
		).toBe("+1");
	});

	test("summarizes modified, added, deleted and conflicted changes", () => {
		const changes = [
			change("src/a.ts"),
			change("README.md"),
			{ ...change("LICENSE"), kind: "added" as const },
			{ ...change("old.txt"), kind: "deleted" as const },
			{ ...change("new.txt"), kind: "untracked" as const },
			{ ...change("conflict.txt"), kind: "conflicted" as const },
		];
		expect(gitChangeSummary(changes)).toBe("~2 +2 -1 !1");
		expect(gitChangeSummary([])).toBe("");
	});

	test("filters commits by subject, author, sha or refs", () => {
		const commits: GitCommit[] = [
			{
				sha: "aaaa1111",
				shortSha: "aaaa111",
				subject: "Add panel layout",
				author: "Ada",
				refs: ["HEAD -> main"],
			},
			{
				sha: "bbbb2222",
				shortSha: "bbbb222",
				subject: "Fix filter clear",
				author: "Grace",
			},
		];
		expect(filterGitCommits(commits, "")).toBe(commits);
		expect(
			filterGitCommits(commits, "panel").map((entry) => entry.sha),
		).toEqual(["aaaa1111"]);
		expect(
			filterGitCommits(commits, "grace").map((entry) => entry.sha),
		).toEqual(["bbbb2222"]);
		expect(filterGitCommits(commits, "bbbb").map((entry) => entry.sha)).toEqual(
			["bbbb2222"],
		);
		expect(filterGitCommits(commits, "main").map((entry) => entry.sha)).toEqual(
			["aaaa1111"],
		);
		expect(filterGitCommits(commits, "missing")).toEqual([]);
	});

	test("filters changes by path or kind, case-insensitively", () => {
		const changes = [
			change("src/lib/b.ts"),
			change("README.md"),
			{ ...change("LICENSE"), kind: "added" as const },
		];
		expect(filterGitChanges(changes, "")).toBe(changes);
		expect(filterGitChanges(changes, "  ")).toBe(changes);
		expect(
			filterGitChanges(changes, "LIB/").map((entry) => entry.path),
		).toEqual(["src/lib/b.ts"]);
		expect(
			filterGitChanges(changes, "readme").map((entry) => entry.path),
		).toEqual(["README.md"]);
		expect(
			filterGitChanges(changes, "added").map((entry) => entry.path),
		).toEqual(["LICENSE"]);
		expect(filterGitChanges(changes, "missing")).toEqual([]);
	});
});
