import type { KeymapLayer } from "@opencode/plugin/tui/context";
import type { CliRenderer } from "@opentui/core";
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui";
import { onCleanup } from "solid-js";

// Real OpenTUI dispatch, with the OpenCode 2.4.3 inline-command adapter
// semantics. Only the modal layer and the host's default close are needed here.
export function modalKeymap(active: () => boolean, close = () => {}) {
	const layers = new Set<() => KeymapLayer>();
	const removes = new Map<() => KeymapLayer, () => void>();
	let keymap: ReturnType<typeof createDefaultOpenTuiKeymap> | undefined;
	const register = (factory: () => KeymapLayer) => {
		const layer = factory();
		if (layer.mode !== "modal" || !keymap) return;
		const commands = layer.commands ?? [];
		removes.set(
			factory,
			keymap.registerLayer({
				priority: layer.priority,
				enabled: () => active() && enabled(layer.enabled),
				bindings: commands.flatMap((command) =>
					!command.id && typeof command.bind === "string"
						? [
								{
									key: command.bind,
									cmd: () => (enabled(command.enabled) ? command.run() : false),
								},
							]
						: [],
				),
			}),
		);
	};
	return {
		layer(factory: () => KeymapLayer) {
			layers.add(factory);
			register(factory);
			onCleanup(() => {
				layers.delete(factory);
				removes.get(factory)?.();
				removes.delete(factory);
			});
		},
		attach(renderer: CliRenderer) {
			keymap = createDefaultOpenTuiKeymap(renderer);
			keymap.registerLayer({
				enabled: active,
				bindings: [{ key: "escape", cmd: () => close() }],
			});
			for (const factory of layers) register(factory);
		},
	};
}

const enabled = (value: boolean | (() => boolean) | undefined) =>
	typeof value === "function" ? value() : value !== false;
