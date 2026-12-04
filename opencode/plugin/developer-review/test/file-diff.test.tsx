import { expect, test } from "bun:test";
import type { Context } from "@opencode/plugin/tui/context";
import { RGBA } from "@opentui/core";
import { testRender } from "@opentui/solid";
import { createSignal, Show } from "solid-js";
import { FileDiff } from "../src/file-diff";
import { reviewFiles } from "../src/frozen-diff";
import type { Anchor, Review } from "../src/protocol";

const context = {
	theme: {
		background: { raised: { high: "#29446d", max: "#743a00" } },
		text: {
			base: "white",
			muted: "gray",
			feedback: { warning: { base: "yellow" } },
		},
		diff: { text: { added: "green", removed: "red" } },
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

test("frozen rows retain native numbering, landmarks and independent exact notes through resize", async () => {
	const [file] = reviewFiles(review);
	const [visible, setVisible] = createSignal(true);
	const [authorized, setAuthorized] = createSignal(true);
	const submitted: { anchor: Anchor; text: string }[] = [];
	await using ui = await testRender(
		() => (
			<Show when={visible()}>
				<FileDiff
					context={context}
					file={file}
					annotations={review.annotations}
					comments={review.comments}
					ordinal={2}
					total={3}
					current={() => visible() && authorized()}
					dismiss={() => setVisible(false)}
					comment={(anchor, text) => submitted.push({ anchor, text })}
				/>
			</Show>
		),
		{ width: 100, height: 36, kittyKeyboard: true },
	);
	const full = await ui.waitForFrame((frame) =>
		frame.includes("43 + last new"),
	);
	for (const token of [
		path,
		"1/7",
		"old mode 100644",
		"new mode 100755",
		"index 12345..67890",
		"--- a/src/frozen.txt",
		"+++ b/src/frozen.txt",
		"@@ -10,3 +20,4 @@ landmark",
		"20   first context",
		"11 - old source",
		"21 + fresh source",
		"@@ -32 +43 @@ another",
		"32 - last old",
	])
		expect(full).toContain(token);
	expect(full).toMatch(
		/22 \+ extra wrapping source[^\n]*\n[^\n]*Priority note[^\n]*\n[^\n]*23 {3}final context[^\n]*\n[^\n]*No newline at end of file[^\n]*\n[^\n]*Saved developer note/,
	);
	for (const absent of ["Wrong tuple", "Wrong path", "Overall only"])
		expect(full).not.toContain(absent);
	for (let i = 0; i < 3; i++) ui.mockInput.pressArrow("down");
	await ui.flush();
	ui.resize(34, 17);
	await ui.waitForFrame(
		(frame) => frame.includes("4/7") && frame.includes("Priority note"),
	);
	const row = ui
		.captureSpans()
		.lines.find(({ spans }) =>
			spans.some(({ text }) => text.includes("extra wrapping")),
		);
	expect(
		row?.spans.find(({ text }) => text.includes("extra wrapping"))?.bg.toInts(),
	).toEqual(RGBA.fromHex("#29446d").toInts());
	expect(
		row?.spans.find(({ text }) => text.includes("+"))?.bg.toInts(),
	).toEqual(RGBA.fromHex("#743a00").toInts());
	ui.mockInput.pressArrow("down");
	await ui.waitForFrame(
		(frame) => frame.includes("5/7") && frame.includes("Saved developer note"),
	);
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Comment · old 12 / new 23") && frame.includes("┃"),
	);
	await ui.mockInput.typeText("discard me");
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) => !frame.includes(path));
	expect(submitted).toEqual([]);
	setVisible(true);
	await ui.waitForFrame(
		(frame) => frame.includes("1/7") && frame.includes("first context"),
	);
	for (let i = 0; i < 4; i++) ui.mockInput.pressArrow("down");
	await ui.waitForFrame((frame) => frame.includes("23   final context"));
	ui.mockInput.pressEnter();
	await ui.waitForFrame((frame) => frame.includes("Add actionable feedback"));
	ui.mockInput.pressEnter();
	expect(submitted).toEqual([]);
	await ui.mockInput.typeText("Keep this context");
	setAuthorized(false);
	ui.mockInput.pressEnter();
	expect(submitted).toEqual([]);
	setAuthorized(true);
	ui.mockInput.pressEnter();
	expect(submitted).toEqual([
		{ anchor: { path, oldLine: 12, newLine: 23 }, text: "Keep this context" },
	]);
});

