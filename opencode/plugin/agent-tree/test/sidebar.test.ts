import { expect, test } from "bun:test";
import type {
	Context,
	KeymapLayer,
	SlotMap,
} from "@opencode/plugin/tui/context";
import type { CliRenderer } from "@opentui/core";
import type { JSX } from "solid-js";

// Install the Solid client transform before loading the renderer or contribution.
const { ensureSolidTransformPlugin } = await import(
	"@opentui/solid/bun-plugin"
);
ensureSolidTransformPlugin();
await import("@opentui/solid/runtime-plugin-support");

const { PluginContextProvider } = await import("@opencode/plugin/tui");
const { InputRenderable, TextAttributes } = await import("@opentui/core");
const { testRender } = await import("@opentui/solid");
const { createComponent } = await import("solid-js");
const plugin = (await import("../src/tui")).default;

test("Agents preserves row interaction and returns owned focus before folding", async () => {
	const model = { providerID: "provider", id: "worker-model" };
	const sessions = {
		root: {
			id: "root",
			agent: "Coordinator",
			time: { created: 0 },
			model: { ...model, id: "root-model" },
		},
		child: {
			id: "child",
			agent: "Worker",
			title: "Audit config for legacy records",
			parentID: "root",
			model,
			time: { created: 1 },
		},
	};
	let render: ((input: SlotMap["sidebar.content"]) => JSX.Element) | undefined;
	let renderer: CliRenderer | undefined;
	let listener: ((input: { details: object }) => void) | undefined;
	const layers: (() => KeymapLayer)[] = [];
	const modes = new Set(["other"]);
	const opened: string[] = [];
	const revealed: string[] = [];
	const context = {
		get renderer() {
			return renderer;
		},
		theme: {
			background: { raised: { base: "black" }, selection: "blue" },
			text: {
				base: "white",
				muted: "gray",
				selection: "yellow",
				action: { primary: { base: "cyan" } },
				feedback: { warning: { base: "yellow" } },
			},
		},
		data: {
			listen: (fn: typeof listener) => {
				listener = fn;
				return () => {
					listener = undefined;
				};
			},
			location: { model: { list: () => [] } },
			session: {
				get: (id: keyof typeof sessions) => sessions[id],
				root: () => "root",
				family: () => ["child"],
				status: (id: string) => (id === "child" ? "running" : "idle"),
				message: { list: () => [] },
				permission: { sync: async () => {}, list: () => [] },
				form: {
					sync: async () => {
						throw new Error("unavailable");
					},
					list: () => [],
				},
			},
		},
		keymap: {
			layer: (factory: () => KeymapLayer) => layers.push(factory),
			mode: {
				push: (mode: string) => {
					modes.add(mode);
					return () => modes.delete(mode);
				},
			},
		},
		ui: {
			slot: (slot: { render: typeof render }) => {
				render = slot.render;
			},
			router: {
				navigate: (route: { sessionID: string }) =>
					opened.push(route.sessionID),
			},
			dialog: {
				alert: (dialog: { message: string }) => revealed.push(dialog.message),
			},
		},
	} as unknown as Context;
	await plugin.setup(context);
	await using ui = await testRender(
		() =>
			createComponent(PluginContextProvider, {
				value: context,
				get children() {
					return render?.({ sessionID: "root" } as SlotMap["sidebar.content"]);
				},
			}),
		{ width: 46, height: 25 },
	);
	renderer = ui.renderer;
	const prompt = new InputRenderable(renderer, {
		position: "absolute",
		bottom: 0,
		width: 20,
		placeholder: "Prompt",
	});
	renderer.root.add(prompt);
	prompt.focus();
	const locate = (label: string) => {
		const lines = ui.captureCharFrame().split("\n");
		const row = lines.findIndex((line) => line.includes(label));
		if (row < 0) throw new Error(`Missing ${label}: ${lines.join("\n")}`);
		return [lines[row].indexOf(label), row] as const;
	};
	const style = (label: string) => {
		const [x, y] = locate(label);
		let right = 0;
		return ui.captureSpans().lines[y].spans.find((span) => {
			right += span.width;
			return x < right;
		});
	};
	const send = (type: string, seq: number, created: number, data: object) =>
		listener?.({
			details: {
				type,
				id: `event-${seq}`,
				created,
				durable: { aggregateID: "child", seq, version: 1 },
				data: { sessionID: "child", assistantMessageID: "answer", ...data },
			},
		});
	send("session.step.started", 1, 100, {
		model,
		agent: "Worker",
		started: 100,
	});
	send("session.step.first-token", 2, 200, {});
	send("session.text.started", 3, 300, { ordinal: 0 });
	send("session.step.streamed", 4, 1200, {});
	send("session.step.ended", 5, 1500, {
		tokens: { output: 20 },
		finish: "stop",
	});
	await ui.flush();
	expect(style("▼ Agents")?.attributes).toBe(TextAttributes.BOLD);
	expect(ui.captureCharFrame()).not.toContain("ctrl+a focus");
	expect(ui.captureCharFrame()).not.toContain("Attention status unavailable");
	locate("Audit config for legacy records · Worker");
	expect(locate("worker-model")[0]).toBe(locate("Audit config")[0]);
	ui.resize(30, 25);
	await ui.flush();
	const [, narrowRow] = locate("Audit config");
	expect(ui.captureCharFrame().split("\n")[narrowRow]).not.toContain("Worker");
	ui.resize(46, 25);
	await ui.flush();
	const metricLine = ui.captureCharFrame().split("\n")[
		locate("worker-model")[1]
	];
	expect(metricLine).toMatch(/worker-model +\d+s 20\.0t\/s$/);
	expect(
		ui.captureCharFrame().split("\n")[locate("root-model")[1]].trim(),
	).toBe("root-model");
	const muted = style("Worker")?.fg.toString();
	const current = style("Coordinator")?.fg.toString();
	await ui.mockMouse.moveTo(...locate("worker-model"));
	await ui.flush();
	expect(style("Worker")?.fg.toString()).not.toBe(muted);
	expect(opened).toEqual([]);
	await ui.mockMouse.moveTo(...locate("Coordinator"));
	await ui.flush();
	expect(style("Worker")?.fg.toString()).toBe(muted);
	expect(style("Coordinator")?.fg.toString()).not.toBe(current);
	const filterNormal = style("All")?.fg.toString();
	await ui.mockMouse.moveTo(...locate("All"));
	await ui.flush();
	expect(style("Coordinator")?.fg.toString()).toBe(current);
	expect(style("All")?.fg.toString()).not.toBe(filterNormal);
	expect(ui.captureCharFrame()).toContain("[Active]");
	await ui.mockMouse.click(...locate("All"));
	await ui.flush();
	expect(ui.captureCharFrame()).toContain("[All]");
	prompt.focus();
	const focus = layers[0]().commands?.find(
		(command) => command.id === "agent-tree.focus",
	);
	focus?.run();
	expect(modes.has("agent-tree")).toBe(true);
	layers[1]().commands
		?.find((command) => command.bind === "down,j")
		?.run();
	layers[1]().commands
		?.find((command) => command.bind === "m")
		?.run();
	expect(revealed).toEqual(["worker-model"]);
	await ui.flush();
	const selected = style("Worker")?.fg.toString();
	await ui.mockMouse.moveTo(...locate("Worker"));
	await ui.flush();
	expect(style("Worker")?.fg.toString()).toBe(selected);
	const [headerX, headerY] = locate("▼ Agents");
	await ui.mockMouse.drag(headerX, headerY, headerX + 3, headerY);
	await ui.flush();
	expect(ui.captureCharFrame()).toContain("▼ Agents");
	expect(modes.has("agent-tree")).toBe(true);
	await ui.mockMouse.click(headerX, headerY);
	await ui.flush();
	expect(ui.captureCharFrame()).toContain("▶ Agents");
	expect(ui.captureCharFrame()).not.toMatch(/Worker|\[All\]/);
	expect(modes).toEqual(new Set(["other"]));
	expect(renderer.currentFocusedRenderable === prompt).toBe(true);
	expect(typeof focus?.enabled === "function" && focus.enabled()).toBe(false);
	const navigationEnabled = layers[1]().enabled;
	expect(typeof navigationEnabled === "function" && navigationEnabled()).toBe(
		false,
	);
	await ui.mockInput.typeText("j");
	expect(prompt.value).toBe("j");
	focus?.run();
	expect(renderer.currentFocusedRenderable === prompt).toBe(true);
	const expand = layers
		.flatMap((layer) => layer().commands ?? [])
		.find((command) => command.id === "agent-tree.expand" && command.palette);
	expect(expand?.bind).toBe(false);
	expect(typeof expand?.enabled === "function" && expand.enabled()).toBe(true);
	await expand?.run();
	await ui.flush();
	expect(renderer.currentFocusedRenderable === prompt).toBe(true);
	expect(modes).toEqual(new Set(["other"]));
	expect(ui.captureCharFrame()).toContain("▼ Agents");
	expect(typeof focus?.enabled === "function" && focus.enabled()).toBe(true);
	await ui.mockMouse.click(...locate("worker-model"));
	expect(opened).toEqual(["child"]);
});
