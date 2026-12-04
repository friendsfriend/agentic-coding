import type { KeymapLayer } from "@opencode/plugin/tui/context";
import type { CliRenderer, KeyEvent } from "@opentui/core";
import { onCleanup } from "solid-js";

// Model the installed host's modal mode, layer priority, and pre-editor dispatch.
// This is not a substitute for testing the installed host itself.
export function modalKeymap(active: () => boolean, close = () => {}) {
	const layers = new Set<() => KeymapLayer>();
	return {
		layer(layer: () => KeymapLayer) {
			layers.add(layer);
			onCleanup(() => layers.delete(layer));
		},
		attach(renderer: CliRenderer) {
			renderer.keyInput.prependListener("keypress", (event: KeyEvent) => {
				if (!active() || event.ctrl || event.meta || event.super || event.shift)
					return;
				const configs = [...layers]
					.map((layer) => layer())
					.filter((layer) => layer.mode === "modal" && enabled(layer.enabled))
					.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
				const consume = () => {
					event.preventDefault();
					event.stopPropagation();
				};
				for (const config of configs) {
					const command = config.commands?.find(
						(command) =>
							command.bind === event.name && enabled(command.enabled),
					);
					if (command && command.run(undefined, event) !== false) {
						consume();
						return;
					}
				}
				if (event.name === "escape") {
					close();
					consume();
				}
			});
		},
	};
}

const enabled = (value: boolean | (() => boolean) | undefined) =>
	typeof value === "function" ? value() : value !== false;
