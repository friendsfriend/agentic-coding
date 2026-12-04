import { expect, test } from "bun:test";
import type {
	Context,
	KeymapLayer,
	SlotMap,
} from "@opencode/plugin/tui/context";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { createSignal, type JSX, onCleanup, Show } from "solid-js";
import type { Anchor, Review } from "../src/protocol";
import plugin from "../src/tui";

test("inline review keeps the composer visible and opens only the activated frozen file", async () => {
	const review: Review = {
		id: "review",
		scope: "Frozen checkout",
		baseline: "base",
		summary: "Change the greeting",
		files: [
			{
				path: "src/file.txt",
				patch:
					"diff --git a/src/file.txt b/src/file.txt\nold mode 100644\nnew mode 100755\n--- a/src/file.txt\n+++ b/src/file.txt\n@@ -1,2 +1,2 @@\n-hello\n+hi\n context\n",
			},
			{
				path: "src/type.txt",
				patch: `diff --git a/src/type.txt b/src/type.txt\ndeleted file mode 100644\n--- a/src/type.txt\n+++ /dev/null\n@@ -1,16 +0,0 @@\n${Array.from({ length: 16 }, (_, i) => `-FIRST BLOCK ${i + 1}\n`).join("")}diff --git a/src/type.txt b/src/type.txt\nnew file mode 120000\n--- /dev/null\n+++ b/src/type.txt\n@@ -0,0 +1 @@\n+SECOND BLOCK\n`,
			},
			{
				path: "src/mode.txt",
				patch:
					"diff --git a/src/mode.txt b/src/mode.txt\nold mode 100644\nnew mode 100755\n",
			},
		],
		annotations: [
			{
				anchor: { path: "src/type.txt", newLine: 1 },
				text: "Check symlink",
			},
		],
		comments: [],
	};
	const [renderDialog, setDialog] = createSignal<() => JSX.Element>();
	let closeDialog: (() => void) | undefined;
	const dismiss = () => {
		setDialog(undefined);
		closeDialog?.();
		closeDialog = undefined;
	};
	let renderSlot!: (slot: SlotMap["session.composer.top"]) => JSX.Element;
	const layers = new Set<() => KeymapLayer>();
	const lineComments: Anchor[] = [];
	const submissions: string[] = [];
	let pendingReview: Review | null = review;
	let confirmation = Promise.withResolvers<boolean>();
	const commentReply = Promise.withResolvers<object>();
	const finishReply = Promise.withResolvers<{ error: string }>();
	let reads = 0;
	const context = {
		location: { directory: "/fixture" },
		data: { session: { get: () => undefined }, listen: () => () => {} },
		theme: {
			background: {
				raised: { base: "black", high: "#202020", max: "#404040" },
			},
			diff: { text: { added: "green", removed: "red" } },
			text: { base: "white", feedback: { warning: { base: "yellow" } } },
		},
		client: {
			rpc: () => ({
				pending: async () => {
					reads++;
					return pendingReview;
				},
				finish: async () => {
					submissions.push("");
					return {};
				},
				comment: async ({ comment }: { comment: { anchor: Anchor } }) => {
					lineComments.push(comment.anchor);
					return commentReply.promise;
				},
				finishWithDraft: async ({ draft }: { draft: string }) => {
					submissions.push(draft);
					if (submissions.length === 1) return finishReply.promise;
					pendingReview = null;
					return {};
				},
			}),
		},
		keymap: {
			layer: (layer: () => KeymapLayer) => {
				layers.add(layer);
				onCleanup(() => layers.delete(layer));
			},
		},
		ui: {
			slot: ({ render }: { render: typeof renderSlot }) => {
				renderSlot = render;
			},
			toast: { show: () => {} },
			dialog: {
				show: (render: () => JSX.Element, onClose?: () => void) => {
					closeDialog = onClose;
					setDialog(() => render);
				},
				clear: dismiss,
				set: () => {},
				prompt: async () => "Keep the context",
				confirm: () => confirmation.promise,
			},
		},
	} as unknown as Context;
	await plugin.setup(context);
	const run = (bind: string) => {
		for (const layer of layers) {
			const config = layer();
			if (
				config.enabled === false ||
				(typeof config.enabled === "function" && !config.enabled())
			)
				continue;
			const command = config.commands?.find(
				(command) => command.bind === bind || command.id === bind,
			);
			if (command) {
				const result = command.run?.();
				if (result !== false) return result;
			}
		}
		throw new Error(`Not available: ${bind}`);
	};
	await using ui = await testRender(
		() => (
			<box flexDirection="column">
				{renderSlot({ sessionID: "owner" } as SlotMap["session.composer.top"])}
				<input focused placeholder="Session prompt" />
				<Show when={renderDialog()}>
					{(render) => (
						<box
							position="absolute"
							top={0}
							left={0}
							right={0}
							backgroundColor="black"
						>
							{render()()}
						</box>
					)}
				</Show>
			</box>
		),
		{ width: 100, height: 36 },
	);
	const regular = await ui.waitForFrame(
		(frame) =>
			frame.includes("Session prompt") &&
			frame.includes("General feedback") &&
			frame.includes("◆"),
	);
	expect(regular).toContain(review.summary);
	expect(regular).toContain("◆");
	expect(regular).toMatch(/type\.txt ◆\s+\+1 −16 T/);
	expect(regular).toMatch(/mode\.txt\s+\+0\s+−0 M/);
	expect(regular.indexOf("Implementation summary")).toBeLessThan(
		regular.indexOf("Changes"),
	);
	expect(regular.indexOf("General feedback")).toBeLessThan(
		regular.indexOf("Changes"),
	);
	const finishRow = regular
		.split("\n")
		.findIndex((line) => line.includes("[Finish]"));
	expect(finishRow).toBeGreaterThan(
		regular.split("\n").findIndex((line) => line.includes("mode.txt")),
	);
	expect(regular.indexOf("Finish")).toBeLessThan(
		regular.indexOf("Session prompt"),
	);
	expect(regular).not.toContain("FIRST BLOCK");
	expect(regular).not.toContain("┌");
	run("developer-review.open");
	ui.mockInput.pressArrow("left");
	const folded = await ui.waitForFrame((frame) => frame.includes("▸ src"));
	expect(folded.split("\n")[finishRow]).toContain("[Finish]");
	ui.mockInput.pressArrow("right");
	const focusedTree = await ui.waitForFrame(
		(frame) => frame.includes("> ▾ src") && frame.includes("mode.txt"),
	);
	const directoryRow = focusedTree
		.split("\n")
		.findIndex((line) => line.includes("▾ src"));
	const treeBackgrounds = () =>
		ui
			.captureSpans()
			.lines[directoryRow].spans.map((span) => span.bg.toString());
	const selectedBackground = "rgba(0.25, 0.25, 0.25, 1.00)";
	expect(treeBackgrounds()).toContain(selectedBackground);
	const composerRow = focusedTree
		.split("\n")
		.findIndex((line) => line.includes("Session prompt"));
	await ui.mockMouse.click(5, composerRow);
	await ui.waitForFrame((frame) => !frame.includes("> ▾ src"));
	expect(treeBackgrounds()).not.toContain(selectedBackground);
	ui.resize(92, 8);
	await ui.waitForFrame((frame) => frame.includes("Session prompt"));
	ui.mockInput.pressEnter();
	expect(renderDialog()).toBeUndefined();
	run("developer-review.open");
	run("shift+tab");
	run("shift+tab");
	await ui.waitForFrame(
		(frame) =>
			frame.includes(review.summary) && frame.includes("Session prompt"),
	);
	run("tab");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Optional feedback") && frame.includes("Session prompt"),
	);
	await ui.mockInput.typeText("Draft");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("General feedback: Draft") &&
			frame.includes("Session prompt"),
	);
	ui.resize(19, 8);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Draft: Draft") && frame.includes("Session prompt"),
	);
	run("escape");
	await ui.mockInput.typeText("x");
	await ui.waitForFrame((frame) =>
		frame.split("\n").some((line) => line.trim() === "x"),
	);
	ui.mockInput.pressBackspace();
	await ui.waitForFrame((frame) => frame.includes("Session prompt"));
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Draft: Draft"));
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Finish") &&
			frame.includes("Session prompt") &&
			!frame.includes("Draft"),
	);
	expect(submissions).toEqual([]);
	ui.resize(92, 12);
	await ui.flush();
	run("shift+tab");
	ui.mockInput.pressArrow("left");
	await ui.waitForFrame(
		(frame) => frame.includes("▸ src") && !frame.includes("file.txt"),
	);
	ui.mockInput.pressArrow("right");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressArrow("down");
	await ui.waitForFrame(
		(frame) =>
			frame.split("\n").some((line) => line.includes("> type.txt")) &&
			frame.includes("Session prompt"),
	);
	ui.mockInput.pressEnter();
	ui.resize(92, 22);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("deleted file mode 100644") &&
			frame.includes("1 - FIRST BLOCK 1") &&
			!frame.includes("SECOND BLOCK"),
	);
	for (let i = 0; i < 3; i++) {
		ui.mockInput.pressKey("\x1b[6~");
		await ui.flush();
	}
	await ui.waitForFrame(
		(frame) =>
			frame.includes("new file mode 120000") &&
			frame
				.split("\n")
				.some(
					(row) =>
						row.includes("SECOND BLOCK") && row.includes("Check symlink"),
				),
	);
	dismiss();
	await ui.flush();
	const fileRow = (await ui.waitForFrame((frame) => frame.includes("file.txt")))
		.split("\n")
		.findIndex((line) => line.includes("file.txt"));
	await ui.mockMouse.click(8, fileRow, MouseButtons.RIGHT);
	expect(renderDialog()).toBeUndefined();
	await ui.mockMouse.click(8, fileRow);
	await ui.waitForFrame(
		(frame) => frame.includes("1 + hi") && !frame.includes("FIRST BLOCK"),
	);
	run("tab");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length > 0);
	expect(lineComments).toEqual([
		{ path: "src/file.txt", oldLine: 2, newLine: 2 },
	]);
	setDialog(() => () => <text>Later dialog</text>);
	const readsBeforeComment = reads;
	commentReply.resolve({});
	await ui.waitFor(() => reads > readsBeforeComment);
	await ui.flush();
	expect(ui.captureCharFrame()).toContain("Later dialog");
	expect(ui.captureCharFrame()).not.toContain("Frozen diff");
	dismiss();
	await ui.flush();
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Draft"));
	await ui.mockInput.typeText(" feedback");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	pendingReview = null;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => !frame.includes("Implementation summary"));
	pendingReview = review;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => frame.includes("Implementation summary"));
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	ui.mockInput.pressEnter();
	expect(submissions).toEqual([]);
	run("return");
	confirmation.resolve(false);
	await ui.waitForFrame(
		(frame) => frame.includes("Draft feedback") && frame.includes("Finish"),
	);
	expect(submissions).toEqual([]);
	confirmation = Promise.withResolvers<boolean>();
	run("return");
	confirmation.resolve(true);
	await ui.waitFor(() => submissions.length > 0);
	expect(submissions).toEqual(["Draft feedback"]);
	const promptRow = ui
		.captureCharFrame()
		.split("\n")
		.findIndex((line) => line.includes("Session prompt"));
	expect(promptRow).toBeGreaterThanOrEqual(0);
	await ui.mockMouse.click(5, promptRow);
	const readsBeforeFinish = reads;
	finishReply.resolve({ error: "Fixture rejection" });
	await ui.waitFor(() => reads > readsBeforeFinish);
	await ui.flush();
	await ui.mockInput.typeText("Prompt still editable");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Prompt still editable") &&
			frame.includes("Draft feedback"),
	);
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	await ui.mockInput.typeText(" revised");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback revised"));
	ui.mockInput.pressEnter();
	confirmation = Promise.withResolvers<boolean>();
	run("return");
	confirmation.resolve(true);
	await ui.waitForFrame((frame) => !frame.includes("Implementation summary"));
	expect(submissions).toEqual(["Draft feedback", "Draft feedback revised"]);
	pendingReview = review;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => frame.includes("Implementation summary"));
	expect(ui.captureCharFrame()).not.toContain("Draft feedback");
	run("developer-review.open");
	run("tab");
	confirmation = Promise.withResolvers<boolean>();
	run("return");
	pendingReview = { ...review, id: "next", summary: "Next invocation" };
	await run("developer-review.refresh");
	confirmation.resolve(true);
	await ui.waitForFrame((frame) => frame.includes("Next invocation"));
	expect(submissions).toEqual(["Draft feedback", "Draft feedback revised"]);
	expect(ui.captureCharFrame()).not.toContain("Draft feedback");
});
