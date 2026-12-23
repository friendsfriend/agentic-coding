import type { Context } from "@opencode/plugin/tui/context";
import type {
	BoxRenderable,
	DiffRenderable,
	ScrollBoxRenderable,
	TextareaRenderable,
} from "@opentui/core";
import { CliRenderEvents } from "@opentui/core";
import {
	useKeyboard,
	useRenderer,
	useTerminalDimensions,
} from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	Show,
} from "solid-js";
import { EditorChrome, editorViewport } from "../../ui/index.ts";
import {
	describeAnchor,
	pairSourceRows,
	prepareDiff,
	type ReviewFile,
	type Segment,
} from "./frozen-diff";
import { type Anchor, anchorKey, type Range, type Review } from "./protocol";

type MountedSegment = {
	body?: DiffRenderable;
	cells: Map<number, BoxRenderable>;
	notes?: BoxRenderable;
	latestDeveloperNote?: BoxRenderable;
	editor?: BoxRenderable;
};

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const cells = (text: string) => Bun.stringWidth(text);

function fitLabel(text: string, width: number) {
	if (cells(text) <= width) return text;
	if (width < 1) return "";
	if (width === 1) {
		const first = graphemes.segment(text).containing(0)?.segment ?? "";
		return cells(first) === 1 ? first : "…";
	}
	let prefix = "";
	for (const { segment } of graphemes.segment(text)) {
		if (cells(prefix + segment) + 1 > width) break;
		prefix += segment;
	}
	return `${prefix}…`;
}

function compactAnchor(anchor: Anchor) {
	if (anchor.oldLine === anchor.newLine) return `L${anchor.newLine}`;
	return [
		anchor.oldLine === undefined ? "" : `-${anchor.oldLine}`,
		anchor.newLine === undefined ? "" : `+${anchor.newLine}`,
	]
		.filter(Boolean)
		.join("/");
}

type CommentTarget = { anchor: Anchor } | { range: Range };

export type RejectedComment = {
	target: CommentTarget;
	text: string;
	error: string;
};

