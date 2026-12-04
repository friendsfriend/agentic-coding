import { expect, test } from "bun:test";
import {
	type ChangedLineAnchor,
	CommentInput,
	GitTree,
	NativeDiff,
	PanelShell,
} from "@opencode-local/tui-components";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";

const colors = {
	text: "white",
	accent: "yellow",
	added: "green",
	removed: "red",
};

test("panel and inputs report intent while the caller owns state and content", async () => {
	const tabChoices: string[] = [];
	const filterEdits: string[] = [];
	const submissions: string[] = [];
	const [draft, setDraft] = createSignal("draft");
	const [filterVisible, setFilterVisible] = createSignal(true);
	await using ui = await testRender(
		() => (
			<PanelShell
				header="Changes"
				tabs={[
					{ id: "files", label: "Files" },
					{ id: "notes", label: "Notes" },
				]}
				activeTab="files"
				onTabSelect={(id) => tabChoices.push(id)}
				filter={
					filterVisible()
						? {
								value: "query",
								onEdit: (value) => filterEdits.push(value),
								focused: true,
							}
						: undefined
				}
				colors={colors}
			>
				<text>Caller content</text>
				<CommentInput
					draft={draft()}
					onEdit={setDraft}
					onSubmit={(value) => submissions.push(value)}
					focused={!filterVisible()}
					colors={colors}
				/>
			</PanelShell>
		),
		{ width: 60, height: 12 },
	);
	await ui.renderOnce();
	const frame = ui.captureCharFrame();
	expect(frame).toContain("Changes");
	expect(frame).toContain("[Files] Notes");
	expect(frame).toContain("query");
	await ui.mockMouse.click(8, 1);
	await ui.mockMouse.click(2, 2);
	ui.mockInput.pressKey("END");
	await ui.mockInput.typeText("x");
	await ui.renderOnce();
	expect(tabChoices).toEqual(["notes"]);
	expect(filterEdits).toEqual(["queryx"]);
	expect(ui.captureCharFrame()).toContain("[Files] Notes");
	expect(ui.captureCharFrame()).not.toContain("queryx");
	setFilterVisible(false);
	setDraft("updated");
	await ui.renderOnce();
	ui.mockInput.pressKey("END");
	await ui.mockInput.typeText("!");
	ui.mockInput.pressEnter();
	await ui.renderOnce();
	expect(submissions).toEqual(["updated!"]);
	expect(ui.captureCharFrame()).toContain("updated!");
	expect(ui.captureCharFrame()).toContain("Caller content");
	expect(ui.captureCharFrame()).not.toContain("query");
});

test("native diff is view-only until enabled, then selects source and target lines", async () => {
	const anchors: ChangedLineAnchor[] = [];
	const [enabled, setEnabled] = createSignal(false);
	const [patch, setPatch] = createSignal(
		"--- a/file\n+++ b/file\n@@ -3,2 +9,2 @@\n context\n-before\n+after\n\\ No newline at end of file\n",
	);
	await using ui = await testRender(
		() => (
			<NativeDiff
				patch={patch()}
				colors={colors}
				commenting={
					enabled()
						? { focused: true, onTarget: (anchor) => anchors.push(anchor) }
						: undefined
				}
			/>
		),
		{ width: 60, height: 16 },
	);
	await ui.waitForFrame(
		(frame) => frame.includes("before") && frame.includes("after"),
	);
	expect(ui.captureCharFrame()).not.toContain("Comment target");
	ui.mockInput.pressEnter();
	expect(anchors).toEqual([]);
	setEnabled(true);
	await ui.renderOnce();
	ui.mockInput.pressEnter();
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	expect(anchors).toEqual([
		{ side: "old", line: 4 },
		{ side: "new", line: 10 },
	]);
	setPatch("--- /dev/null\n+++ b/file\n@@ -0,0 +1 @@\n+created\n");
	await ui.renderOnce();
	ui.mockInput.pressEnter();
	expect(anchors.at(-1)).toEqual({ side: "new", line: 1 });
	for (const noHunks of [
		"",
		"diff --git a/file b/file\nBinary files a/file and b/file differ\n",
		"diff --git a/file b/file\nold mode 100644\nnew mode 100755\n",
	]) {
		await ui.waitForFrame((frame) => frame.includes("created"));
		setPatch(noHunks);
		await ui.renderOnce();
		expect(ui.captureCharFrame()).not.toMatch(/created|Comment target/);
		setPatch("--- /dev/null\n+++ b/file\n@@ -0,0 +1 @@\n+created\n");
	}
});

