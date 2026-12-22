import { describe, expect, test } from "bun:test";
import {
	anchorKey,
	buildFileTree,
	buildSplitRows,
	collectFeedbackTargets,
	collectHunkTargets,
	fileFeedbackCounts,
	fileName,
	filterReviewFiles,
	parseReviewFile,
	parseReviewSummaryList,
	type Review,
	resolveSelectionSpan,
	stepNavTarget,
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

		const parsedHistory = parseReviewSummaryList([
			{
				id: "rev_1",
				messageID: "msg_1",
				scope: "Uncommitted checkout changes",
				summary: "Add a.ts",
				status: "accepted",
				stats: {
					files: 2,
					additions: 10,
					deletions: 3,
					annotations: 1,
					comments: 0,
				},
			},
			{ invalid: true },
		]);
		expect(parsedHistory).toHaveLength(1);
		expect(parsedHistory[0]?.messageID).toBe("msg_1");
		expect(parsedHistory[0]?.status).toBe("accepted");
		expect(parsedHistory[0]?.stats.additions).toBe(10);

		const hunkTargets = collectHunkTargets([parsed, mod]);
		expect(hunkTargets.map((t) => t.path)).toEqual([
			"src/a.ts",
			"opencode/plugin/vim/init.ts",
		]);
		const firstHunk = stepNavTarget(hunkTargets, "src/a.ts", undefined, 1);
		expect(firstHunk?.index).toBe(0);
		const secondHunk = stepNavTarget(
			hunkTargets,
			firstHunk?.target.path ?? "",
			firstHunk?.target.rowIndex,
			1,
		);
		expect(secondHunk?.index).toBe(1);
		const wrappedHunk = stepNavTarget(
			hunkTargets,
			secondHunk?.target.path ?? "",
			secondHunk?.target.rowIndex,
			1,
		);
		expect(wrappedHunk?.index).toBe(0);

		const feedbackTargets = collectFeedbackTargets([parsed, mod], review);
		expect(feedbackTargets).toHaveLength(2);
		expect(feedbackTargets.every((t) => t.path === "src/a.ts")).toBe(true);
		const prevFeedback = stepNavTarget(
			feedbackTargets,
			"src/a.ts",
			undefined,
			-1,
		);
		expect(prevFeedback?.index).toBe(1);
	});
});
