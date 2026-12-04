import { expect, test } from "bun:test";
import {
	ActionFooter,
	GitTree,
	KeyValueDetails,
	NativeDiff,
	OutputViewer,
	SelectableList,
	ShortcutHint,
	StatusBadge,
} from "@opencode-local/tui-components";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";

const colors = { text: "white", accent: "yellow", selectionBackground: "blue" };

test("tree owns navigation only when focused and preserves collapsed totals", async () => {
	const [focused, setFocused] = createSignal(false);
	const selected: string[] = [];
	await using ui = await testRender(
		() => (
			<GitTree
				files={[
					{ path: "dir/one.ts", additions: 2, deletions: 1 },
					{ path: "dir/two.ts", additions: 3, deletions: 0 },
				]}
				colors={{ ...colors, added: "green", removed: "red" }}
				keyboard={{ focused: focused(), height: 4 }}
				onFileSelect={(file) => selected.push(file.path)}
			/>
		),
		{ width: 40, height: 6 },
	);
	await ui.flush();
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	expect(selected).toEqual([]);
	setFocused(true);
	ui.mockInput.pressArrow("left");
	await ui.waitForFrame(
		(frame) => frame.includes("> ▸ dir +5 −1") && !frame.includes("one.ts"),
	);
	ui.mockInput.pressArrow("right");
	await ui.waitForFrame((frame) => frame.includes("one.ts"));
	ui.mockInput.pressArrow("down");
	await ui.waitForFrame((frame) => frame.includes("> one.ts"));
	ui.mockInput.pressEnter();
	await ui.mockMouse.click(6, 2, MouseButtons.RIGHT);
	await ui.mockMouse.pressDown(6, 1);
	await ui.mockMouse.release(6, 2);
	expect(selected).toEqual(["dir/one.ts"]);
	await ui.mockMouse.click(6, 2);
	expect(selected).toEqual(["dir/one.ts", "dir/two.ts"]);
});

test("aligned tree keeps the priority marker and stat columns at narrow widths", async () => {
	const [focused, setFocused] = createSignal(false);
	const selected: string[] = [];
	await using ui = await testRender(
		() => (
			<GitTree
				files={[
					{ path: "dir/ordinary.ts", additions: 2, deletions: 1 },
					{
						path: "dir/priority-with-a-very-long-name.ts",
						additions: 30,
						deletions: 12,
						marker: "◆",
						indicator: "M",
					},
				]}
				colors={{ ...colors, added: "green", removed: "red" }}
				presentation={{
					markerColor: "yellow",
					markerBackground: "magenta",
					selectionBackground: "blue",
				}}
				keyboard={{ focused: focused(), height: 4 }}
				onFileSelect={(file) => selected.push(file.path)}
			/>
		),
		{ width: 30, height: 6 },
	);
	const frame = await ui.waitForFrame((value) => value.includes("◆"));
	const [dir, ordinary, priority] = frame.split("\n");
	expect(priority).toMatch(/prio.*\.ts ◆\s+\+30 −12 M/);
	expect(priority).not.toContain("very-long-name.ts");
	expect(dir.indexOf("−13") + 2).toBe(ordinary.indexOf("−1") + 1);
	expect(dir.indexOf("+32")).toBe(priority.indexOf("+30"));
	const backgrounds = (row: number) =>
		ui.captureSpans().lines[row].spans.map((span) => span.bg.toString());
	const tint = "rgba(1.00, 0.00, 1.00, 1.00)";
	expect(backgrounds(2)).toContain(tint);
	expect(backgrounds(1)).not.toContain(tint);
	setFocused(true);
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressArrow("down");
	await ui.waitForFrame((value) => value.includes("> prio"));
	expect(backgrounds(2)).toContain("rgba(0.00, 0.00, 1.00, 1.00)");
	expect(backgrounds(2)).not.toContain(tint);
	ui.resize(9, 6);
	const narrow = await ui.waitForFrame((value) => value.includes("> priorit"));
	expect(narrow).not.toContain("−12");
	ui.mockInput.pressEnter();
	expect(selected).toEqual(["dir/priority-with-a-very-long-name.ts"]);
});

