import { createEffect, createMemo, Show } from "solid-js";
import { type ChangedLineAnchor, changedLines } from "./patch-lines";
import type { TuiColors } from "./theme";

export interface NativeDiffProps {
	patch: string;
	view?: "unified" | "split";
	colors: Pick<TuiColors, "text" | "added" | "removed">;
	commenting?: {
		onTarget: (anchor: ChangedLineAnchor) => void;
		focused?: boolean;
	};
}

export function NativeDiff(props: NativeDiffProps) {
	const anchors = createMemo(() =>
		props.commenting ? changedLines(props.patch) : [],
	);
	const options = createMemo(() =>
		anchors().map(({ side, line }) => ({
			name: `${side === "old" ? "− Old" : "+ New"} line ${line}`,
			description: "",
		})),
	);
	return (
		<box flexDirection="column">
			<Show when={options().length > 0}>
				<text fg={props.colors.text}>Comment target (↑/↓, Enter)</text>
				<select
					ref={(node) => {
						createEffect(() => {
							const focused = props.commenting?.focused;
							node.focusable = focused !== false;
							if (focused === true) node.focus();
						});
					}}
					height={Math.min(options().length, 5)}
					options={options()}
					showDescription={false}
					showScrollIndicator
					textColor={props.colors.text}
					onSelect={(index) => {
						const anchor = anchors()[index];
						if (anchor) props.commenting?.onTarget({ ...anchor });
					}}
				/>
			</Show>
			<scrollbox flexGrow={1}>
				{/* OpenTUI 0.9.9 can retain old rows when the next patch has no hunks. */}
				<Show when={props.patch} keyed>
					{(patch) => (
						<diff
							diff={patch}
							view={props.view ?? "unified"}
							showLineNumbers
							fg={props.colors.text}
							addedSignColor={props.colors.added}
							removedSignColor={props.colors.removed}
						/>
					)}
				</Show>
			</scrollbox>
		</box>
	);
}
