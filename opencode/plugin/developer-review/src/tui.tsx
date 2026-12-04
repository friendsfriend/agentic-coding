import { Plugin } from "@opencode/plugin/tui";
import type { Context } from "@opencode/plugin/tui/context";
import type {
	BoxRenderable,
	KeyEvent,
	MouseEvent,
	Renderable,
	ScrollBoxRenderable,
	TextareaRenderable,
	TextRenderable,
} from "@opentui/core";
import { CliRenderEvents, MouseButton } from "@opentui/core";
import { useRenderer, useTerminalDimensions } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	onCleanup,
	Show,
	untrack,
} from "solid-js";
import { GitTree, primaryClick } from "../../../tui-components/src/index";
import { EditorChrome, editorViewport } from "./editor-chrome";
import { FileDiff } from "./file-diff";
import { type ReviewFile, reviewFiles } from "./frozen-diff";
import {
	anchorKey,
	type Note,
	type RangeNote,
	type Review,
	rpc,
} from "./protocol";

function reviewColors(context: Context) {
	return {
		get text() {
			return context.theme.text.base;
		},
		get accent() {
			return context.theme.text.feedback.warning.base;
		},
		get added() {
			return context.theme.diff.text.added;
		},
		get removed() {
			return context.theme.diff.text.removed;
		},
	};
}

const agentGlyph = "●";
const developerGlyph = "✎";

const controls = [
	"summary",
	"feedback",
	"tree",
	"finish",
	"minimize",
	"restore",
] as const;
type Control = (typeof controls)[number];

// Let safe activation, rather than a press on a focusable ancestor, transfer
// focus. Otherwise a drag can take focus before the click is disarmed.
function reviewClick(activate: () => void) {
	const click = primaryClick(activate);
	return {
		...click,
		onMouseDown: (event: MouseEvent) => {
			click.onMouseDown(event);
			event.preventDefault();
		},
	};
}

