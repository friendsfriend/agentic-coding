import { expect, test } from "bun:test";
import type { Context } from "@opencode/plugin/tui/context";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import { FileDiff } from "../../../src/features/developer-review/file-diff.tsx";
import { reviewFiles } from "../../../src/features/developer-review/frozen-diff.ts";
import type {
	Note,
	RangeNote,
	Review,
} from "../../../src/features/developer-review/protocol.ts";

import { modalKeymap } from "./host-keymap";

const context = {
	theme: {
		background: { raised: { high: "#29446d", max: "#743a00" } },
		text: {
			base: "white",
			muted: "gray",
			formfield: { focused: "cyan" },
			feedback: {
				warning: { base: "yellow" },
				info: { base: "cyan" },
				success: { base: "green" },
			},
		},
		diff: {
			text: { added: "green", removed: "red" },
			background: { added: "#203020", removed: "#302020" },
			highlight: { added: "#304030", removed: "#403030" },
		},
	},
} as unknown as Context;

const path = "src/frozen.txt";
const anchor = { path, oldLine: 11, newLine: 22 };
const review: Review = {
	id: "frozen",
	scope: "frozen",
	baseline: "base",
	summary: "",
	files: [
		{
			path,
			patch: [
				"diff --git a/src/frozen.txt b/src/frozen.txt",
				"old mode 100644",
				"new mode 100755",
				"index 12345..67890",
				"--- a/src/frozen.txt",
				"+++ b/src/frozen.txt",
				"@@ -10,3 +20,4 @@ landmark",
				" first context",
				"-old source",
				"+fresh source",
				"+extra wrapping source words that require multiple visual lines",
				" final context",
				"\\ No newline at end of file",
				"@@ -32 +43 @@ another",
				"-last old",
				"+last new",
				"",
			].join("\n"),
		},
	],
	annotations: [
		{ anchor: { path, newLine: 22 }, text: "Priority note" },
		{ anchor, text: "Wrong tuple" },
		{ anchor: { path: "other", newLine: 22 }, text: "Wrong path" },
	],
	comments: [
		{
			anchor: { path, oldLine: 12, newLine: 23 },
			text: "Saved developer note",
		},
		{ text: "Overall only" },
	],
};

test("wide diff keeps a note at its paired line in an uneven replacement", async () => {
	const annotations = [
		{ anchor: { path, newLine: 1 }, text: "Review this replacement" },
	];
	const [file] = reviewFiles({
		...review,
		annotations,
		files: [
			{
				path,
				patch: [
					"--- a/src/frozen.txt",
					"+++ b/src/frozen.txt",
					"@@ -1,24 +1 @@",
					...Array.from({ length: 24 }, (_, i) => `-removed ${i + 1}`),
					"+replacement",
					"",
				].join("\n"),
			},
		],
	});
	const keymap = modalKeymap(
		() => true,
		() => {},
	);
	await using ui = await testRender(
		() => (
			<FileDiff
				context={{ ...context, keymap: keymap as unknown as Context["keymap"] }}
				file={file}
				annotations={annotations}
				comments={[]}
				current={() => true}
				comment={async () => {}}
			/>
		),
		{ width: 180, height: 22 },
	);
	const frame = await ui.waitForFrame((frame) =>
		frame.includes("Review this replacement"),
	);
	const rows = frame.split("\n");
	const pair = rows.findIndex((line) => line.includes("1 + replacement"));
	expect(pair).toBeGreaterThanOrEqual(0);
	expect(rows[pair]).toContain("1 - removed 1");
	expect(rows[pair + 2]).toContain("◆ Agent: Review this replacement");
	expect(rows[pair + 4]).toContain("2 - removed 2");
	await ui.mockMouse.click(rows[pair].indexOf("1 + replacement"), pair);
	await ui.waitForFrame(
		(frame) =>
			/H1 \+1 *$/m.test(frame) && frame.includes("Review this replacement"),
	);
});

