import type { Context } from "@opencode/plugin/tui/context";
import type {
	BoxRenderable,
	DiffRenderable,
	ScrollBoxRenderable,
} from "@opentui/core";
import { useKeyboard, useTerminalDimensions } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	Show,
} from "solid-js";
import { EditorChrome } from "./editor-chrome";
import {
	describeAnchor,
	prepareDiff,
	type ReviewFile,
	type Segment,
} from "./frozen-diff";
import type { Anchor, Review } from "./protocol";

export function FileDiff(props: {
	context: Context;
	file: ReviewFile;
	annotations: Review["annotations"];
	comments: Review["comments"];
	ordinal: number;
	total: number;
	current: () => boolean;
	dismiss: () => void;
	comment: (anchor: Anchor, text: string) => void;
}) {
	const model = createMemo(() =>
		prepareDiff(props.file, {
			annotations: props.annotations,
			comments: props.comments,
		}),
	);
	const dimensions = useTerminalDimensions();
	const theme = props.context.theme;
	const [selected, select] = createSignal(0);
	const [editing, edit] = createSignal<Anchor>();
	const [draft, setDraft] = createSignal("");
	const mounted = new Map<
		Segment,
		{ body?: DiffRenderable; notes?: BoxRenderable }
	>();
	let root: BoxRenderable;
	let scroll: ScrollBoxRenderable;
	let follow = true;
	let queued = false;
	const rowPosition = () => {
		const target = model().targets[selected()];
		if (!target) return;
		const entry = mounted.get(target.segment);
		const node = entry?.body;
		const offsets = node?.getHunkRowOffsets();
		const offset = offsets?.[target.line];
		if (!node || offset === undefined) return;
		return {
			top: node.y + offset,
			bottom:
				target.line === target.segment.rows.length - 1 && entry.notes
					? entry.notes.y + entry.notes.height
					: node.y + (offsets?.[target.line + 1] ?? node.height),
		};
	};
	const reveal = () => {
		if (!follow || queued || !scroll) return;
		queued = true;
		scroll.afterLayout(() => {
			queued = false;
			if (!follow || !props.current()) return;
			const row = rowPosition();
			if (!row) return;
			const { top, bottom } = row;
			const view = scroll.viewport;
			const delta =
				top < view.y || bottom - top > view.height
					? top - view.y
					: Math.max(0, bottom - view.y - view.height);
			if (delta) scroll.scrollTop += delta;
		});
	};
	createEffect(() => {
		dimensions();
		model();
		reveal();
	});
	createEffect(() => {
		if (props.current() && !editing()) root.focus();
	});
	useKeyboard((key) => {
		if (
			!props.current() ||
			key.defaultPrevented ||
			key.ctrl ||
			key.meta ||
			key.super
		)
			return;
		if (editing()) {
			if (key.name === "escape") {
				key.preventDefault();
				key.stopPropagation();
				props.dismiss();
			}
			return;
		}
		if (key.name === "up" || key.name === "down") {
			if (!model().targets.length) scroll.scrollBy(key.name === "up" ? -1 : 1);
			else {
				select(
					Math.max(
						0,
						Math.min(
							model().targets.length - 1,
							selected() + (key.name === "up" ? -1 : 1),
						),
					),
				);
				follow = true;
				reveal();
			}
		} else if (key.name === "pageup" || key.name === "pagedown") {
			follow = false;
			scroll.scrollBy(key.name === "pageup" ? -1 : 1, "viewport");
		} else if (key.name === "return") {
			const anchor = model().targets[selected()]?.anchor;
			if (!anchor) return;
			const row = rowPosition();
			const view = scroll.viewport;
			follow = true;

			if (row && row.top >= view.y && row.top < view.y + view.height) {
				setDraft("");
				edit(anchor);
			}
			reveal();
		} else return;
		key.preventDefault();
		key.stopPropagation();
	});
	const height = () => Math.max(4, Math.min(30, dimensions().height - 6));
	return (
		<box
			ref={(node) => {
				root = node;
			}}
			focusable
			flexDirection="column"
			height={height()}
		>
			<Show when={!editing() || height() >= 5}>
				<text
					fg={theme.text.feedback.warning.base}
					wrapMode="none"
					truncate
					flexShrink={0}
				>
					File {props.ordinal}/{props.total} · {props.file.path}
				</text>
			</Show>
			<Show when={!editing() || height() >= 7}>
				<text wrapMode="none" truncate flexShrink={0} fg={theme.text.base}>
					{editing()
						? "Enter saves · Esc cancels"
						: model().targets.length
							? `${selected() + 1}/${model().targets.length} · ${describeAnchor(model().targets[selected()].anchor)} · ↑/↓ select · PgUp/PgDn scroll · Enter comment`
							: "Frozen diff · ↑/↓ or PgUp/PgDn scroll"}
				</text>
			</Show>
			<scrollbox
				ref={(node) => {
					scroll = node;
				}}
				focusable={false}
				flexGrow={1}
				flexBasis={0}
				minHeight={0}
				onSizeChange={reveal}
			>
				<For each={model().parts}>
					{(part) => {
						if (part.kind === "landmark")
							return (
								<text wrapMode="char" flexShrink={0} fg={theme.text.muted}>
									{part.text || " "}
								</text>
							);
						const entry: { body?: DiffRenderable; notes?: BoxRenderable } = {};
						mounted.set(part, entry);
						onCleanup(() => mounted.delete(part));
						const notes = part.rows.at(-1)?.notes ?? [];
						const priority = notes.some((note) => note.agent)
							? part.rows.length - 1
							: -1;
						const first = part.rows[0].index;
						const activeLine = createMemo(() => {
							const line = selected() - first;
							return line >= 0 && line < part.rows.length ? line : -1;
						});
						createEffect((last: number | undefined) => {
							const active = activeLine();
							const paint = (line: number) => {
								const node = entry.body;
								if (!node || line < 0 || line >= part.rows.length) return;
								const row = part.rows[line];
								const added = row.anchor.oldLine === undefined;
								const removed = row.anchor.newLine === undefined;
								const base = added
									? node.addedBg
									: removed
										? node.removedBg
										: node.contextBg;
								node.setLineColor(line, {
									gutter:
										line === priority
											? theme.background.raised.max
											: added
												? node.addedLineNumberBg
												: removed
													? node.removedLineNumberBg
													: node.lineNumberBg,
									content:
										line === active ? theme.background.raised.high : base,
								});
							};
							if (last !== undefined && last !== active) paint(last);
							paint(active);
							if (priority !== active) paint(priority);
							return active;
						});
						return (
							<box flexDirection="column" flexShrink={0}>
								<diff
									ref={(node: DiffRenderable) => {
										entry.body = node;
									}}
									diff={part.patch}
									view="unified"
									showLineNumbers
									gutter={{ minDigits: model().digits }}
									wrapMode="char"
									width="100%"
									flexShrink={0}
									fg={theme.text.base}
									lineNumberFg={theme.text.base}
									addedSignColor={theme.diff.text.added}
									removedSignColor={theme.diff.text.removed}
									onSizeChange={reveal}
								/>
								<Show when={notes.length || part.trailing.length}>
									<box
										ref={(node) => {
											entry.notes = node;
										}}
										flexDirection="column"
										flexShrink={0}
										onSizeChange={reveal}
									>
										<For each={part.trailing}>
											{(text) => (
												<text
													wrapMode="char"
													fg={theme.text.muted}
													flexShrink={0}
												>
													{text}
												</text>
											)}
										</For>
										<For each={notes}>
											{(note) => (
												<text
													wrapMode="word"
													flexShrink={0}
													fg={
														note.agent
															? theme.text.feedback.warning.base
															: theme.text.base
													}
												>
													{note.agent ? "◆ Agent: " : "Developer: "}
													{note.text}
												</text>
											)}
										</For>
									</box>
								</Show>
							</box>
						);
					}}
				</For>
			</scrollbox>
			<Show when={editing()} keyed>
				{(anchor) => (
					<box flexDirection="column" flexShrink={0}>
						<text wrapMode="none" truncate fg={theme.text.base}>
							Comment · {describeAnchor(anchor)}
						</text>
						<EditorChrome
							accent={theme.text.feedback.warning.base}
							surface={theme.background.raised.high}
						>
							<input
								focused
								placeholder="Add actionable feedback"
								maxLength={1000}
								textColor={theme.text.base}
								focusedTextColor={theme.text.base}
								backgroundColor={theme.background.raised.high}
								focusedBackgroundColor={theme.background.raised.high}
								onInput={setDraft}
								onSubmit={() => {
									if (props.current() && editing() === anchor && draft().trim())
										props.comment(anchor, draft());
								}}
							/>
						</EditorChrome>
					</box>
				)}
			</Show>
		</box>
	);
}
