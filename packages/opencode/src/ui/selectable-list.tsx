import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	For,
	type JSX,
	onCleanup,
	Show,
} from "solid-js";
import type { TuiColors } from "./theme";

export interface SelectableListProps<Row extends { id: string }> {
	rows: readonly Row[];
	selectedId: string | undefined;
	focused: boolean;
	height: number;
	renderRow: (row: Row, selected: boolean) => JSX.Element;
	onSelect: (id: string) => void;
	onActivate: (id: string) => void;
	emptyLabel?: string;
	colors: Pick<TuiColors, "text"> & { selectionBackground: TuiColors["text"] };
}

export function SelectableList<Row extends { id: string }>(
	props: SelectableListProps<Row>,
) {
	let viewport: ScrollBoxRenderable;
	const byId = createMemo(
		() => new Map(props.rows.map((row) => [row.id, row])),
	);
	const ids = createMemo(() => [...byId().keys()]);
	const nodes = new Map<string, BoxRenderable>();
	const revealSelection = () => {
		const id = props.selectedId;
		const node = id === undefined ? undefined : nodes.get(id);
		if (node) viewport.scrollChildIntoView(node);
	};
	createEffect(() => {
		// Reordering rows can move the selection even when its ID stays the same.
		ids();
		revealSelection();
	});

	useKeyboard((key) => {
		if (!props.focused || key.defaultPrevented || ids().length === 0) return;
		const selected = props.selectedId;
		const index = selected === undefined ? -1 : ids().indexOf(selected);
		if (key.name === "return") {
			if (index < 0 || selected === undefined) return;
			key.preventDefault();
			props.onActivate(selected);
		} else if (key.name === "up" || key.name === "down") {
			key.preventDefault();
			const next =
				index < 0
					? key.name === "down"
						? 0
						: ids().length - 1
					: index + (key.name === "down" ? 1 : -1);
			const id = ids()[next];
			if (id !== undefined) props.onSelect(id);
		}
	});

	return (
		<scrollbox
			ref={(node) => {
				viewport = node;
			}}
			height={props.height}
			flexShrink={0}
			focusable={false}
			onSizeChange={revealSelection}
		>
			<Show
				when={ids().length > 0}
				fallback={
					<text fg={props.colors.text}>{props.emptyLabel ?? "No items"}</text>
				}
			>
				<For each={ids()}>
					{(id) => (
						<box
							ref={(node) => {
								nodes.set(id, node);
								onCleanup(() => nodes.delete(id));
							}}
							flexShrink={0}
							flexDirection="column"
							backgroundColor={
								props.selectedId === id
									? props.colors.selectionBackground
									: "transparent"
							}
							onSizeChange={revealSelection}
						>
							{(() => {
								const row = byId().get(id);
								return row && props.renderRow(row, props.selectedId === id);
							})()}
						</box>
					)}
				</For>
			</Show>
		</scrollbox>
	);
}