test("explicitly unfocused controls cannot steal Enter from a mounted peer", async () => {
	const events: string[] = [];
	const [owner, setOwner] = createSignal<"draft" | "target" | "native">(
		"draft",
	);
	await using ui = await testRender(
		() => (
			<box flexDirection="column">
				<CommentInput
					draft="my draft"
					onEdit={() => {}}
					onSubmit={(draft) => events.push(draft)}
					focused={owner() === "native" ? undefined : owner() === "draft"}
					colors={colors}
				/>
				<NativeDiff
					patch={"--- /dev/null\n+++ b/file\n@@ -0,0 +1 @@\n+created\n"}
					colors={colors}
					commenting={{
						focused: owner() === "native" ? undefined : owner() === "target",
						onTarget: ({ side, line }) => events.push(`${side}:${line}`),
					}}
				/>
			</box>
		),
		{ width: 60, height: 12 },
	);
	await ui.waitForFrame((frame) => frame.includes("New line 1"));
	await ui.mockMouse.click(4, 2);
	ui.mockInput.pressEnter();
	setOwner("target");
	await ui.renderOnce();
	await ui.mockMouse.click(4, 0);
	ui.mockInput.pressEnter();
	expect(events).toEqual(["my draft", "new:1"]);

	setOwner("native");
	await ui.renderOnce();
	await ui.mockMouse.click(4, 0);
	ui.mockInput.pressEnter();
	await ui.mockMouse.click(4, 2);
	ui.mockInput.pressEnter();
	expect(events).toEqual(["my draft", "new:1", "my draft", "new:1"]);
});

test("tree hides descendants without changing rollups, and reports file selection", async () => {
	const selected: string[] = [];
	await using ui = await testRender(
		() => (
			<GitTree
				files={[
					{
						path: "src/nested/one.ts",
						additions: 2,
						deletions: 1,
						marker: "reviewed",
					},
					{ path: "src/two.ts", additions: 3, deletions: 4 },
				]}
				onFileSelect={(file) => selected.push(file.path)}
				colors={colors}
			/>
		),
		{ width: 60, height: 12 },
	);
	await ui.renderOnce();
	expect(ui.captureCharFrame()).toContain("one.ts +2 −1 reviewed");
	await ui.mockMouse.click(3, 0);
	await ui.renderOnce();
	expect(ui.captureCharFrame()).toContain("▸ src +5 −5");
	expect(ui.captureCharFrame()).not.toMatch(/nested|one\.ts|two\.ts/);
	expect(selected).toEqual([]);
	await ui.mockMouse.click(3, 0);
	await ui.renderOnce();
	await ui.mockMouse.click(6, 2);
	expect(selected).toEqual(["src/nested/one.ts"]);
});

test("leaving a pressed tree row cancels activation with or without hover", async () => {
	for (const presentation of [
		undefined,
		{
			labelColor: "gray",
			hoverColor: "white",
			markerColor: "yellow",
			markerBackground: "black",
			selectionBackground: "black",
		},
	]) {
		const selected: string[] = [];
		await using ui = await testRender(
			() => (
				<GitTree
					files={[
						{ path: "one.ts", additions: 1, deletions: 0 },
						{ path: "two.ts", additions: 0, deletions: 1 },
					]}
					onFileSelect={(file) => selected.push(file.path)}
					colors={colors}
					presentation={presentation}
				/>
			),
			{ width: 60, height: 12 },
		);
		await ui.renderOnce();
		await ui.mockMouse.moveTo(1, 0);
		await ui.mockMouse.pressDown(1, 0);
		// Isolate pointer leave from the separately handled drag packet.
		await ui.mockMouse.emitMouseEvent("move", 1, 1);
		await ui.mockMouse.release(1, 0);
		expect(selected).toEqual([]);
		await ui.mockMouse.click(1, 0);
		expect(selected).toEqual(["one.ts"]);
	}
});
