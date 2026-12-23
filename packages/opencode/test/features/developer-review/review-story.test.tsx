import { expect, test } from "bun:test";
import type {
	Context,
	KeymapLayer,
	SlotMap,
} from "@opencode/plugin/tui/context";
import { type InputRenderable, TextAttributes } from "@opentui/core";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { createSignal, type JSX, onCleanup, Show } from "solid-js";
import type {
	Anchor,
	Note,
	RangeNote,
	Review,
} from "../../../src/features/developer-review/protocol.ts";
import plugin from "../../../src/features/developer-review/tui.tsx";
import { modalKeymap } from "./host-keymap";

test("developer review story: inline review, frozen diff, and feedback recovery", async () => {
	const filePath =
		"src/review-workflow-terminal-integration-and-presentation-fixtures/file.txt";
	const review: Review = {
		id: "review",
		scope: "Frozen checkout",
		baseline: "base",
		summary: "Change the greeting",
		files: [
			{
				path: filePath,
				patch: `diff --git a/${filePath} b/${filePath}\nold mode 100644\nnew mode 100755\n--- a/${filePath}\n+++ b/${filePath}\n@@ -1,2 +1,2 @@\n-hello\n+hi\n context\n@@ -20,0 +21 @@\n+another greeting\n`,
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
			{ anchor: { path: filePath, newLine: 1 }, text: "Check greeting" },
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
	const modal = modalKeymap(() => !!renderDialog(), dismiss);
	const layers = new Set<() => KeymapLayer>();
	const lineComments: (Note & { anchor: Anchor })[] = [];
	const rangeComments: RangeNote[] = [];
	const rangeRejection = Promise.withResolvers<{ error: string }>();
	const lateRangeReply = Promise.withResolvers<{ error: string }>();
	const queuedRangeReply = Promise.withResolvers<{ error: string }>();
	const longNameReply = Promise.withResolvers<{ error: string }>();
	const submissions: string[] = [];
	let pendingReview: Review | null = review;
	let readFails = true;
	const [finishDialog, setFinishDialog] =
		createSignal<(confirmed?: boolean) => void>();
	const commentReply = Promise.withResolvers<object>();
	const rejection = Promise.withResolvers<{ error: string }>();
	const retryReply = Promise.withResolvers<object>();
	const staleReply = Promise.withResolvers<object>();
	const replacedReply = Promise.withResolvers<{ error: string }>();
	const finishReply = Promise.withResolvers<{ error: string }>();
	let reads = 0;
	let confirmations = 0;
	let promptSubmissions = 0;
	const context = {
		location: { directory: "/fixture" },
		data: { session: { get: () => undefined }, listen: () => () => {} },
		theme: {
			surface: () => ({ background: { base: "#202030" } }),
			background: {
				raised: { base: "black", high: "#202020", max: "#404040" },
			},
			diff: {
				text: { added: "green", removed: "red" },
				background: { added: "#203020", removed: "#302020" },
				highlight: { added: "#304030", removed: "#403030" },
			},
			text: {
				base: "white",
				muted: "gray",
				action: { primary: { focused: "magenta", hovered: "white" } },
				formfield: { focused: "cyan" },
				feedback: {
					warning: { base: "yellow" },
					info: { base: "cyan" },
					success: { base: "green" },
				},
			},
		},
		client: {
			rpc: () => ({
				pending: async () => {
					reads++;
					if (readFails) throw new Error("Fixture read failure");
					return pendingReview;
				},
				finish: async () => {
					submissions.push("");
					return {};
				},
				comment: async ({
					comment,
				}: {
					comment: Note & { anchor: Anchor };
				}) => {
					lineComments.push(comment);
					const reply = await (lineComments.length === 1
						? commentReply.promise
						: lineComments.length === 2
							? rejection.promise
							: lineComments.length === 3
								? retryReply.promise
								: lineComments.length === 4
									? staleReply.promise
									: lineComments.length === 5
										? longNameReply.promise
										: replacedReply.promise);
					if (pendingReview && !("error" in reply))
						pendingReview = {
							...pendingReview,
							comments: [...pendingReview.comments, comment],
						};
					return reply;
				},
				commentRange: async ({ comment }: { comment: RangeNote }) => {
					rangeComments.push(comment);
					if (rangeComments.length === 1) return rangeRejection.promise;
					if (rangeComments.length === 3) return lateRangeReply.promise;
					if (rangeComments.length === 4) return queuedRangeReply.promise;
					if (pendingReview)
						pendingReview = {
							...pendingReview,
							comments: [...pendingReview.comments, comment],
						};
					return {};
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
				modal.layer(layer);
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
				confirm: () => {
					confirmations++;
					return new Promise<boolean | undefined>((resolve) => {
						setFinishDialog(() => (confirmed?: boolean) => {
							setFinishDialog(undefined);
							resolve(confirmed);
						});
					});
				},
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
	let prompt!: InputRenderable;
	await using ui = await testRender(
		() => (
			<box flexDirection="column">
				{renderSlot({ sessionID: "owner" } as SlotMap["session.composer.top"])}
				<input
					ref={(node) => {
						prompt = node;
					}}
					focused
					placeholder="Session prompt"
					onSubmit={() => promptSubmissions++}
				/>
				<Show when={renderDialog()}>
					{(render) => (
						<box
							position="absolute"
							top={0}
							left={0}
							right={0}
							alignItems="center"
							backgroundColor="black"
						>
							<box
								width={60}
								maxWidth="100%"
								paddingTop={1}
								backgroundColor="#202030"
							>
								{render()()}
							</box>
						</box>
					)}
				</Show>
				{/* OpenCode v2.4.3: backdrop closes on up, panel stops bubbling,
				    DialogButtons choose on up, and the plugin API settles on close. */}
				<Show when={finishDialog()}>
					{(choose) => (
						// biome-ignore lint/a11y/noStaticElementInteractions: Headless native backdrop fixture.
						<box
							position="absolute"
							top={0}
							bottom={0}
							left={0}
							right={0}
							zIndex={1}
							alignItems="center"
							onMouseUp={() => choose()()}
						>
							{/* biome-ignore lint/a11y/noStaticElementInteractions: Headless native panel fixture. */}
							<box
								marginTop={2}
								backgroundColor="black"
								onMouseUp={(event) => event.stopPropagation()}
							>
								<text>Confirm review</text>
								{/* biome-ignore lint/a11y/noStaticElementInteractions: Headless native button fixture. */}
								<text onMouseUp={() => choose()(false)}>Keep reviewing</text>
								{/* biome-ignore lint/a11y/noStaticElementInteractions: Headless native button fixture. */}
								<text onMouseUp={() => choose()(true)}>Submit review</text>
							</box>
						</box>
					)}
				</Show>
			</box>
		),
		{ width: 100, height: 36, autoFocus: false, kittyKeyboard: true },
	);
	modal.attach(ui.renderer);
	const locate = (label: string) => {
		const lines = ui.captureCharFrame().split("\n");
		const row = lines.findIndex((line) => line.includes(label));
		expect(row).toBeGreaterThanOrEqual(0);
		return [lines[row].indexOf(label), row] as const;
	};
	const cellStyle = (column: number, row: number) => {
		let right = 0;
		return ui.captureSpans().lines[row].spans.find((span) => {
			right += span.width;
			return column < right;
		});
	};
	const styleAt = (label: string) => cellStyle(...locate(label));
	const expectBold = (label: string) =>
		expect((styleAt(label)?.attributes ?? 0) & TextAttributes.BOLD).toBe(
			TextAttributes.BOLD,
		);
	const foreground = (label: string) => styleAt(label)?.fg.toString();
	const muted = "rgba(0.50, 0.50, 0.50, 1.00)";
	const base = "rgba(1.00, 1.00, 1.00, 1.00)";
	await ui.waitForFrame((frame) =>
		frame.includes(
			"Review unavailable · Use Refresh developer review to retry.",
		),
	);
	expect(ui.renderer.currentFocusedRenderable).toBe(prompt);
	readFails = false;
	await run("developer-review.refresh");
	const regular = await ui.waitForFrame(
		(frame) =>
			frame.includes("Session prompt") &&
			frame.includes("Optional feedback") &&
			frame.includes("◆") &&
			!frame.includes("█"),
	);

	expect(regular).toContain(review.summary);
	expect(regular).not.toContain("Review unavailable");
	readFails = true;
	await run("developer-review.refresh");
	await ui.waitForFrame(
		(frame) => frame.includes("Review stale") && frame.includes(review.summary),
	);
	expect(ui.renderer.currentFocusedRenderable).toBe(prompt);
	readFails = false;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => !frame.includes("Review stale"));
	expect(foreground("3 files")).toBe(muted);
	const summaryRow = regular
		.split("\n")
		.findIndex((line) => line.includes("Summary"));
	expect(regular.split("\n")[summaryRow + 1].trim()).toBe(review.summary);
	expect(regular.split("\n")[summaryRow + 2].trim()).toBe("");
	expect(
		regular
			.split("\n")
			.slice(summaryRow + 3, summaryRow + 7)
			.map((line) => line.trim()),
	).toEqual(["┃", "┃ Optional feedback", "┃", ""]);
	expect(regular.split("\n")[summaryRow + 7].trim()).toStartWith("Changes");
	expect(regular).not.toContain("Tab / Shift+Tab");
	expect(regular).not.toContain("Activate action");
	expect(regular).not.toContain("Agent notes");
	expect(regular).not.toContain("Modified vs.");
	expect(regular).not.toContain("Finish (navigation)");
	expect(regular).toContain("◆");
	expect(regular).toMatch(/type\.txt ◆\s+1\s+\+1 −16 T/);
	expect(regular).toMatch(/mode\.txt\s+\+0\s+−0 *$/m);
	expect(regular.indexOf("Summary")).toBeLessThan(regular.indexOf("Changes"));
	expect(regular.indexOf("Optional feedback")).toBeLessThan(
		regular.indexOf("Changes"),
	);
	const finishRow = regular
		.split("\n")
		.findIndex((line) => line.includes("Finish"));
	expect(styleAt("Finish")?.bg.toString()).toBe(
		styleAt("Summary")?.bg.toString(),
	);
	expect(regular.split("\n")[finishRow]).toMatch(/^ Finish +Minimize $/);
	expectBold("Finish");
	expectBold("Minimize");
	expect(cellStyle(50, finishRow - 1)?.bg.toString()).toBe(
		styleAt("Finish")?.bg.toString(),
	);
	const actionGap = [50, finishRow] as const;
	await ui.mockMouse.moveTo(...actionGap);
	await ui.flush();
	expect(foreground("Finish")).toBe(muted);
	expect(foreground("Minimize")).toBe(muted);
	await ui.mockMouse.click(...actionGap);
	await ui.flush();
	expect(ui.captureCharFrame()).toBe(regular);
	expect(regular.split("\n")[finishRow + 1].trim()).toBe("");
	expect(regular.split("\n")[finishRow + 2]).toStartWith("Session prompt");
	expect(regular.split("\n")[finishRow - 2]).toContain("mode.txt");
	expect(regular.split("\n")[finishRow - 1].trim()).toBe("");
	expect(regular.indexOf("Finish")).toBeLessThan(
		regular.indexOf("Session prompt"),
	);
	expect(regular).not.toContain("FIRST BLOCK");
	expect(regular).not.toContain("┌");
	expect(foreground("Finish")).toBe(muted);
	await ui.mockMouse.moveTo(...locate("Finish"));
	await ui.flush();
	expect(foreground("Finish")).toBe(base);
	await ui.mockMouse.moveTo(...locate("type.txt"));
	await ui.flush();
	expect(foreground("Finish")).toBe(muted);
	expect(foreground("type.txt")).toBe(base);
	const marker = foreground("◆");
	await ui.mockMouse.moveTo(...locate("+1 −16 T"));
	await ui.flush();
	expect(foreground("type.txt")).toBe(base);
	await ui.mockMouse.moveTo(...locate("Session prompt"));
	await ui.flush();
	expect(foreground("type.txt")).toBe(muted);
	expect(foreground("◆")).toBe(marker);
	expect(ui.captureCharFrame()).toBe(regular);
	expect(ui.renderer.currentFocusedRenderable === prompt).toBe(true);
	expect(confirmations).toBe(0);
	run("developer-review.open");
	ui.mockInput.pressArrow("left");
	const folded = await ui.waitForFrame((frame) => frame.includes("▸ src"));
	expect(folded.split("\n")[finishRow - 4]).toContain("Finish");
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
	for (let i = 0; i < 3; i++) run("tab");
	expect(ui.renderer.currentFocusedRenderable === prompt).toBe(true);
	await ui.waitForFrame((frame) => !frame.includes("> ▾ src"));
	expect(treeBackgrounds()).not.toContain(selectedBackground);
	ui.mockInput.pressKey("f");
	await ui.waitForFrame((frame) =>
		frame.split("\n").some((line) => line.trim() === "f"),
	);
	ui.mockInput.pressEnter();
	expect(promptSubmissions).toBe(1);
	ui.mockInput.pressBackspace();
	const editorRow = regular
		.split("\n")
		.findIndex((line) => line.includes("Optional feedback"));
	const editorColumn = locate("Optional feedback")[0];
	const restingAccent = foreground("┃");
	const editorBackground = styleAt("feedback")?.bg.toString();
	await ui.mockMouse.pressDown(editorColumn, editorRow, MouseButtons.LEFT);
	await ui.flush();
	expect(ui.renderer.getCursorState()).toMatchObject({
		x: editorColumn + 1,
		y: editorRow + 1,
		visible: true,
	});
	expect(restingAccent).toBe("rgba(0.00, 1.00, 1.00, 1.00)");
	expect(foreground("┃")).toBe(restingAccent);
	expect(styleAt("feedback")?.bg.toString()).toBe(editorBackground);
	await ui.mockInput.typeText("Dra");
	ui.mockInput.pressKey("f");
	await ui.mockInput.typeText("t");
	ui.mockInput.pressEnter();
	await ui.mockInput.typeText("second line");
	await ui.waitForFrame((frame) =>
		/┃ Draft *\n[^\n]*┃ second line *\n[^\n]*┃ *\n/.test(frame),
	);
	for (let i = 0; i < "second line".length + 1; i++)
		ui.mockInput.pressBackspace();
	await ui.waitForFrame((frame) =>
		/┃ Draft *\n[^\n]*┃ *\n[^\n]*\n[^\n]*Changes/.test(frame),
	);
	await ui.mockMouse.release(editorColumn, editorRow, MouseButtons.LEFT);
	expect(confirmations).toBe(0);
	ui.resize(19, 8);
	await ui.waitForFrame(
		(frame) => frame.includes("Draft") && frame.includes("Session prompt"),
	);
	// The narrow viewport keeps both the active draft and composer visible;
	// Escape leaves review navigation and hands typing back to the prompt.
	run("escape");
	expect(ui.renderer.currentFocusedRenderable).toBe(prompt);
	await ui.mockInput.typeText("x");
	await ui.waitForFrame((frame) =>
		frame.split("\n").some((line) => line.trim() === "x"),
	);
	ui.mockInput.pressBackspace();
	await ui.waitForFrame((frame) => frame.includes("Session prompt"));
	ui.resize(16, 8);
	run("developer-review.open");
	await ui.waitForFrame((frame) => frame.includes("> ▾ src"));
	run("tab");
	await ui.waitForFrame(
		(frame) => frame.includes("Finish") && frame.includes("Session prompt"),
	);
	expect(foreground("Finish")).toBe("rgba(1.00, 0.00, 1.00, 1.00)");
	run("tab");
	const constrained = await ui.waitForFrame(
		(frame) => frame.includes("Minimize") && frame.includes("Session prompt"),
	);
	expect(constrained).not.toContain("Finish");
	ui.resize(17, 8);
	await ui.waitForFrame(
		(frame) =>
			frame.startsWith(" Finish Minimize") && frame.includes("Session prompt"),
	);
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Finish"));
	run("tab");
	run("tab");
	expect(ui.renderer.currentFocusedRenderable === prompt).toBe(true);
	ui.resize(92, 36);
	await ui.waitForFrame((frame) => frame.includes("Draft"));
	await ui.mockInput.typeText("x");
	await ui.waitForFrame((frame) =>
		frame.split("\n").some((line) => line.trim() === "x"),
	);
	ui.mockInput.pressBackspace();
	ui.resize(16, 8);
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame(
		(frame) => frame.includes("Draft") && frame.includes("Session prompt"),
	);
	ui.resize(92, 12);
	await ui.flush();
	run("tab");
	ui.mockInput.pressArrow("left");
	await ui.waitForFrame(
		(frame) => frame.includes("▸ src") && !frame.includes("file.txt"),
	);
	ui.mockInput.pressArrow("right");
	ui.mockInput.pressArrow("down");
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
			/^ +src\/type\.txt .*H1 -1 *$/m.test(frame) &&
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
			/^ +src\/type\.txt .*H1 -1 *$/m.test(frame) &&
			!frame.includes("1 - FIRST BLOCK 1") &&
			frame.includes("SECOND BLOCK") &&
			frame.includes("Check symlink"),
	);
	dismiss();
	await ui.flush();
	await ui.waitForFrame((frame) => frame.includes("file.txt"));
	const fileCell = locate("file.txt");
	await ui.mockMouse.click(...fileCell, MouseButtons.RIGHT);
	expect(renderDialog()).toBeUndefined();
	await ui.mockMouse.click(...fileCell);
	await ui.waitForFrame(
		(frame) => frame.includes("1 + hi") && !frame.includes("FIRST BLOCK"),
	);
	for (const [columns, width, left] of [
		[180, 162, 9],
		[60, 54, 3],
	]) {
		ui.resize(columns, 22);
		await ui.flush();
		const panel = ui.renderer.currentFocusedRenderable;
		expect(panel?.width).toBe(width);
		expect(panel?.x).toBe(left);
		if (columns === 180) {
			expect(cellStyle(left, 0)?.bg.toString()).toBe(
				cellStyle(90, 0)?.bg.toString(),
			);
			expect(cellStyle(left - 1, 0)?.bg.toString()).not.toBe(
				cellStyle(left, 0)?.bg.toString(),
			);
			const old = locate("1 - hello");
			const next = locate("1 + hi");
			expect(next[1]).toBe(old[1]);
			expect(old[0]).toBeLessThan(90);
			expect(next[0]).toBeGreaterThanOrEqual(90);
			await ui.mockMouse.click(...next);
			await ui.waitForFrame((frame) => /H1 \+1 *$/m.test(frame));
			await ui.mockMouse.click(...old);
			await ui.waitForFrame((frame) => /H1 -1 *$/m.test(frame));
		} else {
			expect(locate("1 - hello")[1]).toBeLessThan(locate("1 + hi")[1]);
		}
	}
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	const originalDiff = renderDialog();
	ui.resize(60, 22);
	await ui.mockInput.typeText("Keep the context");
	await ui.waitForFrame(
		(frame) =>
			/^ +file\.txt +Comment · L2 *$/m.test(frame) &&
			frame.includes("Keep the context"),
	);
	ui.resize(100, 22);
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length > 0);
	expect(lineComments.map(({ anchor }) => anchor)).toEqual([
		{ path: filePath, oldLine: 2, newLine: 2 },
	]);
	await ui.waitForFrame(
		(frame) => frame.includes("Saving…") && frame.includes(`${filePath} +2 -1`),
	);
	expect(renderDialog()).toBe(originalDiff);
	commentReply.resolve({});
	await ui.waitForFrame((frame) =>
		frame.includes("Developer: Keep the context"),
	);
	expect(renderDialog()).toBe(originalDiff);

	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	await ui.mockInput.typeText("Submitted before leaving");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length === 2);
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) =>
		frame.includes("Write pending · Esc closes diff"),
	);
	expect(renderDialog()).toBe(originalDiff);
	ui.resize(92, 16);
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressArrow("up");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("1 - hello") &&
			!frame.includes("Developer: Keep the context"),
	);
	const diffFocus = ui.renderer.currentFocusedRenderable;
	rejection.resolve({ error: "Write rejected" });
	await ui.waitForFrame((frame) =>
		frame.includes("c recovers draft · Write rejected"),
	);
	expect(renderDialog()).toBe(originalDiff);
	expect(ui.renderer.currentFocusedRenderable).toBe(diffFocus);
	ui.resize(180, 16);
	await ui.waitForFrame((frame) =>
		frame
			.split("\n")
			.some((line) => line.includes("hello") && line.includes("1 + hi")),
	);
	await ui.mockMouse.drag(...locate("hello"), ...locate("1 + hi"), 0, {
		delayMs: 0,
	});
	await ui.waitForFrame((frame) => frame.includes("↑/↓ then c recovers draft"));
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) => frame.includes("→") && frame.includes("Enter saves"),
	);
	ui.resize(92, 16);
	await ui.mockInput.typeText("Range submitted before leaving");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => rangeComments.length === 1);
	expect(rangeComments[0]).toEqual({
		range: {
			start: { path: filePath, oldLine: 1 },
			end: { path: filePath, newLine: 1 },
		},
		text: "Range submitted before leaving",
	});
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) =>
		frame.includes("Write pending · Esc closes diff"),
	);
	rangeRejection.resolve({ error: "Range rejected" });
	await ui.waitForFrame((frame) =>
		frame.includes("2 failed drafts · c recovers draft"),
	);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Submitted before leaving") &&
			frame.includes("Enter saves"),
	);
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length === 3);
	expect(lineComments[2]).toEqual(lineComments[1]);
	retryReply.resolve({});
	await ui.waitForFrame((frame) =>
		frame.includes("Developer: Submitted before leaving"),
	);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("c recovers draft · Range rejected") &&
			/^ +.*file\.txt .*H1 L2 *$/m.test(frame),
	);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Range submitted before leaving") &&
			/^ +.*file\.txt .*?-1→\+1 *$/m.test(frame) &&
			frame.includes("Enter saves"),
	);
	ui.mockInput.pressEnter();
	await ui.waitFor(() => rangeComments.length === 2);
	expect(rangeComments[1]).toEqual(rangeComments[0]);
	await ui.waitForFrame((frame) => frame.includes("c comment"));
	expect(renderDialog()).toBe(originalDiff);
	ui.resize(92, 22);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	await ui.mockInput.typeText("Stale submitted feedback");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length === 4);
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) =>
		frame.includes("Write pending · Esc closes diff"),
	);
	ui.mockInput.pressEscape();
	await ui.waitFor(() => renderDialog() === undefined);
	ui.resize(36, 36);
	const savedTree = await ui.waitForFrame((frame) =>
		/file\.txt ◆\s+1 󰻞3\s+\+2\s+−1 *$/m.test(frame),
	);
	expect(savedTree).toMatch(/type\.txt ◆\s+1\s+\+1 −16 T/);
	expect(savedTree).not.toContain("Agent notes");
	expect(savedTree).toContain("Review busy…");
	ui.resize(92, 36);
	const later = () => <text>Later dialog</text>;
	setDialog(() => later);
	await ui.waitForFrame((frame) => frame.includes("Later dialog"));
	const laterFocus = ui.renderer.currentFocusedRenderable;
	readFails = true;
	await run("developer-review.refresh");
	staleReply.resolve({ error: "Late line rejected" });
	await staleReply.promise;
	await ui.flush();
	expect(renderDialog()).toBe(later);
	expect(ui.renderer.currentFocusedRenderable).toBe(laterFocus);
	expect(ui.captureCharFrame()).toContain("Later dialog");
	expect(ui.captureCharFrame()).not.toContain("Stale submitted feedback");
	dismiss();
	ui.resize(30, 12);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Stale · Refresh") &&
			frame.includes("file.txt · c recovers") &&
			frame.includes("Session prompt"),
	);
	expect(lineComments).toHaveLength(4);
	run("developer-review.open");
	await ui.waitForFrame((frame) => frame.includes("> file.txt"));
	ui.mockInput.pressEnter();
	ui.resize(104, 36);
	await ui.waitForFrame((frame) => frame.includes("c recovers draft"));
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Stale submitted feedback") &&
			frame.includes("Comment · +1"),
	);
	expect(lineComments).toHaveLength(4);
	expect(lineComments[3]?.anchor).toEqual({ path: filePath, newLine: 1 });
	ui.resize(92, 36);
	readFails = false;
	await run("developer-review.refresh");
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) => frame.includes("c comment"));
	await ui.mockMouse.drag(...locate("hello"), ...locate("1 + hi"), 0, {
		delayMs: 0,
	});
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	await ui.mockInput.typeText("Late range feedback");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => rangeComments.length === 3);
	expect(rangeComments[2]?.range).toEqual(rangeComments[0]?.range);
	dismiss();
	lateRangeReply.resolve({ error: "Late range rejected" });
	await ui.waitForFrame((frame) =>
		frame.includes("Failed feedback · reopen file.txt; c recovers"),
	);
	readFails = true;
	await run("developer-review.refresh");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Review stale") &&
			frame.includes("Failed feedback · reopen file.txt"),
	);
	await ui.mockMouse.click(...locate("file.txt ◆"));
	await ui.waitForFrame((frame) => frame.includes("Late range rejected"));
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) => frame.includes("Late range feedback") && frame.includes("-1→+1"),
	);
	expect(rangeComments).toHaveLength(3);
	readFails = false;
	await run("developer-review.refresh");
	dismiss();
	prompt.focus();
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Draft"));
	ui.mockInput.pressKey("\x1b[F");
	await ui.mockInput.typeText(" feedback");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	run("tab");
	ui.mockInput.pressArrow("down");
	const selected = (
		await ui.waitForFrame((frame) => /> (?:file|mode|type)\.txt/.test(frame))
	).match(/> (?:file|mode|type)\.txt/)?.[0];
	run("tab");
	run("tab");
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) => frame.includes("Review") && !frame.includes("Summary"),
	);
	expect(ui.renderer.currentFocusedRenderable === prompt).toBe(true);
	await ui.mockInput.typeText("kept");
	await ui.waitForFrame((frame) => frame.includes("kept"));
	await ui.mockMouse.pressDown(...locate("Review"), MouseButtons.LEFT);
	await ui.waitForFrame(
		(frame) => frame.includes("Draft feedback") && frame.includes("kept"),
	);
	expect(ui.renderer.currentFocusedRenderable === prompt).toBe(true);
	await ui.mockMouse.release(1, 0, MouseButtons.LEFT);
	run("developer-review.open");
	await ui.waitForFrame((frame) =>
		frame.includes(selected ?? "missing selection"),
	);
	prompt.focus();
	const minimize = locate("Minimize");

	await ui.mockMouse.moveTo(...minimize);
	await ui.flush();
	expect(foreground("Minimize")).toBe(base);
	await ui.mockMouse.pressDown(...minimize, MouseButtons.LEFT);

	await ui.waitForFrame((frame) => frame.includes("Review"));
	expectBold("Review");
	expect(locate("Review")[0] + "Review".length).toBe(91);
	expect(foreground("Review")).toBe(muted);
	await ui.mockMouse.release(...minimize, MouseButtons.LEFT);
	await ui.mockMouse.moveTo(...locate("Review"));
	await ui.flush();
	expect(foreground("Review")).toBe(base);

	run("developer-review.open");
	ui.mockInput.pressEnter();
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	expect(foreground("Minimize")).toBe(muted);
	expect(ui.renderer.currentFocusedRenderable === prompt).toBe(true);
	expect(submissions).toEqual([]);
	for (let i = 0; i < 4; i++) ui.mockInput.pressBackspace();
	pendingReview = null;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => !frame.includes("Summary"));
	pendingReview = review;
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => frame.includes("Summary"));
	ui.resize(92, 36);
	await ui.waitForFrame((frame) => frame.includes("file.txt ◆"));
	await ui.mockMouse.click(...locate("file.txt ◆"));
	await ui.waitForFrame((frame) => frame.includes("1 + hi"));
	await ui.mockMouse.drag(...locate("hello"), ...locate("1 + hi"), 0, {
		delayMs: 0,
	});
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	await ui.mockInput.typeText("Queued alongside Finish failure");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => rangeComments.length === 4);
	dismiss();
	queuedRangeReply.resolve({ error: "Queued range rejected" });
	await ui.waitForFrame((frame) =>
		frame.includes("Failed feedback · reopen file.txt; c recovers"),
	);
	prompt.focus();
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame(
		(frame) => frame.includes("Draft feedback") && frame.includes("Finish"),
	);
	const finish = locate("Finish");
	await ui.mockMouse.click(...finish, MouseButtons.RIGHT);
	expect(confirmations).toBe(0);
	const [x, y] = finish;
	await ui.mockMouse.drag(x, y, x + 20, y);
	await ui.flush();
	expect(finishDialog()).toBeUndefined();
	await ui.mockMouse.drag(x, y, x + 2, y);
	await ui.flush();
	expect(finishDialog()).toBeUndefined();
	await ui.mockMouse.drag(2, locate("Draft feedback")[1], x, y);
	await ui.flush();
	expect(finishDialog()).toBeUndefined();
	// A fresh press without a preceding release makes OpenTUI end the old
	// capture and synthesize an up at the last drag cell, still inside Finish.
	await ui.mockMouse.pressDown(x, y, MouseButtons.LEFT);
	await ui.mockMouse.emitMouseEvent("drag", x + 1, y, MouseButtons.LEFT);
	await ui.mockMouse.pressDown(x + 20, y, MouseButtons.LEFT);
	await ui.flush();
	expect(finishDialog()).toBeUndefined();
	await ui.mockMouse.release(x + 20, y, MouseButtons.LEFT);
	await ui.mockMouse.pressDown(...finish, MouseButtons.LEFT);
	await ui.flush();
	const openedOnPress = Boolean(finishDialog());
	await ui.mockMouse.emitMouseEvent("drag", x + 1, y, MouseButtons.LEFT);
	// One terminal input batch: a new click on Finish ends capture on down,
	// then the genuine up must still open confirmation before any microtask.
	const cell = `${x + 1};${y + 1}`;
	ui.renderer.stdin.emit(
		"data",
		Buffer.from(`\x1b[<0;${cell}M\x1b[<0;${cell}m`),
	);
	await ui.waitForFrame((frame) => frame.includes("Confirm review"));
	expect(openedOnPress).toBe(false);
	expect(confirmations).toBe(1);
	expect(submissions).toEqual([]);
	const readsBeforeRetry = reads;
	await ui.mockMouse.click(...locate("Keep reviewing"));
	await ui.waitFor(() => reads > readsBeforeRetry);
	await ui.waitForFrame(
		(frame) => frame.includes("Draft feedback") && frame.includes("Finish"),
	);
	expect(submissions).toEqual([]);
	ui.mockInput.pressKey("\x1b[H");
	await ui.mockInput.typeText("! ");
	await ui.waitForFrame((frame) => frame.includes("! Draft feedback"));
	run("tab");
	run("tab");
	ui.mockInput.pressEnter();
	await ui.waitForFrame((frame) => frame.includes("Submit review"));
	await ui.mockMouse.click(...locate("Submit review"));
	await ui.waitFor(() => submissions.length > 0);
	expect(submissions).toEqual(["! Draft feedback"]);
	await ui.waitForFrame((frame) => frame.includes("Session prompt"));
	prompt.focus();
	const readsBeforeFinish = reads;
	finishReply.resolve({ error: "Fixture rejection" });
	await ui.waitFor(() => reads > readsBeforeFinish);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Submission failed · retry from actions") &&
			frame.includes("Failed feedback · reopen file.txt; c recovers"),
	);
	expect(ui.renderer.currentFocusedRenderable).toBe(prompt);
	await ui.mockMouse.click(...locate("Finish"));
	await ui.waitForFrame((frame) => frame.includes("Keep reviewing"));
	await ui.mockMouse.click(...locate("Keep reviewing"));
	await ui.waitForFrame(
		(frame) =>
			!frame.includes("Confirm review") &&
			frame.includes("Submission failed · retry from actions") &&
			frame.includes("Failed feedback · reopen file.txt; c recovers"),
	);
	expect(submissions).toEqual(["! Draft feedback"]);
	await ui.mockMouse.click(...locate("file.txt ◆"));
	await ui.waitForFrame((frame) => frame.includes("Queued range rejected"));
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Queued alongside Finish failure") &&
			frame.includes("-1→+1"),
	);
	expect(rangeComments).toHaveLength(4);
	dismiss();
	prompt.focus();
	await ui.mockInput.typeText("Prompt still editable");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Prompt still editable") &&
			frame.includes("Draft feedback"),
	);
	run("developer-review.open");
	run("shift+tab");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback"));
	ui.mockInput.pressKey("\x1b[F");
	await ui.mockInput.typeText(" revised");
	await ui.waitForFrame((frame) => frame.includes("Draft feedback revised"));
	await ui.mockMouse.click(...locate("Finish"));
	await ui.waitForFrame((frame) => frame.includes("Submit review"));
	await ui.mockMouse.click(...locate("Submit review"));
	await ui.waitForFrame((frame) => !frame.includes("Summary"));
	expect(submissions).toEqual(["! Draft feedback", "! Draft feedback revised"]);
	pendingReview = review;
	await run("developer-review.refresh");
	const refreshed = await ui.waitForFrame((frame) => frame.includes("Summary"));
	expect(refreshed).not.toContain("Draft feedback");
	run("developer-review.open");
	run("tab");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => confirmations === 5);
	pendingReview = {
		...review,
		id: "next",
		annotations: [{ anchor: { path: "r00", newLine: 1 }, text: "Check file" }],
		summary:
			"SummaryLine01 SummaryLine02 SummaryLine03 SummaryLine04 SummaryLine05 SummaryLine06 SummaryLine07 SummaryLine08 SummaryLine09",
		files: Array.from({ length: 22 }, (_, i) => ({
			path: `r${String(i).padStart(2, "0")}`,
			patch: "",
		})),
	};
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => frame.includes("Submit review"));
	await ui.mockMouse.click(...locate("Submit review"));
	ui.resize(22, 52);
	const overflow = await ui.waitForFrame(
		(frame) =>
			frame.includes("SummaryLine08") &&
			frame.includes("r19") &&
			frame.includes("editable"),
	);
	expect(overflow).not.toContain("SummaryLine09");
	expect(overflow).not.toContain("r20");
	expect(overflow).toMatch(/r00\s+1\s+\+0 −0█? *$/m);
	// The tree has one panel inset on each side: stats first fit at 18 cells.
	for (const width of [19, 20]) {
		ui.resize(width, 52);
		await ui.flush();
		const row = ui
			.captureCharFrame()
			.split("\n")
			.find((line) => line.includes("r00"));
		expect(row).toMatch(/r00\s+1█? *$/);
	}
	ui.resize(22, 52);
	expect(submissions).toEqual(["! Draft feedback", "! Draft feedback revised"]);
	expect(overflow).not.toContain("Draft feedback");
	run("developer-review.open");
	for (let i = 0; i < 21; i++) ui.mockInput.pressArrow("down");
	await ui.waitForFrame((frame) => frame.includes("r21"));
	run("shift+tab");
	await ui.mockInput.typeText(
		"DraftWord01 DraftWord02 DraftWord03 DraftWord04",
	);
	const wrappedDraft = await ui.waitForFrame(
		(frame) => frame.includes("DraftWord02") && frame.includes("DraftWord04"),
	);
	expect(wrappedDraft).not.toContain("DraftWord01");
	expect(wrappedDraft).toMatch(
		/┃ DraftWord02 *\n[^\n]*┃ DraftWord03 *\n[^\n]*┃ DraftWord04 *\n[^\n]*┃ *\n/,
	);
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressArrow("up");
	await ui.waitForFrame((frame) => frame.includes("DraftWord01"));
	ui.resize(100, 52);
	await ui.waitForFrame((frame) =>
		/┃ DraftWord01 DraftWord02 DraftWord03 DraftWord04 *\n[^\n]*┃ *\n/.test(
			frame,
		),
	);
	ui.resize(22, 52);
	run("shift+tab");
	run("down");
	await ui.waitForFrame((frame) => frame.includes("SummaryLine09"));

	run("escape");
	const nested =
		"one/two/three/four/triage-very-long-frozen-type-change-fixture.txt";
	const typeFile = review.files.find((file) => file.path === "src/type.txt");
	if (!typeFile) throw new Error("Missing type-change fixture");
	pendingReview = {
		...review,
		id: "adaptive",
		files: [
			{ path: nested, patch: typeFile.patch.replaceAll(typeFile.path, nested) },
		],
		annotations: [{ anchor: { path: nested, newLine: 1 }, text: "Agent note" }],
		comments: [
			{ anchor: { path: nested, newLine: 1 }, text: "Saved feedback" },
		],
	};
	ui.resize(100, 36);
	await run("developer-review.refresh");
	const triageRow = (frame: string) =>
		frame.split("\n").find((row) => /tr(?:iage-|i?\.+)/.test(row));
	const wide = await ui.waitForFrame(
		(frame) => !!triageRow(frame)?.includes("1"),
	);
	expect(triageRow(wide)).toMatch(/fixture\.txt ◆\s+1 󰻞1\s+\+1 −16 T/);
	const basename = nested.split("/").at(-1) ?? "";
	const threshold = 4 + Bun.stringWidth(`${basename} ◆ 1 󰻞1 +1 −16 T`);
	ui.resize(threshold, 36);
	const exact = await ui.waitForFrame(
		(frame) => !!triageRow(frame)?.includes("+1 −16 T"),
	);
	expect(triageRow(exact)).toContain(basename);
	ui.resize(threshold - 1, 36);
	const below = await ui.waitForFrame(
		(frame) =>
			!!triageRow(frame)?.includes(basename) &&
			/1 󰻞1 T/.test(triageRow(frame) ?? ""),
	);
	expect(triageRow(below)).not.toContain("+1 −16 T");
	run("developer-review.open");
	for (let i = 0; i < 4; i++) ui.mockInput.pressArrow("down");
	ui.resize(28, 36);
	const ordinary = await ui.waitForFrame((frame) =>
		/> tri.*1 󰻞1 T/.test(triageRow(frame) ?? ""),
	);
	expect(triageRow(ordinary)).toMatch(/> tri.*\.txt.*1 󰻞1 T/);
	expect(triageRow(ordinary)).not.toContain("+1 −16");
	ui.resize(16, 12);
	const tiny = await ui.waitForFrame(
		(frame) =>
			/> tr.*T\s*$/.test(triageRow(frame) ?? "") && frame.includes("editable"),
	);
	expect(triageRow(tiny)).toMatch(/T\s*$/);
	expect(triageRow(tiny)).not.toMatch(/|󰻞/);
	readFails = true;
	await run("developer-review.refresh");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Stale · Refresh") &&
			frame.includes("editable") &&
			/> tr.*T\s*$/.test(triageRow(frame) ?? ""),
	);
	readFails = false;
	await run("developer-review.refresh");
	ui.mockInput.pressEnter();
	ui.resize(100, 36);
	await ui.waitForFrame(
		(frame) => frame.includes(nested) && frame.includes("FIRST BLOCK"),
	);
	dismiss();
	await ui.waitForFrame((frame) => !!triageRow(frame)?.includes("> triage-"));
	run("escape");
	expect(ui.renderer.currentFocusedRenderable).toBe(prompt);
	run("developer-review.open");
	ui.mockInput.pressEnter();
	await ui.waitForFrame(
		(frame) => frame.includes(nested) && frame.includes("FIRST BLOCK"),
	);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	await ui.mockInput.typeText("Recover the long filename draft");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length === 5);
	dismiss();
	prompt.focus();
	const focusBeforeRejection = ui.renderer.currentFocusedRenderable;
	readFails = true;
	await run("developer-review.refresh");
	longNameReply.resolve({ error: "Long filename rejected" });
	ui.resize(30, 12);
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Stale · Refresh") &&
			/triage-.*… · c recovers/.test(frame) &&
			frame.includes("editable"),
	);
	expect(ui.renderer.currentFocusedRenderable).toBe(focusBeforeRejection);
	run("developer-review.open");
	await ui.waitForFrame((frame) => /> tri/.test(frame));
	ui.mockInput.pressEnter();
	ui.resize(100, 36);
	await ui.waitForFrame(
		(frame) =>
			frame.includes(nested) && frame.includes("Long filename rejected"),
	);
	ui.mockInput.pressKey("c");
	await ui.waitForFrame(
		(frame) =>
			frame.includes("Recover the long filename draft") &&
			frame.includes("Comment · -1"),
	);
	expect(lineComments[4]?.anchor).toEqual({ path: nested, oldLine: 1 });
	expect(lineComments).toHaveLength(5);
	ui.mockInput.pressEscape();
	await ui.waitForFrame((frame) => frame.includes("c comment"));
	readFails = false;
	await run("developer-review.refresh");
	ui.mockInput.pressKey("c");
	await ui.waitForFrame((frame) => frame.includes("Enter saves"));
	await ui.mockInput.typeText("Do not leak after replacement");
	ui.mockInput.pressEnter();
	await ui.waitFor(() => lineComments.length === 6);
	dismiss();
	const previousReview = pendingReview;
	pendingReview = null;
	await run("developer-review.refresh");
	await ui.waitForFrame(
		(frame) => !frame.includes("Summary") && !frame.includes("Review busy"),
	);
	// Even if the same ID becomes visible again, confirmed absence ended its previous ownership.
	pendingReview = previousReview;
	await run("developer-review.refresh");
	replacedReply.resolve({ error: "Old review rejected" });
	await replacedReply.promise;
	await ui.waitForFrame((frame) => !!triageRow(frame));
	expect(ui.captureCharFrame()).not.toMatch(
		/Failed feedback|Old review rejected|Do not leak/,
	);
	pendingReview = { ...review, id: "empty", files: [], annotations: [] };
	await run("developer-review.refresh");
	await ui.waitForFrame((frame) => frame.includes("No checkout changes"));
	expect(ui.captureCharFrame()).not.toMatch(
		/Failed feedback|Old review rejected|Do not leak/,
	);
	pendingReview = null;
	await run("developer-review.refresh");
	await ui.waitForFrame(
		(frame) =>
			!frame.includes("Summary") &&
			!frame.includes("No checkout changes") &&
			frame.includes("editable"),
	);
});
