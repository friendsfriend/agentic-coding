import { For, type JSX, Show } from "solid-js";
import { ControlledInput, type ControlledInputProps } from "./controlled-input";
import type { TuiColors } from "./theme";

export interface PanelTab {
	id: string;
	label: string;
}

export interface PanelShellProps {
	header: string;
	tabs: readonly PanelTab[];
	activeTab: string;
	onTabSelect: (id: string) => void;
	filter?: Omit<ControlledInputProps, "colors" | "onSubmit">;
	colors: Pick<TuiColors, "text" | "accent">;
	children?: JSX.Element;
}

export function PanelShell(props: PanelShellProps) {
	return (
		<box flexDirection="column">
			<text fg={props.colors.text}>{props.header}</text>
			<box flexDirection="row" flexWrap="wrap" gap={1}>
				<For each={props.tabs}>
					{(tab) => (
						// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI text has no DOM role property.
						<text
							selectable={false}
							fg={
								tab.id === props.activeTab
									? props.colors.accent
									: props.colors.text
							}
							onMouseUp={(event) => {
								if (event.button === 0 && !event.isDragging)
									props.onTabSelect(tab.id);
							}}
						>
							{tab.id === props.activeTab ? `[${tab.label}]` : tab.label}
						</text>
					)}
				</For>
			</box>
			<Show when={props.filter}>
				{(filter) => <ControlledInput {...filter()} colors={props.colors} />}
			</Show>
			{props.children}
		</box>
	);
}
