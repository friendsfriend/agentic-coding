import type { DiffRenderable, ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/solid";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import {
	type ChangedLineAnchor,
	changedLines,
	unifiedHunkStarts,
} from "./patch-lines";
import type { TuiColors } from "./theme";

type HunkCues = {
	color: TuiColors["text"];
	hunks: readonly { index: number; text?: string }[];
};

export interface NativeDiffProps {
	patch: string;
	blocks?: readonly { patch: string; metadata?: string; cues?: HunkCues }[];
	keyboard?: { focused: boolean };
	view?: "unified" | "split";
	colors: Pick<TuiColors, "text" | "added" | "removed">;
	cues?: HunkCues;
	targets?: {
		labels: readonly string[];
		focused: boolean;
		onTarget: (index: number) => void;
	};
	commenting?: {
		onTarget: (anchor: ChangedLineAnchor) => void;
		focused?: boolean;
	};
}

export function NativeDiff(props: NativeDiffProps) {
	const anchors = createMemo(() =>
		props.commenting ? changedLines(props.patch) : [],
	);
	const options = createMemo(
		() =>
			props.targets?.labels.map((name) => ({ name, description: "" })) ??
			anchors().map(({ side, line }) => ({
				name: `${side === "old" ? "− Old" : "+ New"} line ${line}`,
				description: "",
			})),
	);
	let scroll: ScrollBoxRenderable;
	useKeyboard((key) => {
		if (!props.keyboard?.focused || key.defaultPrevented || !scroll) return;
		switch (key.name) {
			case "up":
				scroll.scrollBy(-1);
				break;
			case "down":
				scroll.scrollBy(1);
				break;
			case "pageup":
				scroll.scrollBy(-1, "viewport");
				break;
			case "pagedown":
				scroll.scrollBy(1, "viewport");
				break;
			default:
				return;
		}
		key.preventDefault();
	});
	const blocks = createMemo(
		() => props.blocks ?? [{ patch: props.patch, cues: props.cues }],
	);
	return (
		<box
			flexDirection="column"
			flexGrow={props.targets ? 1 : undefined}
			flexBasis={props.targets ? 0 : undefined}
		>
			<Show when={options().length > 0}>
				<text fg={props.colors.text} flexShrink={0}>
					Comment target (↑/↓, Enter)
				</text>
				<select
					ref={(node) => {
						createEffect(() => {
							const focused =
								props.targets?.focused ?? props.commenting?.focused;
							node.focusable = focused !== false;
							if (focused === true) node.focus();
							else if (focused === false && node.focused) node.blur();
						});
					}}
					height={Math.min(options().length, props.targets ? 2 : 5)}
					flexShrink={0}
					options={options()}
					showDescription={false}
					showScrollIndicator
					textColor={props.colors.text}
					onSelect={(index) => {
						if (props.targets) return props.targets.onTarget(index);
						const anchor = anchors()[index];
						if (anchor) props.commenting?.onTarget({ ...anchor });
					}}
				/>
			</Show>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: Suppress automatic mouse focus, not mouse scrolling. */}
			<scrollbox
				ref={(value) => {
					scroll = value;
				}}
				flexGrow={1}
				focusable={props.keyboard ? false : undefined}
				onMouseDown={
					props.keyboard ? (event) => event.preventDefault() : undefined
				}
			>
				<For each={blocks()}>
					{(block) => (
						<>
							<Show when={block.metadata}>
								<text wrapMode="word" fg={props.colors.text}>
									{block.metadata}
								</text>
							</Show>
							<PatchView
								patch={block.patch}
								cues={block.cues}
								view={props.view}
								colors={props.colors}
								afterLayout={(callback) => scroll?.afterLayout(callback)}
							/>
						</>
					)}
				</For>
			</scrollbox>
		</box>
	);
}

function PatchView(
	props: Pick<NativeDiffProps, "patch" | "view" | "colors" | "cues"> & {
		afterLayout: (callback: () => void) => void;
	},
) {
	const cuePatch = createMemo(() =>
		props.view !== "split" && props.cues && props.patch
			? { patch: props.patch, cues: props.cues }
			: undefined,
	);
	// Key patches because OpenTUI 0.9.9 can retain stale rows on hunkless updates.
	return (
		<Show
			when={cuePatch()}
			keyed
			fallback={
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
			}
		>
			{({ patch, cues }) => (
				<CuedPatch
					patch={patch}
					cues={cues}
					colors={props.colors}
					afterLayout={props.afterLayout}
				/>
			)}
		</Show>
	);
}

function CuedPatch(props: {
	patch: string;
	cues: HunkCues;
	colors: NativeDiffProps["colors"];
	afterLayout: (callback: () => void) => void;
}) {
	const { patch, cues } = props;
	let node: DiffRenderable;
	const [offsets, setOffsets] = createSignal<number[]>([]);
	const notes = cues.hunks.filter((hunk) => hunk.text);
	const starts = unifiedHunkStarts(patch);
	// Use visual offsets only for annotation layout. setLineColor
	// takes logical lines, which do not move when the diff wraps.
	const update = () =>
		props.afterLayout(() => {
			if (!node || node.isDestroyed) return;
			setOffsets(node.getHunkRowOffsets());
		});
	createEffect(() => {
		for (const hunk of cues.hunks) {
			const index = starts[hunk.index];
			if (index !== undefined) node.setLineColor(index, { gutter: cues.color });
		}
		update();
	});
	return (
		<box flexDirection="row">
			<diff
				ref={(value: DiffRenderable) => {
					node = value;
				}}
				flexGrow={1}
				flexBasis={0}
				wrapMode="char"
				onSizeChange={update}
				diff={patch}
				view="unified"
				showLineNumbers
				fg={props.colors.text}
				addedSignColor={props.colors.added}
				removedSignColor={props.colors.removed}
			/>
			<Show when={notes.length}>
				<box width="30%" flexShrink={0}>
					<For each={notes}>
						{(note) => (
							<Show when={offsets()[note.index] !== undefined}>
								<scrollbox
									position="absolute"
									top={offsets()[note.index]}
									width="100%"
									height={1}
									scrollX
									scrollY={false}
								>
									<text wrapMode="none" fg={cues.color}>
										Agent cue: {note.text}
									</text>
								</scrollbox>
							</Show>
						)}
					</For>
				</box>
			</Show>
		</box>
	);
}
