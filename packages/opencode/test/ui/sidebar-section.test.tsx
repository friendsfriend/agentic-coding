import { expect, test } from "bun:test";
import { MouseButtons } from "@opentui/core/testing";
import { testRender } from "@opentui/solid";
import { createSignal } from "solid-js";
import {
	filetypeFor,
	type SemanticTextTheme,
	SidebarAction,
	SidebarSection,
	toneColor,
} from "../../src/ui/index.ts";

const theme: SemanticTextTheme = {
	text: {
		base: "white",
		muted: "gray",
		action: { primary: { base: "cyan" } },
		feedback: {
			success: { base: "green" },
			error: { base: "red" },
			warning: { base: "yellow" },
			info: { base: "blue" },
		},
	},
};

test("SidebarSection toggles on primary click, ignores drag releases, and activates header actions", async () => {
	const [expanded, setExpanded] = createSignal(true);
	let refreshes = 0;
	const testSetup = await testRender(
		() => (
			<SidebarSection
				theme={() => theme}
				label="Watches"
				expanded={expanded()}
				onToggle={() => setExpanded((value) => !value)}
				headerRight={
					<SidebarAction
						theme={() => theme}
						primary
						selectable={false}
						onActivate={() => {
							refreshes++;
						}}
					>
						↻
					</SidebarAction>
				}
			>
				<text fg="white">Visible body</text>
			</SidebarSection>
		),
		{ width: 24, height: 6 },
	);

	await testSetup.renderOnce();
	expect(testSetup.captureCharFrame()).toContain("▼ Watches");
	expect(testSetup.captureCharFrame()).toContain("Visible body");

	// Click header action
	const firstLine = testSetup.captureCharFrame().split("\n")[0] ?? "";
	const refreshX = firstLine.indexOf("↻");
	expect(refreshX).toBeGreaterThan(0);
	await testSetup.mockMouse.click(refreshX, 0, MouseButtons.LEFT);
	await testSetup.renderOnce();
	expect(refreshes).toBe(1);

	// Drag across header should not toggle disclosure
	await testSetup.mockMouse.drag(0, 0, 6, 0, MouseButtons.LEFT);
	await testSetup.renderOnce();
	expect(expanded()).toBe(true);

	// Primary click collapses, then re-expands
	await testSetup.mockMouse.click(2, 0, MouseButtons.LEFT);
	await testSetup.renderOnce();
	expect(expanded()).toBe(false);
	expect(testSetup.captureCharFrame()).toContain("▶ Watches");
	expect(testSetup.captureCharFrame()).not.toContain("Visible body");

	await testSetup.mockMouse.click(2, 0, MouseButtons.LEFT);
	await testSetup.renderOnce();
	expect(expanded()).toBe(true);
	expect(testSetup.captureCharFrame()).toContain("Visible body");

	testSetup.renderer.destroy();
});

test("toneColor and filetypeFor map semantic roles and extensions", () => {
	expect(toneColor(theme, "success")).toBe("green");
	expect(toneColor(theme, "error")).toBe("red");
	expect(toneColor(theme, "warning")).toBe("yellow");
	expect(toneColor(theme, "info")).toBe("blue");
	expect(toneColor(theme, "muted")).toBe("gray");
	expect(toneColor(theme, "normal")).toBe("white");

	expect(filetypeFor("src/tui.tsx")).toBe("tsx");
	expect(filetypeFor("README.md")).toBe("markdown");
	expect(filetypeFor("Makefile")).toBeUndefined();
});
