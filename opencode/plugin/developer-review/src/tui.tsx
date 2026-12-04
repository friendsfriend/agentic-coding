import { Plugin } from "@opencode/plugin/tui";
import type { Context } from "@opencode/plugin/tui/context";
import type {
	BoxRenderable,
	MouseEvent,
	Renderable,
	ScrollBoxRenderable,
} from "@opentui/core";
import { CliRenderEvents } from "@opentui/core";
import { useRenderer, useTerminalDimensions } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	onCleanup,
	Show,
} from "solid-js";
import {
	ActionFooter,
	CommentInput,
	GitTree,
	NativeDiff,
	primaryClick,
} from "../../../tui-components/src/index";
import {
	type Anchor,
	diffRows,
	type Review,
	rpc,
	splitPatchBlocks,
} from "./protocol";

function reviewFiles(review: Review) {
	return review.files.map(({ path, patch }) => {
		let additions = 0;
		let deletions = 0;
		let created = false;
		let deleted = false;
		const targets: { anchor: Anchor; text: string }[] = [];
		const blocks = splitPatchBlocks(patch).map((block) => {
			const rows = diffRows(path, block);
			const firstHunk = rows.findIndex((row) => row.header);
			for (const { text } of firstHunk < 0 ? rows : rows.slice(0, firstHunk)) {
				if (text.startsWith("new file mode ")) created = true;
				if (text.startsWith("deleted file mode ")) deleted = true;
			}
			const byHunk = new Map<number, string[]>();
			for (const { anchor, hunk, text } of rows) {
				if (!anchor) continue;
				if (anchor.oldLine === undefined) additions++;
				if (anchor.newLine === undefined) deletions++;
				targets.push({ anchor, text });
				for (const cue of review.annotations) {
					if (
						cue.anchor.path === path &&
						anchor.oldLine === cue.anchor.oldLine &&
						anchor.newLine === cue.anchor.newLine
					)
						byHunk.set(hunk, [...(byHunk.get(hunk) ?? []), cue.text]);
				}
			}
			return {
				patch: firstHunk < 0 ? "" : block,
				metadata:
					firstHunk < 0
						? block.trimEnd()
						: rows
								.slice(0, firstHunk)
								.filter(({ text }) =>
									/^(?:old mode|new mode|new file mode|deleted file mode) /.test(
										text,
									),
								)
								.map(({ text }) => text)
								.join("\n"),
				hunks: [...byHunk].map(([index, notes]) => ({
					index,
					text: notes.join(" · "),
				})),
			};
		});
		return {
			path,
			patch,
			blocks,
			targets,
			additions,
			deletions,
			marker: blocks.some((block) => block.hunks.length) ? "◆" : undefined,
			indicator: created ? (deleted ? "T" : "A") : deleted ? "D" : "M",
		};
	});
}

type ReviewFile = ReturnType<typeof reviewFiles>[number];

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

function FileDiff(props: {
	context: Context;
	file: ReviewFile;
	current: () => boolean;
	comment: (anchor: Anchor) => void;
}) {
	const colors = reviewColors(props.context);
	const [targeting, setTargeting] = createSignal(false);
	const dimensions = useTerminalDimensions();
	props.context.keymap.layer(() => ({
		mode: "global",
		priority: 100,
		enabled: props.current,
		commands: [
			{
				bind: "tab",
				run: () => {
					if (props.file.targets.length) setTargeting(!targeting());
				},
			},
		],
	}));
	return (
		<box
			flexDirection="column"
			height={Math.max(4, Math.min(30, dimensions().height - 6))}
		>
			<text fg={colors.accent} wrapMode="none" truncate>
				{props.file.path}
			</text>
			<text wrapMode="none" truncate>
				{targeting()
					? "Choose line · Enter comments"
					: "Frozen diff · ↑/↓ or PgUp/PgDn scroll"}
				{props.file.targets.length ? " · Tab switches focus" : ""}
			</text>
			<NativeDiff
				patch={props.file.patch}
				blocks={props.file.blocks.map(({ patch, metadata, hunks }) => ({
					patch,
					metadata,
					cues: hunks.length ? { color: colors.accent, hunks } : undefined,
				}))}
				colors={colors}
				keyboard={{
					get focused() {
						return props.current() && !targeting();
					},
				}}
				targets={{
					labels: props.file.targets.map(
						({ anchor, text }) =>
							`Old ${anchor.oldLine ?? "–"} / new ${anchor.newLine ?? "–"}  ${text}`,
					),
					get focused() {
						return props.current() && targeting();
					},
					onTarget: (index) => {
						const target = props.file.targets[index];
						if (props.current() && targeting() && target)
							props.comment(target.anchor);
					},
				}}
			/>
		</box>
	);
}

