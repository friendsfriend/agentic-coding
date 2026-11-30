import { describe, expect, test } from "bun:test";
import {
	buildCommitTree,
	buildGitTree,
	commitDiffChunks,
	commitFilePatch,
	filterCommitFiles,
	filterGitChanges,
	filterGitCommits,
} from "../src/environments/git-tree.ts";
import type {
	GitChange,
	GitCommit,
	GitCommitFile,
} from "../src/environments/model.ts";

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
			["dir", "src", 0, 2],
			["dir", "lib", 1, 1],
			["file", "b.ts", 2, 1],
			["file", "a.ts", 1, 1],
			["file", "README.md", 0, 1],
		]);
		expect(rows.find((row) => row.name === "a.ts")?.change?.staged).toBe(true);
	});

	test("collapsed directories hide descendants but keep counts", () => {
		const changes = [
			change("src/a.ts"),
			change("src/lib/b.ts"),
			change("README.md"),
		];
		expect(
			buildGitTree(changes, new Set(["src"])).map((row) => row.name),
		).toEqual(["src", "README.md"]);
		expect(
			buildGitTree(changes, new Set(["src/lib"])).map((row) => row.name),
		).toEqual(["src", "lib", "a.ts", "README.md"]);
		expect(buildGitTree(changes, new Set(["src"]))[0]).toMatchObject({
			kind: "dir",
			fileCount: 2,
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
				kind: "file",
				name: "a.ts",
				path: "a.ts",
				depth: 0,
				fileCount: 1,
				change: change("a.ts"),
			},
		]);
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
