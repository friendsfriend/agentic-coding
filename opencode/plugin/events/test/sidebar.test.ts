import { expect, test } from "bun:test";
import type {
	Context,
	KeymapLayer,
	SlotMap,
} from "@opencode/plugin/tui/context";
import type { JSX } from "solid-js";

// Install the Solid client transform before loading the renderer or contribution.
const { ensureSolidTransformPlugin } = await import(
	"@opentui/solid/bun-plugin"
);
ensureSolidTransformPlugin();
await import("@opentui/solid/runtime-plugin-support");
const { PluginContextProvider } = await import("@opencode/plugin/tui");
const { TextAttributes } = await import("@opentui/core");
const { testRender } = await import("@opentui/solid");
const { createComponent } = await import("solid-js");
const plugin = (await import("../src/tui")).default;

test("Events matches Environment disclosure and refresh chrome across narrow and wide layouts", async () => {
	let render: ((input: SlotMap["sidebar.content"]) => JSX.Element) | undefined;
	let layer: (() => KeymapLayer) | undefined;
	let reads = 0;
	let rows: Array<{
		sessionID: string;
		name: string;
		status: string;
		trigger: { type: string; server: string; event: string };
	}> = [];
	const context = {
		theme: {
			text: {
				base: "white",
				muted: "gray",
				action: { primary: { base: "cyan" } },
			},
			background: { raised: { base: "black" } },
		},
		data: {
			session: {
				get: () => ({ agent: "Coordinator" }),
			},
		},
		client: {
			experimental: {
				automation: {
					list: async () => {
						reads++;
						return rows;
					},
				},
			},
		},
		keymap: {
			layer: (factory: () => KeymapLayer) => {
				layer = factory;
			},
		},
		ui: {
			slot: (slot: { render: typeof render }) => {
				render = slot.render;
			},
		},
	} as unknown as Context;
	await plugin.setup(context);
	await using ui = await testRender(
		() =>
			createComponent(PluginContextProvider, {
				value: context,
				get children() {
					return render?.({
						sessionID: "fixture",
					} as SlotMap["sidebar.content"]);
				},
			}),
		{ width: 40, height: 10 },
	);
	await ui.flush();
	const spanAt = (x: number, y: number) => {
		let right = 0;
		return ui.captureSpans().lines[y].spans.find((span) => {
			right += span.width;
			return x < right;
		});
	};
	const firstLine = () => ui.captureCharFrame().split("\n")[0];
	expect(firstLine()).toContain("▼ Events");
	expect(firstLine()).toContain("↻");
	expect(firstLine()).not.toContain("[Refresh]");
	expect(firstLine()).not.toContain("snapshot");
	expect(spanAt(0, 0)?.attributes).toBe(TextAttributes.BOLD);
	const x = firstLine().indexOf("↻");
	expect(x).toBeGreaterThan("▼ Events".length);
	const normal = spanAt(x, 0)?.fg.toString();
	await ui.mockMouse.moveTo(x, 0);
	await ui.flush();
	expect(spanAt(x, 0)?.fg.toString()).not.toBe(normal);
	expect(reads).toBe(1);
	await ui.mockMouse.moveTo(0, 0);
	await ui.flush();
	expect(spanAt(x, 0)?.fg.toString()).toBe(normal);
	await ui.mockMouse.pressDown(x, 0, 0);
	expect(reads).toBe(1);
	rows = [
		{
			sessionID: "fixture",
			name: "Deploy watcher",
			status: "active",
			trigger: {
				type: "event",
				server: "environment",
				event: "operation.settled",
			},
		},
	];
	await ui.mockMouse.release(x, 0, 0);
	await ui.flush();
	expect(reads).toBe(2);
	expect(ui.captureCharFrame()).toContain(" Deploy watcher");
	expect(ui.captureCharFrame()).toContain(" ● Registered · environment ·");
	ui.resize(24, 10);
	await ui.flush();
	expect(firstLine()).toContain("▼ Events");
	expect(firstLine()).toContain("↻");
	await ui.mockMouse.drag(0, 0, 3, 0);
	await ui.flush();
	expect(firstLine()).toContain("▼ Events");
	await ui.mockMouse.click(0, 0);
	await ui.flush();
	expect(firstLine()).toContain("▶ Events");
	expect(firstLine()).not.toContain("↻");
	expect(ui.captureCharFrame()).not.toContain("Deploy watcher");
	const refresh = layer?.().commands?.find(
		(command) => command.id === "events.refresh" && command.palette,
	);
	await refresh?.run();
	expect(reads).toBe(3);
	await ui.mockMouse.click(0, 0);
	await ui.flush();
	expect(firstLine()).toContain("▼ Events");
	expect(firstLine()).toContain("↻");
	expect(ui.captureCharFrame()).toContain("Deploy watcher");
});