function InlineReview(props: {
	context: Context;
	review: () => Review | null;
	files: () => ReviewFile[];
	enabled: () => boolean;
	register: (focus: (restore?: Control) => void) => void;
	draft: () => string;
	edit: (text: string) => void;
	open: (path: string) => void;
	finish: () => void;
}) {
	const colors = reviewColors(props.context);
	const feedbackCounts = createMemo(() => {
		const counts = new Map<string, { agent: number; developer: number }>();
		const add = (path: string, kind: "agent" | "developer") => {
			const count = counts.get(path) ?? { agent: 0, developer: 0 };
			count[kind]++;
			counts.set(path, count);
		};
		const review = props.review();
		for (const note of review?.annotations ?? [])
			add(note.anchor.path, "agent");
		for (const note of review?.comments ?? []) {
			const path = "range" in note ? note.range.start.path : note.anchor?.path;
			if (path !== undefined) add(path, "developer");
		}
		return counts;
	});
	const dimensions = useTerminalDimensions();
	const renderer = useRenderer();
	const [focusedNode, setFocusedNode] = createSignal(
		renderer.currentFocusedRenderable,
	);
	const [minimized, setMinimized] = createSignal(false);
	const [hoveredAction, setHoveredAction] = createSignal<Control>();
	createEffect(() => {
		if (!props.enabled()) setHoveredAction(undefined);
	});
	const [control, setControl] = createSignal<Control>();
	const nodes = new Map<Control, Renderable>();
	let viewport: ScrollBoxRenderable;
	let summary: ScrollBoxRenderable;
	let summaryText: TextRenderable;
	let editor: TextareaRenderable;
	let editorChrome: BoxRenderable;
	let treeField: Renderable;
	let previous: Renderable | null = null;
	const [summaryRows, setSummaryRows] = createSignal(1);
	const [treeRows, setTreeRows] = createSignal(1);
	const [legendRows, setLegendRows] = createSignal(1);
	const budget = () => Math.max(1, dimensions().height - 7);
	const summaryHeight = () => Math.min(5, budget(), summaryRows());
	const feedbackViewport = editorViewport(
		() => Math.min(3, budget()),
		(fn) => viewport.afterLayout(fn),
	);
	const editorPadding = () => budget() >= feedbackViewport.rows() + 2;
	const treeHeight = () =>
		props.files().length ? Math.max(1, Math.min(20, budget(), treeRows())) : 1;
	// Two labels (6 + 8 cells), a gap, and the two panel edge cells.
	const stackActions = () => dimensions().width < 17;
	const contentHeight = () =>
		2 + // Summary and Changes headings
		4 + // Blank rows before/after the editor and before/after the actions
		(stackActions() ? 2 : 1) +
		summaryHeight() +
		feedbackViewport.rows() +
		(editorPadding() ? 2 : 0) +
		treeHeight() +
		(props.files().length ? legendRows() : 0);
	const reviewHeight = () => Math.min(budget(), contentHeight());
	const heading = (name: Control) =>
		control() === name && ownsFocus() ? colors.accent : colors.text;
	const ownsFocus = () => {
		const active = focusedNode();
		return active != null && active === nodes.get(control() ?? "tree");
	};
	const reveal = (next: Control) => {
		if (minimized()) return;
		const target =
			next === "feedback"
				? editor
				: next === "tree"
					? treeField
					: next === "summary"
						? summary
						: nodes.get(next);
		if (target)
			viewport.afterLayout(() => {
				if (target.isDestroyed || control() !== next || !ownsFocus()) return;
				// With room for the whole frame, reveal it; otherwise favor input.
				const visible =
					next === "feedback" && editorChrome.height <= viewport.height
						? editorChrome
						: target;
				const top = visible.y - viewport.y;
				const bottom = top + visible.height;
				if (top < 0 || visible.height >= viewport.height)
					viewport.scrollBy(top);
				else if (bottom > viewport.height)
					viewport.scrollBy(bottom - viewport.height);
			});
	};
	const readFocus = (node: Renderable | null) => {
		if (node === editor && props.enabled()) {
			const prior = focusedNode();
			if (prior && !controls.some((name) => nodes.get(name) === prior))
				previous = prior;
			setControl("feedback");
			reveal("feedback");
		}
		setFocusedNode(node);
	};
	renderer.on(CliRenderEvents.FOCUSED_RENDERABLE, readFocus);
	onCleanup(() => renderer.off(CliRenderEvents.FOCUSED_RENDERABLE, readFocus));
	const focus = (next: Control, remember = true) => {
		if (!props.enabled()) return;
		if (remember && !ownsFocus()) previous = renderer.currentFocusedRenderable;
		setControl(next);
		nodes.get(next)?.focus();
		reveal(next);
	};
	let measurementPending = false;
	const measureLayout = () => {
		if (measurementPending) return;
		measurementPending = true;
		viewport.afterLayout(() => {
			measurementPending = false;
			if (viewport.isDestroyed || minimized()) return;
			const summaryLines = Math.max(1, summaryText.virtualLineCount);
			if (summaryLines !== summaryRows()) {
				setSummaryRows(summaryLines);
				// New heights can change scrollbar gutters and thus wrap widths.
				measureLayout();
			}
		});
	};
	createEffect(() => {
		props.review()?.summary;
		if (minimized()) return;
		dimensions();
		measureLayout();
	});
	createEffect(() => {
		const draft = props.draft();
		if (editor.plainText !== draft) editor.setText(draft);
		feedbackViewport.measure(editor);
		measureLayout();
	});
	const leave = () => {
		if (ownsFocus()) renderer.currentFocusedRenderable?.blur();
		setControl(undefined);
		if (previous && !previous.isDestroyed) previous.focus();
	};
	createEffect(() => {
		dimensions();
		reviewHeight();
		contentHeight();
		treeHeight();
		summaryHeight();
		if (!ownsFocus()) return;
		reveal(control() ?? "tree");
	});
	onCleanup(() => {
		if (ownsFocus()) leave();
	});
	props.register((restore) =>
		focus(
			minimized()
				? "restore"
				: (restore ?? (props.files().length ? "tree" : "feedback")),
			restore === undefined,
		),
	);
	const step = (direction: number) => {
		const next = controls[controls.indexOf(control() ?? "tree") + direction];
		if (!minimized() && next && next !== "restore") focus(next);
		else leave();
	};
	props.context.keymap.layer(() => ({
		mode: "global",
		priority: 100,
		enabled: props.enabled,
		commands: [
			{
				bind: "tab",
				run: () => {
					if (!ownsFocus()) return false;
					step(1);
				},
			},
			{
				bind: "shift+tab",
				run: () => {
					if (!ownsFocus()) return false;
					step(-1);
				},
			},
			{
				bind: "escape",
				run: () => {
					if (!ownsFocus()) return false;
					leave();
				},
			},
			{
				bind: "up",
				run: () => {
					if (!ownsFocus() || control() !== "summary") return false;
					summary.scrollBy(-1);
				},
			},
			{
				bind: "down",
				run: () => {
					if (!ownsFocus() || control() !== "summary") return false;
					summary.scrollBy(1);
				},
			},
		],
	}));
	const section = (name: "summary" | "tree") => ({
		ref: (node: BoxRenderable) => {
			nodes.set(name, node);
		},
		focusable: true,
		flexDirection: "column" as const,
		flexShrink: 0,
		backgroundColor: props.context.theme.background.raised.base,
		paddingX: 1,
		onMouseDown: (event: MouseEvent) => {
			// The editor needs the renderer's native focus and caret placement.
			// The navigation panels transfer focus only through safe activation.
			if (!props.enabled() || event.target !== editor) event.preventDefault();
		},
	});
	const toggle = (value: boolean) => {
		if (ownsFocus()) leave();
		setHoveredAction(undefined);
		setMinimized(value);
	};
	let endingFinishDrag: symbol | undefined;
	const action = (
		name: "finish" | "minimize" | "restore",
		label: string,
		activate: () => void,
	) => (
		// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI box is a focusable terminal control.
		// biome-ignore lint/a11y/useKeyWithMouseEvents: Renderer focus already supplies a distinct keyboard cue.
		<box
			ref={(node) => {
				nodes.set(name, node);
				if (name === "finish") {
					const suppressPairedUp = () => {
						const marker = Symbol();

						endingFinishDrag = marker;
						queueMicrotask(() => {
							if (endingFinishDrag === marker) endingFinishDrag = undefined;
						});
					};
					// A captured up follows drag-end, even on capture loss. A
					// second, hit-tested up can follow drop on the release target.
					node.onMouseDragEnd = suppressPairedUp;
					node.onMouseDrop = suppressPairedUp;
				}
				node.onKeyDown = (key: KeyEvent) => {
					if (
						key.defaultPrevented ||
						(key.name !== "return" && key.name !== "kpenter") ||
						key.ctrl ||
						key.meta ||
						key.shift ||
						key.option ||
						key.super ||
						key.hyper ||
						!props.enabled() ||
						renderer.currentFocusedRenderable !== node
					)
						return;
					key.preventDefault();
					activate();
				};
			}}
			focusable
			flexShrink={0}
			onMouseOver={() => {
				if (props.enabled() && minimized() === (name === "restore"))
					setHoveredAction(name);
			}}
			onMouseOut={() => {
				if (hoveredAction() === name) setHoveredAction(undefined);
			}}
			onMouseDown={(event) => {
				const pressed =
					!event.defaultPrevented && event.button === MouseButton.LEFT;
				event.preventDefault();
				if (name !== "finish" && pressed && props.enabled()) activate();
			}}
			onMouseUp={
				name === "finish"
					? (event) => {
							// Consume the pair before any guards so another event in the
							// same input batch is not suppressed.
							if (endingFinishDrag !== undefined) {
								endingFinishDrag = undefined;
								return;
							}
							const node = nodes.get(name);

							// Drag capture can send an up here even when the pointer is elsewhere.
							if (
								!node?.visible ||
								!props.enabled() ||
								event.defaultPrevented ||
								event.button !== MouseButton.LEFT ||
								event.isDragging ||
								event.x < node.x ||
								event.x >= node.x + node.width ||
								event.y < node.y ||
								event.y >= node.y + node.height
							)
								return;
							event.stopPropagation();
							activate();
						}
					: undefined
			}
		>
			{/* A normal press on Finish should not start text selection. */}
			<text
				fg={
					control() === name && ownsFocus()
						? colors.accent
						: props.enabled() && hoveredAction() === name
							? colors.text
							: props.context.theme.text.muted
				}
				selectable={name !== "finish"}
			>
				{label}
			</text>
		</box>
	);

	// Keep the editor and tree mounted so their selection and expansion survive.
	const expanded = (
		<scrollbox
			visible={!minimized()}
			ref={(node) => {
				viewport = node;
			}}
			flexShrink={0}
			height={minimized() ? 0 : reviewHeight()}
			focusable={false}
		>
			<box {...section("summary")}>
				<text
					fg={heading("summary")}
					wrapMode="none"
					truncate
					{...reviewClick(() => focus("summary"))}
				>
					<b>Summary</b>
				</text>
				<scrollbox
					ref={(node) => {
						summary = node;
					}}
					height={summaryHeight()}
					focusable={false}
					{...reviewClick(() => focus("summary"))}
				>
					<text
						fg={colors.text}
						wrapMode="word"
						flexShrink={0}
						ref={(node) => {
							summaryText = node;
						}}
						height={summaryRows()}
						onSizeChange={measureLayout}
					>
						{props.review()?.summary}
					</text>
				</scrollbox>
				<box height={1} flexShrink={0} />
				<EditorChrome
					ref={(node) => {
						editorChrome = node;
					}}
					accent={props.context.theme.text.feedback.info.base}
					surface={props.context.theme.background.raised.high}
					padded={editorPadding()}
				>
					<textarea
						ref={(node) => {
							editor = node;
							nodes.set("feedback", node);
						}}
						initialValue={untrack(props.draft)}
						placeholder="Optional feedback"
						wrapMode="word"
						height={feedbackViewport.rows()}
						flexShrink={0}
						textColor={colors.text}
						focusedTextColor={colors.text}
						backgroundColor={props.context.theme.background.raised.high}
						focusedBackgroundColor={props.context.theme.background.raised.high}
						onSizeChange={() => {
							feedbackViewport.measure(editor);
							measureLayout();
						}}
						onMouseDown={(event) => {
							// Focus explicitly on primary press instead of relying on renderer autofocus.
							if (
								event.button === 0 &&
								!event.isDragging &&
								!event.defaultPrevented
							)
								focus("feedback");
						}}
						onContentChange={() => {
							feedbackViewport.measure(editor);
							if (
								props.enabled() &&
								editor === renderer.currentFocusedRenderable
							)
								props.edit(editor.plainText);
						}}
					/>
				</EditorChrome>
				<box height={1} flexShrink={0} />
			</box>
			<box {...section("tree")}>
				<text
					fg={heading("tree")}
					wrapMode="none"
					truncate
					{...reviewClick(() => focus("tree"))}
				>
					<b>Changes</b> · {props.files().length} files
				</text>
				<Show
					when={props.files().length}
					fallback={
						<text
							ref={(node) => {
								treeField = node;
							}}
							wrapMode="none"
							truncate
						>
							No checkout changes
						</text>
					}
				>
					<box flexDirection="column" flexShrink={0}>
						<box
							flexDirection="column"
							flexShrink={0}
							onSizeChange={function (this: BoxRenderable) {
								setLegendRows(this.height);
							}}
						>
							<text
								selectable={false}
								fg={props.context.theme.text.muted}
								wrapMode="word"
								flexShrink={0}
							>
								{`${agentGlyph} Agent notes · ${developerGlyph} Developer comments · A Added · D Deleted · T Type changed · M Modified vs. frozen baseline`}
							</text>
						</box>
						<box
							ref={(value) => {
								treeField = value;
							}}
							flexShrink={0}
							height={treeHeight()}
						>
							<GitTree
								files={props.files()}
								onVisibleCountChange={setTreeRows}
								colors={colors}
								presentation={{
									fileDecoration: (path) => {
										const count = feedbackCounts().get(path);
										if (!count) return;
										return [
											count.agent ? `${agentGlyph}${count.agent}` : "",
											count.developer
												? `${developerGlyph}${count.developer}`
												: "",
										]
											.filter(Boolean)
											.join(" ");
									},
									get labelColor() {
										return props.context.theme.text.muted;
									},
									get hoverColor() {
										return props.enabled() && !minimized()
											? colors.text
											: undefined;
									},
									get markerColor() {
										return colors.accent;
									},
									get markerBackground() {
										return props.context.theme.background.raised.high;
									},
									get selectionBackground() {
										return (
											props.context.theme.background.selection ??
											props.context.theme.background.raised.max
										);
									},
								}}
								keyboard={{
									get focused() {
										return (
											props.enabled() && control() === "tree" && ownsFocus()
										);
									},
									get height() {
										return treeHeight();
									},
								}}
								onFileSelect={({ path }) => {
									if (props.enabled()) {
										focus("tree");
										props.open(path);
									}
								}}
							/>
						</box>
					</box>
				</Show>
			</box>
			<box height={1} flexShrink={0} />
			<box
				flexDirection={stackActions() ? "column" : "row"}
				alignItems="flex-start"
				justifyContent="space-between"
				flexShrink={0}
				paddingX={1}
				columnGap={1}
				backgroundColor={props.context.theme.background.raised.base}
			>
				{action("finish", "Finish", props.finish)}
				{action("minimize", "Minimize", () => toggle(true))}
			</box>
			<box height={1} flexShrink={0} />
		</scrollbox>
	);
	return (
		<>
			{expanded}
			<Show when={minimized()}>
				<box
					flexDirection="row"
					justifyContent="flex-end"
					flexShrink={0}
					paddingX={1}
				>
					{action("restore", "Review", () => toggle(false))}
				</box>
			</Show>
		</>
	);
}