const controls = ["summary", "feedback", "tree", "finish"] as const;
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
	const dimensions = useTerminalDimensions();
	const renderer = useRenderer();
	const [focusedNode, setFocusedNode] = createSignal(
		renderer.currentFocusedRenderable,
	);
	const readFocus = (node: Renderable | null) => setFocusedNode(node);
	renderer.on(CliRenderEvents.FOCUSED_RENDERABLE, readFocus);
	onCleanup(() => renderer.off(CliRenderEvents.FOCUSED_RENDERABLE, readFocus));
	const [control, setControl] = createSignal<Control>();
	const nodes = new Map<Control, BoxRenderable>();
	let viewport: ScrollBoxRenderable;
	let summary: ScrollBoxRenderable;
	let feedbackField: BoxRenderable;
	let feedbackInput: BoxRenderable;
	let treeField: BoxRenderable | undefined;
	let previous: Renderable | null = null;
	const compact = () => dimensions().height < 30;
	const reviewHeight = () =>
		Math.max(
			1,
			Math.min(
				24,
				dimensions().height - 7,
				Math.floor(dimensions().height * 0.65),
			),
		);
	const treeHeight = () =>
		Math.max(1, Math.min(reviewHeight() - 1, compact() ? 3 : 7));
	const compactFeedbackLabel = () => {
		// Leave room for panel padding, the scrollbar, and the input's cursor.
		const innerWidth = dimensions().width - 3;
		if (innerWidth >= 25) return "General feedback:";
		if (innerWidth >= 17) return "Feedback:";
		if (innerWidth >= 10) return "Draft:";
		return innerWidth >= 4 ? "F:" : undefined;
	};
	const heading = (name: Control) =>
		control() === name && ownsFocus() ? colors.accent : colors.text;
	const ownsFocus = () => {
		const node = nodes.get(control() ?? "tree");
		for (let active = focusedNode(); active; active = active.parent) {
			if (active === node) return true;
		}
		return false;
	};
	const focus = (next: Control, remember = true) => {
		if (!props.enabled()) return;
		if (remember && !ownsFocus()) previous = renderer.currentFocusedRenderable;
		setControl(next);
		const node = nodes.get(next);
		if (next === "feedback") feedbackInput.getChildren()[0]?.focus();
		else node?.focus();
		const target =
			next === "feedback"
				? feedbackField
				: next === "tree"
					? (treeField ?? node)
					: next === "summary"
						? summary
						: node;
		// Keep the full inner tree viewport visible so its own scrolling can
		// reveal any selected row. For feedback, reveal the control itself.
		if (target)
			viewport.afterLayout(() => {
				if (target.isDestroyed || control() !== next) return;
				const top = target.y - viewport.y;
				const bottom = top + target.height;
				if (top < 0) viewport.scrollBy(top);
				else if (target.height > reviewHeight()) viewport.scrollBy(top);
				else if (bottom > reviewHeight())
					viewport.scrollBy(bottom - reviewHeight());
			});
	};
	const leave = () => {
		if (ownsFocus()) renderer.currentFocusedRenderable?.blur();
		setControl(undefined);
		if (previous && !previous.isDestroyed) previous.focus();
	};
	onCleanup(() => {
		if (ownsFocus()) leave();
	});
	props.register((restore) =>
		focus(
			restore ?? (props.files().length ? "tree" : "feedback"),
			restore === undefined,
		),
	);
	const step = (direction: number) => {
		const next = controls[controls.indexOf(control() ?? "tree") + direction];
		if (next) focus(next);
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
				bind: "return",
				run: () => {
					if (!ownsFocus() || control() !== "finish") return false;
					props.finish();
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
	const section = (name: Control) => ({
		ref: (node: BoxRenderable) => {
			nodes.set(name, node);
		},
		focusable: true,
		flexDirection: "column" as const,
		flexShrink: 0,
		backgroundColor: props.context.theme.background.raised.base,
		paddingX: 1,
		onMouseDown: (event: MouseEvent) => event.preventDefault(),
	});
	return (
		<scrollbox
			ref={(node) => {
				viewport = node;
			}}
			flexShrink={0}
			height={reviewHeight()}
			focusable={false}
			contentOptions={{ gap: compact() ? 0 : 1 }}
		>
			<box {...section("summary")} height={compact() ? 4 : 5}>
				<text
					fg={heading("summary")}
					wrapMode="none"
					truncate
					{...reviewClick(() => focus("summary"))}
				>
					<b>Implementation summary</b> · {props.review()?.scope}
				</text>
				<scrollbox
					ref={(node) => {
						summary = node;
					}}
					height={compact() ? 1 : 2}
					focusable={false}
					{...reviewClick(() => focus("summary"))}
				>
					<text fg={colors.text} wrapMode="word">
						{props.review()?.summary}
					</text>
				</scrollbox>
				<Show when={reviewHeight() > 1}>
					<text
						fg={heading("feedback")}
						wrapMode="none"
						truncate
						{...reviewClick(() => focus("feedback"))}
					>
						<b>General feedback</b> · {props.review()?.comments.length} saved
						comments
					</text>
				</Show>
				<box
					ref={(node) => {
						feedbackField = node;
						nodes.set("feedback", node);
					}}
					flexDirection="row"
					{...reviewClick(() => focus("feedback"))}
				>
					<Show when={reviewHeight() === 1 && compactFeedbackLabel()}>
						{(label) => (
							<text fg={heading("feedback")} flexShrink={0} wrapMode="none">
								<b>{label()}</b>{" "}
							</text>
						)}
					</Show>
					<box
						ref={(node) => {
							feedbackInput = node;
						}}
						flexGrow={1}
						flexBasis={0}
						minWidth={0}
					>
						<CommentInput
							draft={props.draft()}
							colors={colors}
							focused={control() === "feedback" && props.enabled()}
							onEdit={(value) => {
								if (props.enabled() && ownsFocus()) props.edit(value);
							}}
							onSubmit={() => focus("finish")}
							placeholder="Optional feedback, submitted with Finish"
						/>
					</box>
				</box>
			</box>
			<box {...section("tree")} height={1 + treeHeight()}>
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
					fallback={<text>No checkout changes</text>}
				>
					<box
						ref={(value) => {
							treeField = value;
							onCleanup(() => {
								treeField = undefined;
							});
						}}
						flexShrink={0}
						height={treeHeight()}
					>
						<GitTree
							files={props.files()}
							colors={colors}
							presentation={{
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
									return props.enabled() && control() === "tree" && ownsFocus();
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
				</Show>
			</box>
			<box
				flexShrink={0}
				paddingX={1}
				ref={(node) => {
					nodes.set("finish", node);
				}}
				focusable
				{...reviewClick(() => {
					if (props.enabled()) {
						focus("finish");
						props.finish();
					}
				})}
			>
				<ActionFooter
					actions={[
						{
							id: "finish",
							label: "Finish",
							variant: "primary",
							...(control() === "finish" && ownsFocus()
								? { shortcut: "Enter" }
								: {}),
						},
					]}
					colors={colors}
				/>
			</box>
		</scrollbox>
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
	const act = (kind: "finish" | "comment", anchor?: Anchor) => {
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
				if (kind === "finish" && response !== undefined)
					storeDraft(target.id, "");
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
		if (anchor) {
			void run(async () => {
				dialog.clear();
				const text = await dialog.prompt({
					title: `Comment: ${anchor.path} (old ${anchor.oldLine ?? "–"}, new ${anchor.newLine ?? "–"})`,
					description: "Add actionable feedback. Maximum 1,000 characters.",
				});
				if (text?.trim() && current())
					return client.comment(
						{ ...identity, comment: { text, anchor } },
						{ location: loc },
					);
			});
		} else {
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
		}
	};
	const openDiff = (path: string) => {
		const target = review();
		const file = files().find((entry) => entry.path === path);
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
						current={current}
						comment={(anchor) => {
							if (current()) act("comment", anchor);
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
		dialog.set({ size: "large" });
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
					finish={() => act("finish")}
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
