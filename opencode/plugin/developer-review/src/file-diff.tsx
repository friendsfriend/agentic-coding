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
import { EditorChrome } from "./editor-chrome";
import {
	describeAnchor,
	prepareDiff,
	type ReviewFile,
	type Segment,
} from "./frozen-diff";
import {
	type Anchor,
	anchorKey,
	type Note,
	type Range,
	type RangeNote,
	type Review,
} from "./protocol";

type MountedSegment = {
	body?: DiffRenderable;
	notes?: BoxRenderable;
	latestDeveloperNote?: BoxRenderable;
};

export function FileDiff(props: {
	context: Context;
	file: ReviewFile;
	annotations: Review["annotations"];
	comments: Review["comments"];
	current: () => boolean;
	comment: (note: Note | RangeNote) => Promise<void>;
}) {
	const model = createMemo(() =>
		prepareDiff(props.file, {
			annotations: props.annotations,
			comments: props.comments,
		}),
	);
	const dimensions = useTerminalDimensions();
	const renderer = useRenderer();
	const theme = props.context.theme;
	const [selected, select] = createSignal(0);
	type Target = { anchor: Anchor } | { range: Range };
	const [editing, edit] = createSignal<{
		target: Target;
		initialText?: string;
	}>();
	const [recovery, setRecovery] = createSignal<
		{
			target: Target;
			text: string;
			error: string;
		}[]
	>([]);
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
	const mounted = new Map<Segment, MountedSegment>();
	let root: BoxRenderable;
	let scroll: ScrollBoxRenderable;
	let follow = true;
	let revealSaved = false;
	let queued = false;
	const rowPosition = () => {
		const target = model().targets[selected()];
		if (!target) return;
		const entry = mounted.get(target.segment);
		const note =
			revealSaved && target.line === target.segment.rows.length - 1
				? entry?.latestDeveloperNote
				: undefined;
		if (note) return { top: note.y, bottom: note.y + note.height };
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
		for (const [segment, { body }] of mounted) {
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
						setWarning("");
						edit({ target: rejected.target, initialText: rejected.text });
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
	const spacing = () => (height() >= 8 ? 1 : 0);
	// Fit the header, footer, diff viewport and existing separators before padding.
	const editorPadding = () =>
		height() >= 6 + 4 * spacing() + (warning() && recoveryHint() ? 1 : 0);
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
			<box flexDirection="row" flexShrink={0} gap={1}>
				<text
					wrapMode="none"
					truncate
					minWidth={0}
					flexShrink={1}
					fg={theme.text.base}
				>
					{props.file.path}
				</text>
				<text wrapMode="none" flexShrink={0} fg={theme.diff.text.added}>
					+{props.file.additions}
				</text>
				<text wrapMode="none" flexShrink={0} fg={theme.diff.text.removed}>
					-{props.file.deletions}
				</text>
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
			>
				<For each={model().parts}>
					{(part) => {
						if (part.kind === "landmark")
							return (
								<text wrapMode="char" flexShrink={0} fg={theme.text.muted}>
									{part.text || " "}
								</text>
							);
						const entry: MountedSegment = {};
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
						createEffect((last: Set<number> | undefined) => {
							const active = activeLine();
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
												<EditorChrome
													accent={theme.text.feedback.warning.base}
													surface={theme.background.raised.high}
													ref={(node) => {
														if (!note.agent && note === notes.at(-1))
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
							</box>
						);
					}}
				</For>
			</scrollbox>
			<Show when={editing()} keyed>
				{({ target, initialText }) => (
					<EditorChrome
						accent={theme.text.feedback.warning.base}
						surface={theme.background.raised.high}
						padded={editorPadding()}
					>
						<textarea
							ref={(node) => {
								editor = node;
								node.focus();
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
							height={1}
							wrapMode="word"
							textColor={theme.text.base}
							focusedTextColor={theme.text.base}
							backgroundColor={theme.background.raised.high}
							focusedBackgroundColor={theme.background.raised.high}
						/>
					</EditorChrome>
				)}
			</Show>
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