function ComposerReview(props: { context: Context; sessionID: string }) {
	const { context } = props;
	const client = context.client.rpc(rpc);
	const [review, setReview] = createSignal<Review | null>(null);
	const [actionOwner, setActionOwner] = createSignal<Review["id"]>();
	const busy = () =>
		actionOwner() !== undefined && actionOwner() === review()?.id;
	const [error, setError] = createSignal<string>();
	// An empty refresh can mean a temporary location lookup failure, not that
	// the review ended. Keep drafts keyed by identity until explicitly cleared.
	const [drafts, setDrafts] = createSignal(new Map<string, string>());
	const storeDraft = (id: string, text: string) =>
		setDrafts((previous) => {
			const next = new Map(previous);
			if (text) next.set(id, text);
			else next.delete(id);
			return next;
		});
	const [diff, setDiff] = createSignal<{ path: string }>();
	const files = createMemo(() => {
		const target = review();
		return target ? reviewFiles(target) : [];
	});
	let request: AbortController | undefined;
	let mounted = true;
	let scopeEpoch = 0;
	const location = () =>
		context.data.session.get(props.sessionID)?.location ?? context.location;
	const directory = createMemo(() => location()?.directory);
	const read = async () => {
		request?.abort();
		const controller = new AbortController();
		request = controller;
		try {
			const next = await client.pending(
				{ sessionID: props.sessionID },
				{ location: location(), signal: controller.signal },
			);
			if (!controller.signal.aborted) {
				setReview(next);
				setError(undefined);
			}
		} catch {
			if (!controller.signal.aborted)
				setError("Review unavailable. Use Refresh developer review to retry.");
		}
	};
	createEffect(() => {
		const sessionID = props.sessionID;
		const mountedDirectory = directory();
		scopeEpoch++;
		setReview(null);
		const unlisten = context.data.listen(({ details: event }) => {
			if (
				event.type === "server.connected" ||
				(event.type === `rpc.${rpc.id}.changed` &&
					event.location?.directory === mountedDirectory &&
					"sessionID" in event.data &&
					event.data.sessionID === sessionID)
			)
				void read();
		});
		void read();
		onCleanup(() => {
			request?.abort();
			unlisten();
		});
	});
	onCleanup(() => {
		mounted = false;
	});
	const dialog = context.ui.dialog;
	let focusReview: ((restore?: Control) => void) | undefined;
	const isCurrent = (target: Review) => mounted && review()?.id === target.id;
	const finish = () => {
		const target = review();
		if (!target || !isCurrent(target) || busy()) return;
		const sessionID = props.sessionID;
		const loc = location();
		const epoch = scopeEpoch;
		const current = () =>
			isCurrent(target) &&
			scopeEpoch === epoch &&
			props.sessionID === sessionID &&
			directory() === loc?.directory;
		const run = async (
			action: () => Promise<{ error?: string } | undefined>,
		) => {
			if (!current() || busy()) return;
			setActionOwner(target.id);
			try {
				const response = await action();
				if (response?.error) throw new Error(response.error);
				if (response !== undefined) storeDraft(target.id, "");
			} catch (error) {
				if (current())
					context.ui.toast.show({
						title: "Developer review",
						message:
							error instanceof Error ? error.message : "Review action failed.",
						variant: "error",
					});
			} finally {
				// Settling an RPC may refresh the inline state, but it no longer
				// owns focus or the dialog once the user has left the action.
				if (current()) await read();
				if (mounted && actionOwner() === target.id) setActionOwner(undefined);
			}
		};
		const identity = { sessionID, reviewID: target.id };
		const confirmedDraft = drafts().get(target.id) ?? "";
		void run(async () => {
			const confirmed = await dialog.confirm({
				title: "Finish developer review?",
				message:
					"Finish submits the current general feedback and saved line comments. With no developer feedback, the review is accepted.",
				label: { confirm: "Finish", cancel: "Keep reviewing" },
			});
			if (confirmed && current())
				return confirmedDraft.trim()
					? client.finishWithDraft(
							{ ...identity, draft: confirmedDraft },
							{ location: loc },
						)
					: client.finish(identity, { location: loc });
		});
	};
	const openDiff = (path: string) => {
		const target = review();
		const frozenFiles = files();
		const index = frozenFiles.findIndex((entry) => entry.path === path);
		const file = frozenFiles[index];
		if (!target || !file || busy() || diff()) return;
		const token = { path };
		setDiff(token);
		const sessionID = props.sessionID;
		const dir = directory();
		const epoch = scopeEpoch;
		const current = () =>
			isCurrent(target) &&
			scopeEpoch === epoch &&
			sessionID === props.sessionID &&
			dir === directory() &&
			diff() === token;
		dialog.show(
			() => (
				<Show
					when={current()}
					fallback={<text>This review is no longer pending.</text>}
				>
					<FileDiff
						context={context}
						file={file}
						annotations={target.annotations}
						comments={review()?.comments ?? target.comments}
						current={current}
						comment={async (comment: Note | RangeNote) => {
							if (!current() || busy())
								throw new Error("Review is no longer available for editing.");
							const before = review()?.comments ?? [];
							const identity = { sessionID, reviewID: target.id };
							const options = { location: location() };
							setActionOwner(target.id);
							try {
								const reply =
									"range" in comment
										? await client.commentRange(
												{ ...identity, comment },
												options,
											)
										: await client.comment({ ...identity, comment }, options);
								if (reply.error) throw new Error(reply.error);
								if (!current()) return;
								const same = (note: Note | RangeNote) =>
									note.text === comment.text &&
									("range" in comment
										? "range" in note &&
											anchorKey(note.range.start) ===
												anchorKey(comment.range.start) &&
											anchorKey(note.range.end) === anchorKey(comment.range.end)
										: !("range" in note) &&
											!!note.anchor &&
											!!comment.anchor &&
											anchorKey(note.anchor) === anchorKey(comment.anchor));
								setReview((pending) =>
									pending?.id === target.id &&
									pending.comments.filter(same).length <=
										before.filter(same).length
										? { ...pending, comments: [...pending.comments, comment] }
										: pending,
								);
								void read();
							} finally {
								if (mounted && actionOwner() === target.id)
									setActionOwner(undefined);
							}
						}}
					/>
				</Show>
			),
			() => {
				if (diff() !== token) return;
				const restore = current();
				setDiff(undefined);
				if (restore && !busy()) focusReview?.("tree");
			},
		);
		// The host's default quarter-screen top inset can clip our footer.
		dialog.set({ size: "large", centered: true });
	};
	context.keymap.layer(() => ({
		commands: [
			{
				id: "developer-review.open",
				title: "Focus developer review",
				palette: true,
				enabled: () => review() !== null && !busy(),
				run: () => focusReview?.(),
			},
			{
				id: "developer-review.refresh",
				title: "Refresh developer review",
				palette: true,
				run: async () => {
					await read();
					const message = error();
					if (mounted && message)
						context.ui.toast.show({
							title: "Developer review",
							message,
							variant: "warning",
						});
				},
			},
		],
	}));
	return (
		<Show when={review()?.id} keyed>
			{(target) => (
				<InlineReview
					context={context}
					review={() => review()}
					files={files}
					enabled={() => !busy() && !diff()}
					register={(focus) => {
						focusReview = focus;
					}}
					draft={() => drafts().get(target) ?? ""}
					edit={(value) => storeDraft(target, value)}
					open={openDiff}
					finish={finish}
				/>
			)}
		</Show>
	);
}

export default Plugin.define({
	id: "developer-review",
	setup: (context) =>
		context.ui.slot({
			append: "session.composer.top",
			render: (slot) => (
				<ComposerReview context={context} sessionID={slot.sessionID} />
			),
		}),
});