test("the native wrapped drag composes mixed rows, refuses cross-hunk selection, and reveals a retry in place", async () => {
	const [file] = reviewFiles(review);
	const keymap = modalKeymap(
		() => true,
		() => {
			throw new Error("unexpected host close");
		},
	);
	const [comments, setComments] = createSignal(review.comments);
	const submitted: (Note | RangeNote)[] = [];
	const detachedFailure = Promise.withResolvers<never>();
	await using ui = await testRender(
		() => (
			<FileDiff
				context={{ ...context, keymap: keymap as unknown as Context["keymap"] }}
				file={file}
				annotations={review.annotations}
				comments={comments()}
				current={() => true}
				comment={async (note) => {
					submitted.push(note);
					if (submitted.length === 1) await detachedFailure.promise;
					if (submitted.length === 2) throw new Error("Write rejected; retry.");
					setComments([...comments(), note]);
				}}
			/>
		),
		{ width: 100, height: 36, kittyKeyboard: true },
	);
	keymap.attach(ui.renderer);
	const full = await ui.waitForFrame((frame) =>
		frame.includes("43 + last new"),
	);
	const fullRows = full.split("\n");
	expect(fullRows.find((line) => line.includes(path))).toStartWith(`  ${path}`);
	expect(fullRows.find((line) => line.includes("PgUp/PgDn"))).toStartWith(
		"  ↑/↓ select",
	);
	for (const token of [
		`${path} +3 -2`,
		"old mode 100644",
		"new mode 100755",
		"20   first context",
		"11 - old source",
		"21 + fresh source",
		"No newline at end of file",
		"32 - last old",
		"Developer: Saved developer note",
	])
		expect(full).toContain(token);
	for (const token of [
		"diff --git",
		"index 12345",
		"--- a/",
		"+++ b/",
		"@@",
		"Wrong tuple",
		"Wrong path",
		"Overall only",
	])
		expect(full).not.toContain(token);
	expect(full).toMatch(
		/extra wrapping[^\n]*\n[^\n]*┃ *\n[^\n]*┃ ◆ Agent: Priority note[^\n]*\n[^\n]*┃ *\n/,
	);
	ui.mockInput.pressEnter();
	expect(ui.captureCharFrame()).not.toContain("Enter saves");
	ui.mockInput.pressKey("c");
	const empty = await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	const rows = empty.split("\n");
	const row = rows.findIndex((line) => line.includes("Comment · old 10"));
	expect(rows.slice(row - 1, row + 2).map((line) => line.trim())).toEqual([
		"┃",
		"┃ Comment · old 10 / new 20",
		"┃",
	]);
	expect(rows[row - 2].trim()).not.toStartWith("┃");
	expect(rows[row + 2]).toContain("11 - old source");
	expect(ui.renderer.getCursorState()).toMatchObject({
		x: rows[row].indexOf("Comment · old 10") + 1,
		y: row + 1,
		visible: true,
	});
	ui.resize(16, 36);
	await ui.waitForFrame((frame) => /^ {2}froz… -10\/\+20 *$/m.test(frame));
	ui.resize(100, 18);
	await ui.waitForFrame((frame) => frame.includes("Comment · old 10"));
	const wheelAway = async (label: string) => {
		for (let i = 0; i < 8; i++) await ui.mockMouse.scroll(1, 5, "down");
		await ui.waitForFrame(
			(frame) => frame.includes("Enter saves") && !frame.includes(label),
		);
	};
	await wheelAway("Comment · old 10");
	await ui.mockInput.typeText("Resumed draft");
	await ui.waitForFrame((frame) => frame.includes("Resumed draft"));
	await wheelAway("Resumed draft");
	ui.mockInput.pressArrow("left");
	await ui.waitForFrame((frame) => frame.includes("Resumed draft"));
	await wheelAway("Resumed draft");
	ui.mockInput.pressEscape();
	await ui.waitForFrame(
		(frame) =>
			frame.includes("first context") && !frame.includes("Enter saves"),
	);
	ui.resize(100, 36);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Comment · old 10"));
	await ui.mockInput.typeText("Detached draft");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => submitted.length === 1);
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) => frame.includes("Write pending"));
	detachedFailure.reject(new Error("Detached write rejected"));
	await ui.waitForFrame((frame) => frame.includes("c recovers draft"));
	ui.resize(16, 36);
	ui.mockInput.pressArrow("down");
	await ui.waitForFrame((frame) => /^ {2}froze… H1 -11 *$/m.test(frame));
	ui.mockInput.pressArrow("up");
	ui.resize(40, 36);
	const narrow = await ui.waitForFrame((frame) =>
		frame.includes("multiple visual lines"),
	);
	const locate = (frame: string, label: string) => {
		const lines = frame.split("\n");
		const y = lines.findIndex((line) => line.includes(label));
		expect(y).toBeGreaterThanOrEqual(0);
		return [lines[y].indexOf(label), y] as const;
	};
	await ui.mockMouse.drag(
		...locate(narrow, "last old"),
		...locate(narrow, "old source"),
		0,
		{ delayMs: 0 },
	);
	const refusalWithRecovery = (frame: string) =>
		frame.includes("within one diff hunk") &&
		frame.includes("↑/↓ then c recovers draft");
	await ui.waitForFrame(refusalWithRecovery);
	ui.resize(40, 10);
	await ui.waitForFrame(refusalWithRecovery);
	ui.mockInput.pressKey("c");
	await ui.flush();
	expect(ui.captureCharFrame()).not.toContain("Enter saves");
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Detached draft") && frame.includes("Enter saves"),
	);
	ui.mockInput.pressEscape();
	ui.resize(100, 36);
	const cutoff = await ui.waitForFrame(
		(frame) => frame.includes("old source") && frame.includes("final context"),
	);
	await ui.mockMouse.click(...locate(cutoff, "final context"));
	ui.resize(17, 36);
	await ui.waitForFrame((frame) => /^ {2}fr… H1 -12\/\+23 *$/m.test(frame));
	ui.resize(100, 36);
	const rangeFrame = await ui.waitForFrame(
		(frame) => frame.includes("old source") && frame.includes("final context"),
	);
	await ui.mockMouse.drag(
		...locate(rangeFrame, "old source"),
		...locate(rangeFrame, "final context"),
		0,
		{ delayMs: 0 },
	);
	ui.mockInput.pressKey("c");
	ui.resize(18, 36);
	await ui.waitForFrame((frame) => /^ {2}fr… -11→-12\/\+23 *$/m.test(frame));
	ui.mockInput.pressEscape();
	ui.resize(40, 36);
	const frame = await ui.waitForFrame((frame) =>
		frame.includes("multiple visual lines"),
	);
	await ui.mockMouse.drag(
		...locate(frame, "multiple visual lines"),
		...locate(frame, "old source"),
		0,
		{ delayMs: 0 },
	);
	expect(ui.renderer.getSelection()?.getSelectedText()).toContain(
		"fresh source",
	);
	ui.renderer.clearSelection();
	await ui.flush();
	const selectedFrame = ui.captureCharFrame();
	const spans = ui.captureSpans();
	for (const label of ["old source", "fresh source", "multiple visual lines"]) {
		const [column, row] = locate(selectedFrame, label);
		let right = 0;
		const span = spans.lines[row].spans.find((cell) => {
			right += cell.width;
			return column < right;
		});
		expect(span?.bg.toString()).toBe("rgba(0.16, 0.27, 0.43, 1.00)");
	}
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	const draft = `First line\n  ${"feedback ".repeat(240)}`;
	await ui.mockInput.typeText("First line\n  feedback ");
	const end = await ui.waitForFrame(
		(frame) => frame.includes("feedback") && frame.includes("First line"),
	);
	expect(end).toMatch(
		/◆ Agent: Priority note[^\n]*\n[^\n]*┃ *\n[^\n]*┃ *\n[^\n]*┃ First line[^\n]*\n[^\n]*┃ +feedback/,
	);
	ui.mockInput.pressArrow("up");
	await ui.waitForFrame((frame) => frame.includes("First line"));
	ui.mockInput.pressArrow("down");
	await ui.mockInput.typeText("feedback ".repeat(239));
	ui.resize(40, 14);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) => frame.includes("feedback c") && frame.includes("Enter saves"),
	);
	const text = `${draft}c`;
	ui.mockInput.pressEnter();
	await ui.waitForFrame((frame) => frame.includes("Write rejected; retry."));
	ui.resize(40, 36);
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Developer: old") && !frame.includes("Enter saves"),
	);
	expect(submitted.slice(1)).toEqual(
		Array(2).fill({
			range: { start: { path, oldLine: 11 }, end: { path, newLine: 22 } },
			text,
		}),
	);
});

test("metadata-only patches show meaningful metadata and cannot open an editor", async () => {
	const file = {
		path,
		patch:
			"diff --git a/old b/new\nsimilarity index 100%\nrename from old\nrename to new\n",
		additions: 0,
		deletions: 0,
		marker: undefined,
		indicator: "M",
	};
	const keymap = modalKeymap(() => true);
	await using ui = await testRender(
		() => (
			<FileDiff
				context={{ ...context, keymap: keymap as unknown as Context["keymap"] }}
				file={file}
				annotations={[]}
				comments={[]}
				current={() => true}
				comment={() => {
					throw new Error("metadata is not an anchor");
				}}
			/>
		),
		{ width: 80, height: 20 },
	);
	keymap.attach(ui.renderer);
	await ui.waitForFrame((frame) => frame.includes("rename to new"));
	ui.mockInput.pressKey("c");
	await ui.flush();
	const frame = ui.captureCharFrame();
	expect(frame).toContain(`${path} +0 -0`);
	expect(frame).toContain("rename from old");
	expect(frame).not.toContain("Enter saves");
});