export function FileDiff(props: {
	context: Context;
	file: ReviewFile;
	annotations: Review["annotations"];
	comments: Review["comments"];
	current: () => boolean;
	comment: (note: CommentTarget & { text: string }) => Promise<void>;
	rejected?: readonly RejectedComment[];
	onRecover?: (draft: RejectedComment) => void;
}) {
	const dimensions = useTerminalDimensions();
	// Leave roughly 70 columns per pane inside the 90%-width dialog.
	const split = () => dimensions().width >= 160;
	const renderer = useRenderer();
	const theme = props.context.theme;
	const [selected, select] = createSignal(0);
	const [editing, edit] = createSignal<{
		target: CommentTarget;
		initialText?: string;
	}>();
	const endpointKey = createMemo(() => {
		const target = editing()?.target;
		return (
			target && anchorKey("range" in target ? target.range.end : target.anchor)
		);
	});
	const model = createMemo(() =>
		prepareDiff(
			props.file,
			{
				annotations: props.annotations,
				comments: props.comments,
			},
			endpointKey(),
		),
	);
	// Retain the mounted editor when a save adds a note to its already split segment.
	const segmentKey = (segment: Segment) =>
		`${segment.rows[0].index}:${segment.rows.at(-1)?.index}`;
	const parts = createMemo(
		() =>
			new Map(
				model().parts.map(
					(part, index) =>
						[
							part.kind === "source"
								? segmentKey(part)
								: `landmark:${index}:${part.text}`,
							part,
						] as const,
				),
			),
	);
	const [recovery, setRecovery] = createSignal<readonly RejectedComment[]>(
		props.rejected ?? [],
	);
	// Notes can regroup native segments, but the frozen patch's row indices stay stable.
	const [range, setRange] = createSignal<{ start: number; end: number }>();
	const [warning, setWarning] = createSignal("");
	const [saving, setSaving] = createSignal(false);
	const recoveryHint = () => {
		const drafts = recovery();
		if (!drafts.length || editing() || saving()) return "";
		const count = drafts.length > 1 ? `${drafts.length} failed drafts · ` : "";
		return range() || warning()
			? `↑/↓ then c recovers draft${drafts.length > 1 ? ` · ${drafts.length} queued` : ""}`
			: `${count}c recovers draft · ${drafts[0].error}`;
	};
	let editor: TextareaRenderable | undefined;
	let dragStart: number | undefined;
	let invalidRange = false;
	const mounted = new Map<string, MountedSegment>();
	let root: BoxRenderable;
	let scroll: ScrollBoxRenderable;
	let follow = true;
	let revealSaved = false;
	let queued = false;
	const rowPosition = () => {
		const endpoint = endpointKey();
		const target = endpoint
			? model().targets.find(({ anchor }) => anchorKey(anchor) === endpoint)
			: model().targets[selected()];
		if (!target) return;
		const entry = mounted.get(segmentKey(target.segment));
		const note =
			entry?.editor ??
			(revealSaved && target.line === target.segment.rows.length - 1
				? entry?.latestDeveloperNote
				: undefined);
		if (note && !note.isDestroyed)
			return { top: note.y, bottom: note.y + note.height };
		if (split()) {
			const index = target.segment.rows[target.line].index * 2;
			const cell = entry?.cells.get(index) ?? entry?.cells.get(index + 1);
			if (!cell) return;
			return {
				top: cell.y,
				bottom:
					entry?.notes && target.line === target.segment.rows.length - 1
						? entry.notes.y + entry.notes.height
						: cell.y + cell.height,
			};
		}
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
	const resumeFollowing = () => {
		follow = true;
		reveal();
	};
	createEffect(() => {
		dimensions();
		model();
		reveal();
	});
	createEffect(() => {
		if (props.current() && !editing()) root.focus();
	});
	const hit = (x: number, y: number) => {
		if (!scroll) return;
		const view = scroll.viewport;
		if (
			x < view.x ||
			x >= view.x + view.width ||
			y < view.y ||
			y >= view.y + view.height
		)
			return;
		for (const [key, { body, cells }] of mounted) {
			const segment = parts().get(key);
			if (segment?.kind !== "source") continue;
			if (split()) {
				for (const [index, cell] of cells) {
					if (
						x >= cell.x &&
						x < cell.x + cell.width &&
						y >= cell.y &&
						y < cell.y + cell.height
					)
						return Math.floor(index / 2);
				}
				continue;
			}
			if (
				!body ||
				x < body.x ||
				x >= body.x + body.width ||
				y < body.y ||
				y >= body.y + body.height
			)
				continue;
			const offsets = body.getHunkRowOffsets();
			if (offsets.length !== segment.rows.length) return null;
			const line = offsets.findLastIndex((offset) => offset <= y - body.y);
			return segment.rows[line]?.index ?? null;
		}
	};
	const completeDrag = (x: number, y: number) => {
		const start = dragStart;
		dragStart = undefined;
		if (!props.current() || editing() || start === undefined) return;
		const end = hit(x, y) ?? undefined;
		const targets = model().targets;
		const first = targets[start];
		const last = end === undefined ? undefined : targets[end];
		if (end === undefined || !first || !last || first.hunk !== last.hunk) {
			invalidRange = true;
			setWarning("Select code rows within one diff hunk.");
			return;
		}
		select(Math.max(start, end));
		setRange({ start: Math.min(start, end), end: Math.max(start, end) });
	};
	const selectedText = (
		selection: NonNullable<ReturnType<typeof renderer.getSelection>>,
	) => {
		if (
			selection.anchor.x === selection.focus.x &&
			selection.anchor.y === selection.focus.y
		) {
			dragStart = undefined;
			return;
		}
		completeDrag(selection.focus.x, selection.focus.y);
	};
	renderer.on(CliRenderEvents.SELECTION, selectedText);
	onCleanup(() => renderer.off(CliRenderEvents.SELECTION, selectedText));
	const resetSelection = () => {
		revealSaved = false;
		setRange(undefined);
		invalidRange = false;
		setWarning("");
	};
	const save = async () => {
		const target = editing();
		const text = editor?.plainText ?? "";
		if (!target || saving() || !props.current()) return;
		if (!text.trim()) {
			setWarning("Enter nonblank feedback.");
			return;
		}
		setSaving(true);
		setWarning("");
		try {
			await props.comment({ ...target.target, text });
			if (!props.current()) return;
			if (editing() === target) {
				if (editor?.plainText === text) edit(undefined);
				else
					setWarning(
						"Saved the submitted text. New edits remain in the editor.",
					);
			}
			const endpoint =
				"range" in target.target
					? target.target.range.end
					: target.target.anchor;
			const key = anchorKey(endpoint);
			const index = model().targets.findIndex(
				({ anchor }) => anchorKey(anchor) === key,
			);
			if (index >= 0) {
				if (!editing()) resetSelection();
				select(index);
				revealSaved = true;
				follow = true;
				reveal();
			}
		} catch (error) {
			if (!props.current()) return;
			const message =
				error instanceof Error ? error.message : "Unable to save feedback.";
			if (editing() === target) setWarning(message);
			else
				setRecovery((drafts) => [
					...drafts,
					{ target: target.target, text, error: message },
				]);
		} finally {
			if (props.current()) setSaving(false);
		}
	};
	props.context.keymap.layer(() => ({
		mode: "modal",
		priority: 2,
		enabled: props.current,
		commands: [
			{
				bind: "return",
				enabled: () => !!editing(),
				run: () => {
					if (!props.current() || !editor?.focused) return false;
					void save();
				},
			},
			{
				bind: "c",
				enabled: () => !editing() && !saving(),
				// OpenCode invokes inline bindings without an event argument.
				run: () => {
					if (!props.current() || !root?.focused) return false;
					if (invalidRange) return;
					const rejected = recovery()[0];
					const selectedRange = range();
					if (rejected && !selectedRange) {
						setRecovery((drafts) => drafts.slice(1));
						props.onRecover?.(rejected);
						setWarning("");
						follow = true;
						edit({ target: rejected.target, initialText: rejected.text });
						reveal();
						return;
					}
					const targets = model().targets;
					const start = targets[selectedRange?.start ?? selected()]?.anchor;
					const end = selectedRange && targets[selectedRange.end]?.anchor;
					if (!start || (selectedRange && !end)) return;
					setWarning("");
					revealSaved = false;
					follow = true;
					edit({
						target:
							selectedRange && end && selectedRange.start !== selectedRange.end
								? { range: { start, end } }
								: { anchor: start },
					});
					reveal();
				},
			},
			{
				bind: "escape",
				enabled: () => !!editing(),
				run: () => {
					if (!props.current() || !editor?.focused) return false;
					// Leaving the editor does not cancel an already submitted write.
					edit(undefined);
					resetSelection();
					resumeFollowing();
				},
			},
		],
	}));
	useKeyboard((key) => {
		if (
			!props.current() ||
			editing() ||
			!root.focused ||
			key.defaultPrevented ||
			key.ctrl ||
			key.meta ||
			key.super
		)
			return;
		if (key.name === "up" || key.name === "down") {
			resetSelection();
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
		} else return;
		key.preventDefault();
		key.stopPropagation();
	});
	const height = () => Math.max(4, Math.min(30, dimensions().height - 6));
	const [headerWidth, setHeaderWidth] = createSignal<number>();
	let headerRow: BoxRenderable;
	const header = createMemo(() => {
		// Before the first layout callback, use the terminal width minus the outer insets.
		const width = Math.max(0, (headerWidth() ?? dimensions().width - 2) - 1);
		const path = props.file.path;
		const basename = path.slice(path.lastIndexOf("/") + 1);
		const target = editing()?.target;
		const row = model().targets[selected()];
		const location = target
			? "range" in target
				? `${compactAnchor(target.range.start)}→${compactAnchor(target.range.end)}`
				: compactAnchor(target.anchor)
			: row
				? `H${row.hunk + 1} ${compactAnchor(row.anchor)}`
				: "";
		// Give the filename a recognizable prefix, then fit the complete
		// coordinate before spending any remaining cells on the filename.
		const preferredReserve = Math.min(cells(basename), 4, Math.ceil(width / 2));
		const shorterReserve = Math.min(preferredReserve, 3);
		const fileReserve =
			cells(location) + 1 + shorterReserve <= width
				? shorterReserve
				: preferredReserve;
		const locationBudget = Math.max(0, width - 1 - fileReserve);
		const coordinate = fitLabel(
			!target && row && cells(location) > locationBudget
				? compactAnchor(row.anchor)
				: location,
			locationBudget,
		);
		const fileBudget = width - (coordinate ? cells(coordinate) + 1 : 0);
		const file =
			cells(path) <= fileBudget ? path : fitLabel(basename, fileBudget);
		const room = fileBudget - cells(file);
		const prefix = "Comment · ";
		const showPrefix = target && coordinate && cells(prefix) <= room;
		const counts = `+${props.file.additions} -${props.file.deletions}`;
		return {
			file,
			cue: showPrefix ? prefix + coordinate : coordinate,
			counts:
				file === path &&
				cells(counts) + 1 <= room - (showPrefix ? cells(prefix) : 0),
		};
	});
	const spacing = () => (height() >= 8 ? 1 : 0);
	const editorBudget = () =>
		Math.max(
			1,
			height() - 2 - 4 * spacing() - (warning() && recoveryHint() ? 1 : 0),
		);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Focusable terminal diff surface.
		<box
			ref={(node) => {
				root = node;
			}}
			focusable
			flexDirection="column"
			height={height()}
			paddingX={1}
			paddingY={spacing()}
			onMouseDown={(event) => {
				if (event.button !== 0 || !props.current() || editing()) return;
				const row = hit(event.x, event.y);
				dragStart = row ?? undefined;
				resetSelection();
				if (row === null) {
					invalidRange = true;
					setWarning("Unable to resolve the selected diff row.");
				}
				if (dragStart === undefined) return;
				select(dragStart);
				root.focus();
			}}
			onMouseUp={(event) => {
				if (event.button === 0 && event.isDragging)
					completeDrag(event.x, event.y);
			}}
			onMouseDragEnd={(event) => {
				if (event.button === 0) completeDrag(event.x, event.y);
			}}
		>
			<box
				flexDirection="row"
				height={1}
				flexShrink={0}
				gap={1}
				paddingLeft={1}
				ref={(node) => {
					headerRow = node;
				}}
				onSizeChange={() => setHeaderWidth(headerRow.width)}
			>
				<text wrapMode="none" flexShrink={0} fg={theme.text.base}>
					{header().file}
				</text>
				<Show when={header().counts}>
					<text wrapMode="none" flexShrink={0} fg={theme.diff.text.added}>
						+{props.file.additions}
					</text>
					<text wrapMode="none" flexShrink={0} fg={theme.diff.text.removed}>
						-{props.file.deletions}
					</text>
				</Show>
				<Show when={header().cue}>
					<text wrapMode="none" flexShrink={0} fg={theme.text.muted}>
						{header().cue}
					</text>
				</Show>
			</box>
			<box height={spacing()} flexShrink={0} />
			<scrollbox
				ref={(node) => {
					scroll = node;
				}}
				focusable={false}
				flexGrow={1}
				flexBasis={0}
				minHeight={0}
				onSizeChange={reveal}
				onMouseScroll={() => {
					follow = false;
				}}
			>
				<For each={[...parts().keys()]}>
					{(key) => {
						const part = parts().get(key);
						if (!part) return;
						if (part.kind === "landmark")
							return (
								<text wrapMode="char" flexShrink={0} fg={theme.text.muted}>
									{part.text || " "}
								</text>
							);
						const entry: MountedSegment = { cells: new Map() };
						mounted.set(key, entry);
						onCleanup(() => mounted.delete(key));
						const notes = () => {
							const current = parts().get(key);
							return current?.kind === "source"
								? (current.rows.at(-1)?.notes ?? [])
								: [];
						};

						const first = part.rows[0].index;
						const activeLine = createMemo(() => {
							const line = selected() - first;
							return line >= 0 && line < part.rows.length ? line : -1;
						});
						createEffect((last: Set<number> | undefined) => {
							if (split()) return undefined;
							const active = activeLine();
							const priority = notes().some((note) => note.agent)
								? part.rows.length - 1
								: -1;
							const bounds = range();
							const inRange = (line: number) =>
								bounds &&
								first + line >= bounds.start &&
								first + line <= bounds.end;
							const painted = new Set([active, priority]);
							if (bounds) {
								for (
									let line = Math.max(0, bounds.start - first);
									line <= Math.min(part.rows.length - 1, bounds.end - first);
									line++
								)
									painted.add(line);
							}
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
										line === priority || inRange(line)
											? theme.background.raised.max
											: added
												? node.addedLineNumberBg
												: removed
													? node.removedLineNumberBg
													: node.lineNumberBg,
									content:
										line === active || inRange(line)
											? theme.background.raised.high
											: base,
								});
							};
							for (const line of last ?? [])
								if (!painted.has(line)) paint(line);
							for (const line of painted) paint(line);
							return painted;
						});
						const lastIndex = part.rows[part.rows.length - 1].index;
						const paired = createMemo(() => {
							if (!split()) return [];
							return pairSourceRows(part.rows);
						});
						const anchorPair = () =>
							paired().findIndex((pair) =>
								pair.some((row) => row?.index === lastIndex),
							);
						const renderPairs = (
							rows: () => ReturnType<typeof pairSourceRows>,
						) => (
							<For each={rows()}>
								{(pair) => (
									<box
										flexDirection="row"
										flexShrink={0}
										gap={1}
										alignItems="stretch"
									>
										<For each={pair}>
											{(row, side) => {
												const gutter = () => {
													const number =
														side() === 0
															? row?.anchor.oldLine
															: row?.anchor.newLine;
													return `${String(number ?? "").padStart(model().digits)} ${row?.text[0] ?? " "} `;
												};
												const marked = () => {
													const bounds = range();
													return (
														row &&
														(row.index === selected() ||
															(bounds &&
																row.index >= bounds.start &&
																row.index <= bounds.end))
													);
												};
												const change =
													row?.text[0] === "+"
														? "added"
														: row?.text[0] === "-"
															? "removed"
															: undefined;
												return (
													<box
														flexBasis={0}
														flexGrow={1}
														minWidth={0}
														flexDirection="row"
														backgroundColor={
															marked()
																? change
																	? theme.diff.highlight[change]
																	: theme.background.raised.high
																: change
																	? theme.diff.background[change]
																	: undefined
														}
														ref={(node) => {
															if (!row) return;
															const key = row.index * 2 + side();
															entry.cells.set(key, node);
															onCleanup(() => entry.cells.delete(key));
														}}
														onSizeChange={reveal}
													>
														<text
															flexShrink={0}
															bg={
																row?.index === lastIndex &&
																notes().some((note) => note.agent)
																	? theme.background.raised.max
																	: undefined
															}
															fg={
																change
																	? theme.diff.text[change]
																	: theme.text.muted
															}
														>
															{gutter()}
														</text>
														<text
															flexGrow={1}
															minWidth={0}
															wrapMode="char"
															fg={theme.text.base}
														>
															{row?.text.slice(1) || " "}
														</text>
													</box>
												);
											}}
										</For>
									</box>
								)}
							</For>
						);
						return (
							<box flexDirection="column" flexShrink={0}>
								<Show
									when={split()}
									fallback={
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
									}
								>
									{renderPairs(() => paired().slice(0, anchorPair() + 1))}
								</Show>
								<Show when={notes().length || part.trailing.length}>
									<box
										ref={(node) => {
											entry.notes = node;
											onCleanup(() => {
												if (entry.notes === node) entry.notes = undefined;
											});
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
										<For each={notes()}>
											{(note) => (
												<EditorChrome
													accent={
														note.agent
															? theme.text.feedback.warning.base
															: theme.text.feedback.success.base
													}
													surface={theme.background.raised.high}
													ref={(node) => {
														if (!note.agent && note === notes().at(-1))
															entry.latestDeveloperNote = node;
													}}
													padded
												>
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
														{note.range
															? `${describeAnchor(note.range.start)} → ${describeAnchor(note.range.end)} · `
															: ""}
														{note.text}
													</text>
												</EditorChrome>
											)}
										</For>
									</box>
								</Show>
								<Show
									when={
										anchorKey(part.rows[part.rows.length - 1].anchor) ===
											endpointKey() && editing()
									}
									keyed
								>
									{({ target, initialText }) => {
										const field = editorViewport(
											() => Math.min(3, editorBudget()),
											(fn) => scroll.afterLayout(fn),
										);
										return (
											<EditorChrome
												accent={theme.text.formfield.focused}
												ref={(node) => {
													entry.editor = node;
													reveal();
													onCleanup(() => {
														if (entry.editor === node) entry.editor = undefined;
													});
												}}
												surface={theme.background.raised.high}
												padded={editorBudget() >= field.rows() + 2}
											>
												<textarea
													ref={(node) => {
														editor = node;
														node.focus();
														field.measure(node);
														onCleanup(() => {
															if (editor === node) editor = undefined;
														});
													}}
													initialValue={initialText}
													placeholder={
														"range" in target
															? `${describeAnchor(target.range.start)} → ${describeAnchor(target.range.end)}`
															: `Comment · ${describeAnchor(target.anchor)}`
													}
													height={field.rows()}
													flexShrink={0}
													onSizeChange={() => {
														if (editor) field.measure(editor);
														reveal();
													}}
													onContentChange={() => {
														if (!editor?.focused) return;
														field.measure(editor);
														resumeFollowing();
													}}
													onCursorChange={() => {
														if (editor?.focused) resumeFollowing();
													}}
													wrapMode="word"
													textColor={theme.text.base}
													focusedTextColor={theme.text.base}
													backgroundColor={theme.background.raised.high}
													focusedBackgroundColor={theme.background.raised.high}
												/>
											</EditorChrome>
										);
									}}
								</Show>
								{/* An unequal replacement can leave old-only rows below the note anchor. */}
								<Show when={split()}>
									{renderPairs(() => paired().slice(anchorPair() + 1))}
								</Show>
							</box>
						);
					}}
				</For>
			</scrollbox>

			<box height={spacing()} flexShrink={0} />
			<Show when={warning() && recoveryHint()}>
				<text
					wrapMode="none"
					truncate
					flexShrink={0}
					fg={theme.text.feedback.warning.base}
				>
					{warning()}
				</text>
			</Show>
			<text
				wrapMode="none"
				truncate
				flexShrink={0}
				paddingLeft={1}
				fg={
					warning() || recoveryHint()
						? theme.text.feedback.warning.base
						: theme.text.base
				}
			>
				{recoveryHint() ||
					warning() ||
					(saving()
						? editing()
							? "Saving… · Esc leaves editor"
							: "Write pending · Esc closes diff"
						: editing()
							? "Enter saves · Esc cancels"
							: "↑/↓ select · PgUp/PgDn scroll · c comment")}
			</text>
		</box>
	);
}
