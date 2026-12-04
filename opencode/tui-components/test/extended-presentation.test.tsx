import { expect, test } from "bun:test";
import {
	ActionFooter,
	KeyValueDetails,
	OutputViewer,
	SelectableList,
	ShortcutHint,
	StatusBadge,
} from "@opencode-local/tui-components";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";

const colors = { text: "white", accent: "yellow", selectionBackground: "blue" };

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
