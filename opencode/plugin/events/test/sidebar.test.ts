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
const { testRender } = await import("@opentui/solid");
const { createComponent } = await import("solid-js");
const plugin = (await import("../src/tui")).default;

test("Refresh hover is reversible and only pointer release or the palette reads watches", async () => {
	let render: ((input: SlotMap["sidebar.content"]) => JSX.Element) | undefined;
	let layer: (() => KeymapLayer) | undefined;
	let reads = 0;
	const context = {
		theme: {
			text: {
				base: "white",
				muted: "gray",
				action: { primary: { base: "cyan" } },
			},
			background: { raised: { base: "black" } },
		},
		client: {
			experimental: {
				automation: {
					list: async () => {
						reads++;
						return [];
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
	const x = ui.captureCharFrame().indexOf("[Refresh]");
	const fg = () => {
		let right = 0;
		return ui
			.captureSpans()
			.lines[0].spans.find((span) => {
				right += span.width;
				return x < right;
			})
			?.fg.toString();
	};
	const normal = fg();
	await ui.mockMouse.moveTo(x, 0);
	await ui.flush();
	expect(fg()).not.toBe(normal);
	expect(reads).toBe(1);
	await ui.mockMouse.moveTo(0, 0);
	await ui.flush();
	expect(fg()).toBe(normal);
	await ui.mockMouse.pressDown(x, 0, 0);
	expect(reads).toBe(1);
	await ui.mockMouse.release(x, 0, 0);
	expect(reads).toBe(2);
	const refresh = layer?.().commands?.find(
		(command) => command.id === "events.refresh" && command.palette,
	);
	await refresh?.run();
	expect(reads).toBe(3);
});
