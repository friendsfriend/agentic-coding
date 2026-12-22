import { expect, test } from "bun:test";
import { interactiveRebaseEditorMessages } from "../src/adapters/process/git-actions.ts";
import type { GitWriteRequest } from "../src/domain/git-actions.ts";
import {
	gitWriteArgs,
	gitWriteDigest,
	validRemoteName,
	validRemoteUrl,
	validStagePath,
} from "../src/domain/git-write-rules.ts";

test("confirmation binds repository and intent but never the push passphrase", () => {
	const request: GitWriteRequest = {
		action: "push",
		branch: "main",
		remote: "origin",
		setUpstream: false,
	};
	const digest = gitWriteDigest("/repo", request);
	expect(gitWriteDigest("/repo", { ...request, passphrase: "secret" })).toBe(
		digest,
	);
	expect(gitWriteDigest("/another-repo", request)).not.toBe(digest);
	expect(gitWriteDigest("/repo", { ...request, branch: "other" })).not.toBe(
		digest,
	);
});

test("Git remote and staging inputs reject credentials, options and path escape", () => {
	expect(validRemoteName("origin")).toBe(true);
	expect(validRemoteUrl("git@example.invalid:team/repo.git")).toBe(true);
	expect(validRemoteUrl("https://example.invalid/team/repo.git")).toBe(true);
	expect(validStagePath("src/changed file.ts")).toBe(true);
	expect(validRemoteName("--upload-pack=bad")).toBe(false);
	expect(validRemoteUrl("https://user:token@example.invalid/repo.git")).toBe(
		false,
	);
	expect(validStagePath("../outside")).toBe(false);
});

test("write commands preserve literal messages, selected paths and annotated tag intent", () => {
	const message = "literal message; not a shell command";
	expect(
		gitWriteArgs({ action: "commit-paths", paths: ["a file.txt"], message })
			.args,
	).toEqual(["commit", "-m", message, "--", "a file.txt"]);
	expect(gitWriteArgs({ action: "commit-amend", message }).args).toEqual([
		"commit",
		"--amend",
		"-m",
		message,
	]);
	expect(gitWriteArgs({ action: "tag", name: "v1", message }).args).toEqual([
		"tag",
		"-a",
		"v1",
		"-m",
		message,
	]);
	expect(gitWriteArgs({ action: "stash-pop", index: 2 }).args).toEqual([
		"stash",
		"pop",
		"stash@{2}",
	]);
});

test("push commands select an exact tag or lease and never put credentials in argv", () => {
	const lease = "a".repeat(40);
	const force = gitWriteArgs(
		{
			action: "push-force",
			branch: "main",
			remote: "origin",
			passphrase: "secret",
		},
		lease,
	).args;
	expect(force).toEqual([
		"push",
		`--force-with-lease=main:${lease}`,
		"origin",
		"main",
	]);
	expect(force).not.toContain("secret");
	expect(
		gitWriteArgs({ action: "push-tag", name: "v1", remote: "origin" }).args,
	).toEqual(["push", "origin", "refs/tags/v1"]);
	expect(
		gitWriteArgs({ action: "stash", paths: ["src/a.ts", "src/b.ts"] }).args,
	).toEqual([
		"stash",
		"push",
		"--include-untracked",
		"--",
		"src/a.ts",
		"src/b.ts",
	]);
	expect(
		gitWriteArgs({ action: "discard-paths", paths: ["src/a.ts"] }).args,
	).toEqual([
		"restore",
		"--source=HEAD",
		"--staged",
		"--worktree",
		"--",
		"src/a.ts",
	]);
});

test("interactiveRebaseEditorMessages emits one slot per Git GIT_EDITOR invocation", () => {
	expect(
		interactiveRebaseEditorMessages([
			{ action: "pick", sha: "a".repeat(40) },
			{ action: "squash", sha: "b".repeat(40), message: "M1" },
			{ action: "drop", sha: "x".repeat(40) },
			{ action: "squash", sha: "c".repeat(40), message: "M2" },
			{ action: "fixup", sha: "d".repeat(40) },
			{ action: "reword", sha: "e".repeat(40), message: "M3" },
			{ action: "pick", sha: "f".repeat(40) },
			{ action: "squash", sha: "g".repeat(40) },
		]),
	).toEqual(["M1\n\nM2", "M3", undefined]);
});
