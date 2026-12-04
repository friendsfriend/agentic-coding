import { For, Show } from "solid-js";
import type { TuiColors } from "./theme";

export interface ShortcutHintProps {
	shortcut: string;
	label?: string;
	color: TuiColors["text"];
}

export function ShortcutHint(props: ShortcutHintProps) {
	return (
		<text fg={props.color} selectable={false}>
			({props.shortcut}){props.label ? ` ${props.label}` : ""}
		</text>
	);
}

export interface FooterAction {
	id: string;
	label: string;
	shortcut?: string;
	variant?: "primary" | "secondary";
}

export interface ActionFooterProps {
	actions: readonly FooterAction[];
	colors: Pick<TuiColors, "text" | "accent">;
}

export function ActionFooter(props: ActionFooterProps) {
	return (
		<box flexDirection="row" flexWrap="wrap" columnGap={2}>
			<For each={props.actions}>
				{(action) => (
					<box flexDirection="row" gap={1}>
						<text
							selectable={false}
							fg={
								action.variant === "primary"
									? props.colors.accent
									: props.colors.text
							}
						>
							{action.variant === "primary"
								? `[${action.label}]`
								: action.label}
						</text>
						<Show when={action.shortcut}>
							{(shortcut) => (
								<ShortcutHint shortcut={shortcut()} color={props.colors.text} />
							)}
						</Show>
					</box>
				)}
			</For>
		</box>
	);
}
