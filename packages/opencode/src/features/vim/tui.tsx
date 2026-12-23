import { Plugin } from "@opencode/plugin/tui";
import { EmbeddedTerminalRenderable } from "@opentui/core";
import type { ExtendedComponentProps } from "@opentui/solid";
import { extend } from "@opentui/solid";
import { createEffect, onCleanup, onMount } from "solid-js";
import { spawnVim } from "./process";

type PanelInput = {
	readonly focused: boolean;
	readonly focus: () => void;
	readonly close: () => void;
};

declare module "@opentui/solid" {
	interface OpenTUIComponents {
		vimTerminal: typeof EmbeddedTerminalRenderable;
	}
}

extend({ vimTerminal: EmbeddedTerminalRenderable });

// Keep the directory boundary independent of environment-mcp's evolving workspace selection.
function VimPane(props: {
	panel: PanelInput;
	cwd: string;
	failed: (message: string) => void;
}) {
	let view: EmbeddedTerminalRenderable | undefined;
	let child: ReturnType<typeof Bun.spawn> | undefined;
	let disposed = false;
	onMount(() => {
		if (!view) return;
		try {
			child = spawnVim(props.cwd, view.width, view.height, (data) => {
				if (!disposed) view?.write(data);
			});
			void child.exited.then((code) => {
				if (disposed) return;
				if (code !== 0) props.failed(`Vim exited with code ${code}.`);
				props.panel.close();
			});
			props.panel.focus();
		} catch (error) {
			props.failed(
				error instanceof Error ? error.message : "Unable to start Vim.",
			);
			props.panel.close();
		}
	});
	createEffect(() => {
		if (props.panel.focused) view?.focus();
		else view?.blur();
	});
	onCleanup(() => {
		disposed = true;
		// Only terminate the process created by this mounted pane.
		child?.kill();
		child?.terminal?.close();
	});
	const terminalProps: ExtendedComponentProps<
		typeof EmbeddedTerminalRenderable
	> = {
		width: "100%",
		minWidth: 0,
		flexGrow: 1,
		onData: (data) => {
			child?.terminal?.write(data);
		},
		onTerminalResize: (cols, rows) => {
			child?.terminal?.resize(cols, rows);
		},
	};
	return (
		<box width="100%" minWidth={0} flexGrow={1} flexDirection="column">
			<box flexDirection="row" width="100%" minWidth={0} flexShrink={0}>
				<text wrapMode="none" flexShrink={0}>
					Vim ·{" "}
				</text>
				<text wrapMode="none" truncate flexGrow={1} flexShrink={1} minWidth={0}>
					{props.cwd}
				</text>
				<text wrapMode="none" flexShrink={0}>
					{" "}
					· :q to exit
				</text>
			</box>
			<vimTerminal
				{...terminalProps}
				ref={(node) => {
					view = node;
				}}
			/>
		</box>
	);
}

export default Plugin.define({
	id: "vim",
	setup(context) {
		const failed = (message: string) =>
			context.ui.toast.show({ title: "Vim", message, variant: "error" });
		const unregisterCommand = context.ui.slot({
			append: "app",
			render: () => {
				context.keymap.layer(() => ({
					mode: "global",
					commands: [
						{
							id: "vim.open",
							title: "Open Vim",
							group: "Editor",
							slash: { name: "vim" },
							palette: true,
							run: () => {
								context.ui.dialog.clear();
								if (!context.ui.panel.open("vim", { presentation: "panel" }))
									failed("Open a session before running /vim.");
							},
						},
					],
				}));
				return null;
			},
		});
		const unregisterPanel = context.ui.slot({
			append: "session.panel",
			render: (panel) =>
				panel.name === "vim" ? (
					<VimPane panel={panel} cwd={process.cwd()} failed={failed} />
				) : null,
		});
		return () => {
			unregisterCommand();
			unregisterPanel();
		};
	},
});
