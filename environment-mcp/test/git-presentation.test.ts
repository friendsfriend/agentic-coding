import { expect, test } from "bun:test";
import type { GitCommitDetail } from "../src/domain/git-actions.ts";
import { boundGitCommitDetail } from "../src/domain/git-presentation.ts";

test("commit details preserve normal output and bound oversized diffs and metadata", () => {
	const detail: GitCommitDetail = {
		sha: "a".repeat(40),
		shortSha: "a".repeat(7),
		subject: "changed",
		author: "Fixture",
		parents: [],
		body: "changed\n",
		files: [{ path: "file.txt", additions: 1, deletions: 1 }],
		diff: "-one\n+two\n",
		truncated: false,
	};
	expect(boundGitCommitDetail(detail)).toEqual(detail);
	for (const oversized of [
		{ ...detail, diff: "+changed\n".repeat(16_000) },
		{
			...detail,
			body: "body line\n".repeat(16_000),
			diff: "+changed\n".repeat(16_000),
		},
	]) {
		const result = boundGitCommitDetail(oversized);
		expect(result.truncated).toBe(true);
		expect(Buffer.byteLength(result.diff)).toBeLessThanOrEqual(48 * 1024);
		expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(
			120 * 1024,
		);
		expect(result.sha).toBe(detail.sha);
	}
});
