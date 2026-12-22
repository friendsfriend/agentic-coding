import { expect, test } from "bun:test";
import { gitCommitViewHtml } from "../src/mcp/apps/git-views.ts";

function loadExtractFileDiff() {
	const start = gitCommitViewHtml.indexOf("function extractFileDiff(");
	const end = gitCommitViewHtml.indexOf("\nfunction gitDiffChild(", start);
	if (start === -1 || end === -1)
		throw new Error(
			"Expected commit child diff extraction in the generated view",
		);
	const source = gitCommitViewHtml.slice(start, end);
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	return new Function("text", `${source}\nreturn extractFileDiff;`)(text) as (
		diff: string,
		path: string,
	) => string;
}

test("commit child diff extraction handles renames, quoting and hunk text", () => {
	const extractFileDiff = loadExtractFileDiff();
	const alpha = [
		"diff --git a/alpha.ts b/alpha.ts",
		"--- a/alpha.ts",
		"+++ b/alpha.ts",
		"@@ -1,2 +0,0 @@",
		"--- a/bar",
		"-old alpha",
	].join("\n");
	const renamed = [
		"diff --git a/src/old.ts b/src/new.ts",
		"similarity index 90%",
		"rename from src/old.ts",
		"rename to src/new.ts",
		"--- a/src/old.ts",
		"+++ b/src/new.ts",
		"@@ -1 +1 @@",
		"-old",
		"+new",
	].join("\n");
	const quoted = [
		'diff --git "a/caf\\303\\251.txt" "b/na\\303\\257ve.txt"',
		"similarity index 100%",
		'rename from "caf\\303\\251.txt"',
		'rename to "na\\303\\257ve.txt"',
	].join("\n");
	const bar = [
		"diff --git a/bar b/bar",
		"--- a/bar",
		"+++ b/bar",
		"@@ -1 +1 @@",
		"-old",
		"+new",
	].join("\n");
	const diff = `${[alpha, renamed, quoted, bar].join("\n")}\n`;

	expect(extractFileDiff(diff, "bar")).toBe(`${bar}\n`);
	expect(extractFileDiff(diff, "src/{old.ts => new.ts}")).toBe(renamed);
	expect(
		extractFileDiff(diff, '"caf\\303\\251.txt" => "na\\303\\257ve.txt"'),
	).toBe(quoted);
	expect(extractFileDiff(diff, "missing.ts")).toBe("");
});
