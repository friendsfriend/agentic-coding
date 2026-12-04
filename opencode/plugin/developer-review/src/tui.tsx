import { Plugin } from "@opencode/plugin/tui";
import type { Context } from "@opencode/plugin/tui/context";
import { useTerminalDimensions } from "@opentui/solid";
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

const panes = ["tree", "target", "diff", "feedback", "finish"] as const;
type Pane = (typeof panes)[number];

function ReviewDialog(props: {
	context: Context;
	review: Review;
	current: () => boolean;
	draft: () => string;
	edit: (text: string) => void;
	selected: () => string | undefined;
	select: (path: string) => void;
	initialPane: Pane;
	comment: (anchor: Anchor) => void;
	finish: () => void;
}) {
	const { context } = props;
	const dimensions = useTerminalDimensions();
	const compact = () => dimensions().height < 26;
	const [pane, setPane] = createSignal<Pane>(props.initialPane);
	const files = props.review.files.map(({ path, patch }) => {
		let additions = 0;
		let deletions = 0;
		const targets: { anchor: Anchor; text: string }[] = [];
		const blocks = splitPatchBlocks(patch).map((block) => {
			const rows = diffRows(path, block);
			const firstHunk = rows.findIndex((row) => row.header);
			const byHunk = new Map<number, string[]>();
			for (const { anchor, hunk, text } of rows) {
				if (!anchor) continue;
				if (anchor.oldLine === undefined) additions++;
				if (anchor.newLine === undefined) deletions++;
				targets.push({ anchor, text });
				for (const cue of props.review.annotations) {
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
		};
	});
	const file = createMemo(
		() => files.find((value) => value.path === props.selected()) ?? files[0],
	);
	const colors = {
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
	const step = (direction: number) => {
		const available = panes.filter(
			(value) =>
				value === "feedback" ||
				value === "finish" ||
				(value === "diff" && file()) ||
				(value === "tree" ? files.length : file()?.targets.length),
		);
		setPane(
			available[
				(available.indexOf(pane()) + direction + available.length) %
					available.length
			],
		);
	};
	context.keymap.layer(() => ({
		mode: "global",
		priority: 100,
		enabled: props.current,
		commands: [
			{ bind: "tab", run: () => step(1) },
			{ bind: "shift+tab", run: () => step(-1) },
		],
	}));
	context.keymap.layer(() => ({
		mode: "global",
		priority: 100,
		enabled: () => props.current() && pane() === "finish",
		commands: [{ bind: "return", run: props.finish }],
	}));
	return (
		<box
			flexDirection="column"
			paddingX={1}
			paddingY={compact() ? 0 : 1}
			gap={1}
		>
			<box flexDirection="column">
				<text fg={colors.accent}>
					Implementation summary · {props.review.scope}
				</text>
				<scrollbox height={2} focusable={false}>
					<text wrapMode="word">{props.review.summary}</text>
				</scrollbox>
			</box>
			<box
				flexDirection="column"
				height={Math.max(
					9,
					Math.min(24, dimensions().height - (compact() ? 10 : 14)),
				)}
			>
				<text fg={colors.accent} flexShrink={0}>
					Changes · Tab moves focus ({pane()})
					{pane() === "diff" ? " · ↑/↓ or PgUp/PgDn scroll" : ""}
				</text>
				<Show when={files.length} fallback={<text>No checkout changes</text>}>
					<GitTree
						files={files}
						colors={colors}
						keyboard={{
							focused: props.current() && pane() === "tree",
							height: 3,
						}}
						onFileSelect={(entry) => {
							props.select(entry.path);
							setPane("tree");
						}}
					/>
					<Show when={file()} keyed>
						{(active) => (
							<>
								<text wrapMode="none">{active.path}</text>
								<NativeDiff
									patch={active.patch}
									blocks={active.blocks.map(({ patch, metadata, hunks }) => ({
										patch,
										metadata,
										cues: hunks.length
											? { color: colors.accent, hunks }
											: undefined,
									}))}
									colors={colors}
									keyboard={{
										get focused() {
											return props.current() && pane() === "diff";
										},
									}}
									targets={{
										labels: active.targets.map(
											({ anchor, text }) =>
												`Old ${anchor.oldLine ?? "–"} / new ${anchor.newLine ?? "–"}  ${text}`,
										),
										get focused() {
											return props.current() && pane() === "target";
										},
										onTarget: (index) => {
											const target = active.targets[index];
											if (props.current() && pane() === "target" && target)
												props.comment(target.anchor);
										},
									}}
								/>
							</>
						)}
					</Show>
				</Show>
			</box>
			<box flexDirection="column">
				<text fg={colors.accent}>
					General feedback · {props.review.comments.length} saved comments
				</text>
				<CommentInput
					draft={props.draft()}
					onEdit={(text) => {
						if (props.current()) {
							setPane("feedback");
							props.edit(text);
						}
					}}
					onSubmit={() => setPane("finish")}
					focused={props.current() && pane() === "feedback"}
					colors={colors}
					placeholder="Optional feedback, submitted with Finish"
				/>
				<box {...primaryClick(props.finish)}>
					<ActionFooter
						actions={[
							{
								id: "finish",
								label: "Finish",
								variant: "primary",
								...(pane() === "finish" ? { shortcut: "Enter" } : {}),
							},
						]}
						colors={colors}
					/>
				</box>
			</box>
		</box>
	);
}

function ComposerReview(props: { context: Context; sessionID: string }) {
	const { context } = props;
	const client = context.client.rpc(rpc);
	const [review, setReview] = createSignal<Review | null>(null);
	const [busy, setBusy] = createSignal(false);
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
	const [selected, setSelected] = createSignal<string>();
	let selectionOwner: string | undefined;
	let request: AbortController | undefined;
	let mounted = true;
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
				if (selectionOwner !== next?.id) {
					selectionOwner = next?.id;
					setSelected(undefined);
				}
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
	const isCurrent = (target: Review) => mounted && review()?.id === target.id;
	const open = (target = review(), initialPane: Pane = "tree") => {
		if (!target || !isCurrent(target) || busy()) return;
		if (!target.files.length && initialPane === "tree")
			initialPane = "feedback";
		const sessionID = props.sessionID;
		const loc = location();
		const current = () =>
			isCurrent(target) &&
			props.sessionID === sessionID &&
			directory() === loc?.directory;
		const run = async (
			pane: Pane,
			action: () => Promise<{ error?: string } | undefined>,
		) => {
			if (!current() || busy()) return;
			setBusy(true);
			dialog.clear();
			let settled = false;
			try {
				const response = await action();
				if (response?.error) throw new Error(response.error);
				settled = pane === "finish" && response !== undefined;
				if (settled) storeDraft(target.id, "");
			} catch (error) {
				context.ui.toast.show({
					title: "Developer review",
					message:
						error instanceof Error ? error.message : "Review action failed.",
					variant: "error",
				});
			} finally {
				if (current()) await read();
				if (mounted) setBusy(false);
				if (!settled && current()) open(review(), pane);
			}
		};
		const identity = { sessionID, reviewID: target.id };
		const draft = () => drafts().get(target.id) ?? "";
		dialog.show(() => (
			<Show
				when={current()}
				fallback={<text>This review is no longer pending.</text>}
			>
				<ReviewDialog
					context={context}
					review={target}
					current={() => current() && !busy()}
					draft={draft}
					edit={(text) => storeDraft(target.id, text)}
					selected={selected}
					select={setSelected}
					initialPane={initialPane}
					comment={(anchor) =>
						void run("target", async () => {
							const text = await dialog.prompt({
								title: `Comment: ${anchor.path} (old ${anchor.oldLine ?? "–"}, new ${anchor.newLine ?? "–"})`,
								description:
									"Add actionable feedback. Maximum 1,000 characters.",
							});
							if (text?.trim() && current())
								return client.comment(
									{ ...identity, comment: { text, anchor } },
									{ location: loc },
								);
						})
					}
					finish={() => {
						const confirmedDraft = draft();
						void run("finish", async () => {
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
					}}
				/>
			</Show>
		));
		dialog.set({ size: "large" });
	};
	context.keymap.layer(() => ({
		commands: [
			{
				id: "developer-review.open",
				title: "Open developer review",
				palette: true,
				enabled: () => review() !== null && !busy(),
				run: () => open(),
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
		<Show when={review()}>
			{(target) => (
				<text
					selectable={false}
					fg={context.theme.text.feedback.warning.base}
					{...primaryClick(() => open())}
				>
					[Open developer review] · {target().files.length} files
					{error() ? " · refresh unavailable" : ""}
				</text>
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