test("tree drops feedback badges before obscuring distinguishing filename suffixes", async () => {
	await using ui = await testRender(
		() => (
			<GitTree
				files={["component-settings-a.ts", "component-settings-b.ts"].map(
					(name) => ({
						path: `dir/${name}`,
						additions: 1,
						deletions: 1,
						indicator: "M",
					}),
				)}
				colors={{ ...colors, added: "green", removed: "red" }}
				presentation={{
					markerColor: "yellow",
					markerBackground: "magenta",
					selectionBackground: "blue",
					fileDecoration: () => "✎1",
				}}
				onFileSelect={() => {}}
			/>
		),
		{ width: 40, height: 6 },
	);
	await ui.waitForFrame((frame) => frame.includes("✎1"));
	ui.resize(33, 6);
	const narrow = await ui.waitForFrame(
		(frame) =>
			frame.includes("component-settings-b.ts") && !frame.includes("✎1"),
	);
	expect(narrow).toMatch(/component-settings-a\.ts\s+\+1 −1 M/);
	expect(narrow).toMatch(/component-settings-b\.ts\s+\+1 −1 M/);
});

test("unified cue follows its native hunk across wrapping and resize", async () => {
	const [patch, setPatch] = createSignal(
		`--- a/a\n+++ b/a\n@@ -1 +1 @@\n-${"a".repeat(55)}\n+b\n@@ -10 +10 @@\n-SECOND\n+TARGET\n@@ -20 +20 @@\n-THIRD\n+LAST\n`,
	);
	const [cues, setCues] = createSignal<
		{ color: string; hunks: { index: number; text?: string }[] } | undefined
	>({ color: "magenta", hunks: [{ index: 1, text: "Inspect" }] });
	await using ui = await testRender(
		() => (
			<NativeDiff
				patch={patch()}
				colors={{ ...colors, added: "green", removed: "red" }}
				cues={cues()}
			/>
		),
		{ width: 46, height: 20 },
	);
	const check = async () => {
		await ui.flush();
		const rows = ui.captureCharFrame().split("\n");
		const target = rows.findIndex((row) => row.includes("SECOND"));
		expect(rows[target]).toContain("Agent cue:");
		expect(rows.some((row) => row.includes("THIRD"))).toBe(true);
		expect(
			ui
				.captureSpans()
				.lines.flatMap((row, i) =>
					row.spans.some(
						(span) => span.bg.toString() === "rgba(1.00, 0.00, 1.00, 1.00)",
					)
						? [i]
						: [],
				),
		).toEqual([target]);
		return target;
	};
	const wrapped = await check();
	ui.resize(100, 20);
	expect(await check()).toBeLessThan(wrapped);
	setPatch(patch().replace("SECOND", "NEW FILE"));
	setCues(undefined);
	await ui.flush();
	expect(ui.captureCharFrame()).toContain("NEW FILE");
	expect(ui.captureCharFrame()).not.toContain("Agent cue:");
	expect(
		ui
			.captureSpans()
			.lines.some((row) =>
				row.spans.some(
					(span) => span.bg.toString() === "rgba(1.00, 0.00, 1.00, 1.00)",
				),
			),
	).toBe(false);
});

test("list keeps accepted selection visible, activates independently, and respects host focus", async () => {
	const [rows, setRows] = createSignal([
		{ id: "a", label: "Alpha\nextra line" },
		{ id: "b", label: "Beta" },
		{ id: "c", label: "Gamma" },
	]);
	const [selected, setSelected] = createSignal("a");
	const [focused, setFocused] = createSignal(false);
	const selections: string[] = [];
	const activations: string[] = [];
	await using ui = await testRender(
		() => (
			<SelectableList
				rows={rows()}
				selectedId={selected()}
				focused={focused()}
				height={2}
				colors={colors}
				emptyLabel="Nothing here"
				renderRow={(row, active) => (
					<text>
						{active ? "> " : ""}
						{row.label}
					</text>
				)}
				onSelect={(id) => selections.push(id)}
				onActivate={(id) => activations.push(id)}
			/>
		),
		{ width: 40, height: 6 },
	);
	await ui.waitForFrame((frame) => frame.includes("> Alpha"));
	ui.mockInput.pressArrow("down");
	ui.mockInput.pressEnter();
	expect(selections).toEqual([]);
	expect(activations).toEqual([]);
	setFocused(true);
	ui.mockInput.pressArrow("down");
	expect(selections).toEqual(["b"]);
	ui.mockInput.pressEnter();
	expect(activations).toEqual(["a"]);
	setSelected("b");
	await ui.waitForFrame((frame) => frame.includes("> Beta"));
	ui.mockInput.pressArrow("down");
	expect(selections).toEqual(["b", "c"]);
	setSelected("c");
	await ui.waitForFrame((frame) => frame.includes("> Gamma"));
	ui.mockInput.pressEnter();
	await ui.mockMouse.click(2, 0, MouseButtons.RIGHT);
	await ui.mockMouse.click(2, 0);
	expect(activations).toEqual(["a", "c"]);
	await ui.mockMouse.drag(0, 0, 3, 0);
	expect(ui.renderer.getSelection()?.getSelectedText()).toMatch(/\S/);
	expect(activations).toEqual(["a", "c"]);
	setRows([]);
	await ui.waitForFrame((frame) => frame.includes("Nothing here"));
	ui.mockInput.pressArrow("up");
	ui.mockInput.pressEnter();
	expect(selections).toEqual(["b", "c"]);
	expect(activations).toEqual(["a", "c"]);
});

