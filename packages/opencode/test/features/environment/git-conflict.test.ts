import { describe, expect, test } from "bun:test";
import { gitConflictPrompt } from "../../../src/features/environment/views/git-conflict.ts";

describe("git conflict prompt", () => {
	test("describes the operation, conflicts and completion goal", () => {
		const prompt = gitConflictPrompt("/repo", {
			operation: "cherry-pick",
			current: "main",
			source: "feature",
			commits: ["a".repeat(40), "b".repeat(40)],
			conflicts: ["src/a.ts"],
			status: "UU src/a.ts",
			diff: "<<<<<<< HEAD\nmain\n=======\nfeature\n>>>>>>> feature",
			truncated: false,
		});
		expect(prompt).toContain("in-progress git cherry-pick");
		expect(prompt).toContain("Current branch: main");
		expect(prompt).toContain("Source branch: feature");
		expect(prompt).toContain("src/a.ts");
		expect(prompt).toContain("git cherry-pick --continue");
		expect(prompt).toContain("Do not push");
	});

	test("uses the rebase continuation for rebases", () => {
		const prompt = gitConflictPrompt("/repo", {
			operation: "rebase",
			current: "feature",
			commits: [],
			conflicts: ["file.txt"],
			status: "",
			diff: "",
			truncated: false,
		});
		expect(prompt).toContain("git rebase --continue");
		expect(prompt).toContain("Unmerged files");
	});
});
