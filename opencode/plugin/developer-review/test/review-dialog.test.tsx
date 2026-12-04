import { expect, test } from "bun:test";
import type {
	Context,
	KeymapLayer,
	SlotMap,
} from "@opencode/plugin/tui/context";
import { testRender } from "@opentui/solid";
import { createSignal, type JSX, onCleanup } from "solid-js";
import type { Anchor, Review } from "../src/protocol";
import plugin from "../src/tui";

test("review dialog inspects frozen patches and keeps the confirmed draft through refresh", async () => {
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
				patch: `diff --git a/src/type.txt b/src/type.txt\ndeleted file mode 100644\n--- a/src/type.txt\n+++ /dev/null\n@@ -1,8 +0,0 @@\n${Array.from({ length: 8 }, (_, i) => `-FIRST BLOCK ${i + 1}\n`).join("")}diff --git a/src/type.txt b/src/type.txt\nnew file mode 120000\n--- /dev/null\n+++ b/src/type.txt\n@@ -0,0 +1 @@\n+SECOND BLOCK\n`,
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
				text: "Check the symlink",
			},
		],
		comments: [],
	};
	const [renderDialog, setDialog] = createSignal<() => JSX.Element>();
	let renderSlot!: (slot: SlotMap["session.composer.top"]) => JSX.Element;
	const layers = new Set<() => KeymapLayer>();
	const lineComments: Anchor[] = [];
	const submissions: string[] = [];
	let pendingReview: Review | null = review;
	let confirmation = Promise.withResolvers<boolean>();
	const context = {
		location: { directory: "/fixture" },
		data: { session: { get: () => undefined }, listen: () => () => {} },
		theme: {
			diff: { text: { added: "green", removed: "red" } },
			text: { base: "white", feedback: { warning: { base: "yellow" } } },
		},
		client: {
			rpc: () => ({
				pending: async () => pendingReview,
				finish: async () => {
					submissions.push("");
					return {};
				},
				comment: async ({ comment }: { comment: { anchor: Anchor } }) => {
					lineComments.push(comment.anchor);
					return {};
				},
				finishWithDraft: async ({ draft }: { draft: string }) => {
					submissions.push(draft);
					return { error: "Fixture rejection" };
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
				show: (render: () => JSX.Element) => setDialog(() => render),
				clear: () => setDialog(undefined),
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
				return command.run?.();
			}
		}
		throw new Error(`Not available: ${bind}`);
	};
	await using ui = await testRender(
		() => (
			<box flexDirection="column">
				{renderSlot({ sessionID: "owner" } as SlotMap["session.composer.top"])}
				{renderDialog()?.()}
			</box>
		),
		{ width: 100, height: 22 },
	);
	await ui.waitForFrame((frame) => frame.includes("[Open developer review]"));
	expect(ui.captureCharFrame()).not.toContain(review.summary);
	run("developer-review.open");
	await ui.waitForFrame(
		(frame) =>
			frame.includes(review.summary) &&
			frame.includes("old mode 100644") &&
			frame.includes("new mode 100755") &&
			frame.includes("1 + hi"),
	);
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) =>
			frame.includes("deleted file mode 100644") &&
			frame.includes("1 - FIRST BLOCK 1") &&
			!frame.includes("SECOND BLOCK"),
	);
	run("tab");
	run("tab");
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
						row.includes("SECOND BLOCK") && row.includes("Check the symlink"),
				),
	);
	run("shift+tab");
	run("shift+tab");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) =>
			frame.includes("old mode 100644") && frame.includes("new mode 100755"),
	);
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressEnter();
	run("tab");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length > 0);
	expect(lineComments).toEqual([
		{ path: "src/file.txt", oldLine: 2, newLine: 2 },
	]);
	await ui.waitForFrame((frame) => frame.includes("(target)"));
	run("tab");
	run("tab");
	await ui.mockInput.typeText("Draft");
	const diffRow = (
		await ui.waitForFrame((frame) => frame.includes("(feedback)"))
	)
		.split("\n")
		.findIndex((row) => row.includes("+ hi") && !row.includes("Old"));
	expect(diffRow).toBeGreaterThanOrEqual(0);
	await ui.mockMouse.click(9, diffRow);
	await ui.mockInput.typeText(" feedback");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	pendingReview = null;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => !frame.includes("[Open developer review]"));
	pendingReview = review;
	await run("developer-review.refresh");
	run("developer-review.open");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	run("shift+tab");
	run("shift+tab");
	ui.mockInput.pressEnter();
	expect(submissions).toEqual([]);
	run("return");
	confirmation.resolve(false);
	await ui.waitForFrame(
		(frame) => frame.includes("Draft feedback") && frame.includes("(finish)"),
	);
	expect(submissions).toEqual([]);
	confirmation = Promise.withResolvers<boolean>();
	run("return");
	confirmation.resolve(true);
	await ui.waitFor(() => submissions.length > 0);
	expect(submissions).toEqual(["Draft feedback"]);
	await ui.waitForFrame(
		(frame) => frame.includes("Draft feedback") && frame.includes("(finish)"),
	);
});