test("metadata-only patches remain readable and cannot open an anchored editor", async () => {
	const file = {
		path,
		patch:
			"diff --git a/f b/f\nGIT binary patch\nliteral 4\nLpayload\n\nliteral 0\nHpayload\n",
		additions: 0,
		deletions: 0,
		marker: undefined,
		indicator: "M",
	};
	await using ui = await testRender(
		() => (
			<FileDiff
				context={context}
				file={file}
				annotations={review.annotations}
				comments={review.comments}
				ordinal={2}
				total={3}
				current={() => true}
				dismiss={() => {
					throw new Error("unexpected dismissal");
				}}
				comment={() => {
					throw new Error("metadata is not an anchor");
				}}
			/>
		),
		{ width: 100, height: 24 },
	);
	ui.mockInput.pressEnter();
	const frame = await ui.waitForFrame((frame) => frame.includes("Hpayload"));
	expect(frame).toMatch(
		/GIT binary patch.*literal 4.*Lpayload[^\n]*\n *\n[^\n]*literal 0/s,
	);
	expect(frame).not.toContain("Add actionable feedback");
	expect(frame).toContain("File 2/3");
});

test("short layouts reveal the initial anchor and reserve the active editor across resize", async () => {
	const [file] = reviewFiles(review);
	const [comments, setComments] = createSignal<Review["comments"]>([]);
	const submitted: { anchor: Anchor; text: string }[] = [];
	await using ui = await testRender(
		() => (
			<FileDiff
				context={context}
				file={file}
				ordinal={1}
				total={3}
				annotations={review.annotations}
				comments={comments()}
				current={() => true}
				dismiss={() => {}}
				comment={(anchor, text) => submitted.push({ anchor, text })}
			/>
		),
		{ width: 60, height: 11, kittyKeyboard: true },
	);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("File 1/3") && frame.includes("20   first context"),
	);
	ui.resize(50, 10);
	await ui.waitForFrame((frame) => frame.includes("20   first context"));
	ui.mockInput.pressKey("\x1b[6~");
	await ui.waitForFrame((frame) => !frame.includes("20   first context"));
	ui.mockInput.pressEnter();
	await ui.waitForFrame((frame) => frame.includes("20   first context"));
	expect(ui.captureCharFrame()).not.toContain("Comment ·");
	ui.resize(70, 18);
	ui.mockInput.pressArrow("down");
	await ui.waitForFrame(
		(frame) => frame.includes("2/7") && frame.includes("11 - old source"),
	);
	setComments([{ anchor: { path, oldLine: 11 }, text: "Incoming note" }]);
	const updated = await ui.waitForFrame((frame) =>
		frame.includes("Incoming note"),
	);
	expect(updated).toMatch(
		/11 - old source[^\n]*\n[^\n]*Developer: Incoming note/,
	);
	expect(updated).toContain("2/7");
	ui.mockInput.pressEnter();
	await ui.waitForFrame((frame) => frame.includes("Comment · old 11 / new –"));
	await ui.mockInput.typeText("keep this draft");
	ui.resize(35, 10);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Comment · old 11 / new –") &&
			frame.includes("keep this draft"),
	);
	ui.mockInput.pressEnter();
	expect(submitted).toEqual([
		{ anchor: { path, oldLine: 11 }, text: "keep this draft" },
	]);
});