test("output scrolls manually without following and tracks the tail when enabled", async () => {
	const [content, setContent] = createSignal("First\nSecond\nThird\nFourth");
	const [follow, setFollow] = createSignal(false);
	await using ui = await testRender(
		() => (
			<OutputViewer
				content={content()}
				follow={follow()}
				height={2}
				colors={colors}
			/>
		),
		{ width: 40, height: 6 },
	);
	await ui.waitForFrame((frame) => frame.includes("First"));
	setContent(`${content()}\nFifth`);
	await ui.renderOnce();
	expect(ui.captureCharFrame()).toContain("First");
	await ui.mockMouse.scroll(4, 0, "down");
	await ui.waitForFrame(
		(frame) => frame.includes("Third") && !frame.includes("First"),
	);
	setFollow(true);
	await ui.waitForFrame((frame) => frame.includes("Fifth"));
	setContent(`${content()}\nSixth`);
	await ui.waitForFrame((frame) => frame.includes("Sixth"));
	setFollow(false);
	setContent(`${content()}\nSeventh`);
	await ui.renderOnce();
	expect(ui.captureCharFrame()).toContain("Sixth");
	expect(ui.captureCharFrame()).not.toContain("Seventh");
});

test("status, details and footer display caller labels without dispatching actions", async () => {
	const actions: string[] = [];
	// An old callback carried by a spread must not make the display interactive.
	const obsoleteProps = { onAction: (id: string) => actions.push(id) };
	await using ui = await testRender(
		() => (
			<box flexDirection="column">
				<StatusBadge label="Waiting for review" color="green" />
				<KeyValueDetails
					details={[{ label: "Owner", value: "Team A" }]}
					colors={{ label: "yellow", value: "white" }}
				/>
				<ActionFooter
					actions={[
						{
							id: "apply",
							label: "Apply",
							shortcut: "Enter",
							variant: "primary",
						},
						{ id: "back", label: "Back", shortcut: "Esc" },
					]}
					colors={colors}
					{...obsoleteProps}
				/>
				<ShortcutHint shortcut="?" label="Help" color="cyan" />
			</box>
		),
		{ width: 40, height: 8 },
	);
	await ui.renderOnce();
	const frame = ui.captureCharFrame();
	expect(frame).toContain("[Waiting for review]");
	expect(frame).toContain("Owner: Team A");
	expect(frame).toContain("[Apply] (Enter)  Back (Esc)");
	expect(frame).toContain("(?) Help");
	ui.mockInput.pressEnter();
	await ui.mockMouse.click(2, 2, MouseButtons.RIGHT);
	await ui.mockMouse.drag(2, 2, 5, 2);
	expect(actions).toEqual([]);
	await ui.mockMouse.click(2, 2);
	await ui.mockMouse.click(22, 2);
	expect(actions).toEqual([]);

	// Neither gesture is a click on Apply, even though its cell sees a down and an up.
	await ui.mockMouse.pressDown(2, 2);
	await ui.mockMouse.release(35, 7);
	await ui.mockMouse.pressDown(35, 7);
	await ui.mockMouse.release(2, 2);
	expect(actions).toEqual([]);
});
