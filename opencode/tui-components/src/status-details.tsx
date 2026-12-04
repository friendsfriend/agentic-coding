import { For } from "solid-js";
import type { TuiColors } from "./theme";

export interface StatusBadgeProps {
	label: string;
	color: TuiColors["text"];
	backgroundColor?: TuiColors["text"];
}

export function StatusBadge(props: StatusBadgeProps) {
	return (
		<box alignSelf="flex-start" backgroundColor={props.backgroundColor}>
			<text fg={props.color}>[{props.label}]</text>
		</box>
	);
}

export interface DetailPair {
	label: string;
	value: string;
}

export interface KeyValueDetailsProps {
	details: readonly DetailPair[];
	colors: { label: TuiColors["text"]; value: TuiColors["text"] };
}

export function KeyValueDetails(props: KeyValueDetailsProps) {
	return (
		<box flexDirection="column">
			<For each={props.details}>
				{(detail) => (
					<text>
						<span
							style={{ fg: props.colors.label }}
						>{`${detail.label}: `}</span>
						<span style={{ fg: props.colors.value }}>{detail.value}</span>
					</text>
				)}
			</For>
		</box>
	);
}
