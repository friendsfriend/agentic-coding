import { describe, expect, test } from "bun:test";
import {
	anchorKey,
	buildFileTree,
	buildSplitRows,
	fileFeedbackCounts,
	fileName,
	filterReviewFiles,
	parseReviewFile,
	type Review,
	resolveSelectionSpan,
} from "../gui/model";

describe("developer-review gui model", () => {
	test("parses diff anchors, split pairs, file tree compaction, and feedback counts", () => {
		const patch = [
			"diff --git a/src/a.ts b/src/a.ts",
			"new file mode 100644",
			"@@ -0,0 +1,2 @@",
			"+const a = 1;",
			"+const b = 2;",
		].join("\n");

		const parsed = parseReviewFile({ path: "src/a.ts", patch });
		expect(parsed.indicator).toBe("A");
		expect(parsed.additions).toBe(2);
		expect(parsed.deletions).toBe(0);
		const anchors = parsed.rows.flatMap((row) =>
			row.anchor ? [row.anchor] : [],
		);
		expect(anchors).toEqual([
			{ path: "src/a.ts", newLine: 1 },
			{ path: "src/a.ts", newLine: 2 },
		]);
		expect(anchorKey(anchors[0])).toBe('["src/a.ts",null,1]');

		const modPatch = [
			"diff --git a/opencode/plugin/vim/init.ts b/opencode/plugin/vim/init.ts",
			"@@ -1,2 +1,2 @@",
			"-const oldVal = 1;",
			"+const newVal = 2;",
			" const keep = true;",
		].join("\n");
		const mod = parseReviewFile({
			path: "opencode/plugin/vim/init.ts",
			patch: modPatch,
		});
		const split = buildSplitRows(mod.rows);
		expect(split.filter((r) => !r.banner)).toHaveLength(2);
		expect(split[2]?.left?.kind).toBe("del");
		expect(split[2]?.right?.kind).toBe("add");
		expect(split[3]?.left?.kind).toBe("context");
		expect(split[3]?.right?.kind).toBe("context");

		const tree = buildFileTree([parsed, mod], new Set());
		expect(fileName("opencode/plugin/vim/init.ts")).toBe("init.ts");
		expect(tree.map((e) => [e.kind, e.name, e.depth])).toEqual([
			["folder", "opencode/plugin/vim", 0],
			["file", "init.ts", 1],
			["folder", "src", 0],
			["file", "a.ts", 1],
		]);
		const collapsedTree = buildFileTree(
			[parsed, mod],
			new Set(["opencode/plugin/vim"]),
		);
		expect(collapsedTree.map((e) => e.name)).toEqual([
			"opencode/plugin/vim",
			"src",
			"a.ts",
		]);

		const review: Review = {
			id: "rev_1",
			scope: "direct",
			baseline: "abc123",
			summary: "Add a.ts",
			files: [{ path: "src/a.ts", patch }],
			annotations: [{ anchor: anchors[0], text: "Agent note" }],
			comments: [
				{ anchor: anchors[1], text: "Single line comment" },
				{ range: { start: anchors[0], end: anchors[1] }, text: "Range" },
				{ text: "General note" },
			],
		};
		const counts = fileFeedbackCounts(review);
		expect(counts.get("src/a.ts")).toEqual({
			agent: 1,
			developer: 2,
		});

		expect(
			filterReviewFiles([parsed, mod], counts, "all").map((f) => f.path),
		).toEqual(["src/a.ts", "opencode/plugin/vim/init.ts"]);
		expect(
			filterReviewFiles([parsed, mod], counts, "highlighted").map(
				(f) => f.path,
			),
		).toEqual(["src/a.ts"]);
		expect(
			filterReviewFiles([parsed, mod], counts, "commented").map((f) => f.path),
		).toEqual(["src/a.ts"]);

		const forwardSpan = resolveSelectionSpan(
			parsed.rows,
			anchors[0],
			anchors[1],
		);
		expect(forwardSpan?.start).toEqual(anchors[0]);
		expect(forwardSpan?.end).toEqual(anchors[1]);
		const reverseSpan = resolveSelectionSpan(
			parsed.rows,
			anchors[1],
			anchors[0],
		);
		expect(reverseSpan?.start).toEqual(anchors[0]);
		expect(reverseSpan?.end).toEqual(anchors[1]);
	});
});
