import { Plugin } from "@opencode/plugin/tui";
import type { Context } from "@opencode/plugin/tui/context";
import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	Show,
} from "solid-js";
import { type Anchor, diffRows, type Review, rpc } from "./protocol";

type DiffPosition = { selected: number; top: number };

function FileDiff(props: {
	context: Context;
	review: Review;
	file: Review["files"][number];
	comment: (anchor: Anchor, position: DiffPosition) => void;
	position?: DiffPosition;
	active: () => boolean;
}) {
	const rows = diffRows(props.file.path, props.file.patch);
	const targets = rows.flatMap((row, i) => (row.anchor ? [i] : []));
	const [selected, select] = createSignal(props.position?.selected ?? 0);
	const rendered = new Map<number, BoxRenderable>();
	let scroll: ScrollBoxRenderable | undefined;
	let paging = false;
	const page = (delta: number) => {
		if (!scroll) return;
		paging = true;
		scroll.scrollBy(delta, "viewport");
		scroll.afterLayout(() => {
			paging = false;
		});
	};
	const selectRow = (delta: number) => {
		if (!targets.length) return;
		const next = Math.max(0, Math.min(targets.length - 1, selected() + delta));
		select(next);
		scroll?.scrollChildIntoView(`review-line-${targets[next]}`);
	};
	const comment = (index: number) => {
		const anchor = rows[index]?.anchor;
		if (anchor && scroll)
			props.comment(anchor, {
				selected: targets.indexOf(index),
				top: scroll.scrollTop,
			});
	};
	const cues = new Map<number, string[]>();
	for (const cue of props.review.annotations) {
		const row = rows.find(
			({ anchor }) =>
				anchor?.path === cue.anchor.path &&
				anchor.oldLine === cue.anchor.oldLine &&
				anchor.newLine === cue.anchor.newLine,
		);
		if (row) cues.set(row.hunk, [...(cues.get(row.hunk) ?? []), cue.text]);
	}
	props.context.keymap.layer(() => ({
		mode: "global",
		priority: 100,
		enabled: props.active,
		commands: [
			{ bind: "up", run: () => selectRow(-1) },
			{ bind: "down", run: () => selectRow(1) },
			{ bind: "pageup", run: () => page(-1) },
			{ bind: "pagedown", run: () => page(1) },
			{
				bind: "return",
				run: () => {
					if (paging) return;
					const index = targets[selected()];
					const row = rendered.get(index);
					const viewport = scroll?.viewport;
					if (
						row &&
						viewport &&
						row.height > 0 &&
						viewport.height > 0 &&
						row.y < viewport.y + viewport.height &&
						row.y + row.height > viewport.y
					)
						comment(index);
				},
			},
		],
	}));
	return (
		<box flexDirection="column" padding={1}>
			<text>{props.file.path}</text>
			<text>
				↑/↓ select line · Enter comments on visible selection · PgUp/PgDn scroll
				· Esc close
			</text>
			<scrollbox
				ref={(value) => {
					scroll = value;
					const position = props.position;
					if (position) value.afterLayout(() => value.scrollTo(position.top));
				}}
				height={Math.max(3, Math.min(24, props.context.renderer.height - 10))}
			>
				<For each={rows}>
					{(row, i) => (
						// biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI renderables use the dialog keymap alongside mouse input.
						<box
							id={`review-line-${i()}`}
							ref={(value) => {
								if (row.anchor) rendered.set(i(), value);
							}}
							flexDirection="column"
							onMouseUp={(event) => {
								if (event.button === 0 && row.anchor && props.active())
									comment(i());
							}}
						>
							<text
								wrapMode="char"
								fg={
									row.header && cues.has(row.hunk)
										? props.context.theme.text.feedback.warning.base
										: props.context.theme.text.base
								}
							>{`${row.anchor && targets[selected()] === i() ? ">" : " "} ${row.text}`}</text>
							<Show when={row.header && cues.get(row.hunk)}>
								{(notes) => (
									<For each={notes()}>
										{(note) => (
											<text
												fg={props.context.theme.text.feedback.warning.base}
												wrapMode="char"
											>
												Agent cue: {note}
											</text>
										)}
									</For>
								)}
							</Show>
						</box>
					)}
				</For>
			</scrollbox>
		</box>
	);
}

function ComposerReview(props: { context: Context; sessionID: string }) {
	const { context } = props;
	const client = context.client.rpc(rpc);
	const [review, setReview] = createSignal<Review | null>(null);
	const [busy, setBusy] = createSignal(false);
	const [error, setError] = createSignal<string>();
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
		// Use the host's existing event feed so the listener is installed before the initial read.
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
	const perform = async (
		target: Review,
		action: (
			identity: { sessionID: string; reviewID: string },
			loc: ReturnType<typeof location>,
		) => Promise<{ error?: string }>,
	) => {
		if (!mounted || review()?.id !== target.id || busy()) return;
		setBusy(true);
		try {
			const response = await action(
				{ sessionID: props.sessionID, reviewID: target.id },
				location(),
			);
			if (response.error) throw new Error(response.error);
		} catch (error) {
			context.ui.toast.show({
				title: "Developer review",
				message:
					error instanceof Error ? error.message : "Review action failed.",
				variant: "error",
			});
		} finally {
			if (mounted) {
				await read();
				setBusy(false);
			}
		}
	};
	const comment = async (target: Review, anchor?: Anchor) => {
		const text = await dialog.prompt({
			title: anchor
				? `Comment: ${anchor.path} (old ${anchor.oldLine ?? "–"}, new ${anchor.newLine ?? "–"})`
				: "Overall review comment",
			description: "Add actionable feedback. Maximum 1,000 characters.",
		});
		if (text?.trim())
			await perform(target, (identity, location) =>
				client.comment(
					{ ...identity, comment: { text, ...(anchor ? { anchor } : {}) } },
					{ location },
				),
			);
	};
	const open = (
		target: Review,
		file: Review["files"][number],
		position?: DiffPosition,
	) => {
		if (!mounted || review()?.id !== target.id || busy()) return;
		dialog.show(() => (
			<FileDiff
				context={context}
				review={target}
				file={file}
				position={position}
				active={() => mounted && review()?.id === target.id && !busy()}
				comment={(anchor, position) => {
					dialog.clear();
					void comment(target, anchor).then(() => open(target, file, position));
				}}
			/>
		));
		dialog.set({ size: "large" });
	};
	const finish = async (target: Review) => {
		if (
			!(await dialog.confirm({
				title: "Finish developer review?",
				message:
					"Finish submits any saved comments. With no developer comments this review is accepted.",
				label: { confirm: "Finish", cancel: "Keep reviewing" },
			}))
		)
			return;
		await perform(target, (identity, location) =>
			client.finish(identity, { location }),
		);
	};
	const choose = async () => {
		const target = review();
		if (!target || busy()) return;
		const choice = await dialog.select({
			title: "Developer review",
			options: [
				...target.files.map((file, i) => ({ title: file.path, value: i })),
				{ title: "Add overall comment", value: -1 },
				{ title: "Finish review", value: -2 },
			],
		});
		if (!mounted || review()?.id !== target.id) return;
		if (choice === -1) await comment(target);
		else if (choice === -2) await finish(target);
		else if (choice !== undefined && target.files[choice])
			open(target, target.files[choice]);
	};
	context.keymap.layer(() => ({
		commands: [
			{
				id: "developer-review.open",
				title: "Open developer review",
				palette: true,
				enabled: () => review() !== null && !busy(),
				run: choose,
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
		<>
			<Show when={error() && review()}>
				<text fg={context.theme.text.feedback.warning.base}>{error()}</text>
			</Show>
			<Show when={review()}>
				{(target) => (
					<box flexDirection="column" paddingLeft={1}>
						<text wrapMode="word">
							Developer review · {target().scope} · {target().files.length}{" "}
							files · {target().comments.length} saved comments
						</text>
						<text wrapMode="word">Agent summary: {target().summary}</text>
						<scrollbox height={Math.max(1, Math.min(4, target().files.length))}>
							<For each={target().files}>
								{(file) => (
									// biome-ignore lint/a11y/noStaticElementInteractions: The palette opens the same file via keyboard.
									<text
										wrapMode="none"
										onMouseUp={(event) => {
											if (event.button === 0) open(target(), file);
										}}
									>
										{file.path}
									</text>
								)}
							</For>
							<Show when={!target().files.length}>
								<text>No checkout changes</text>
							</Show>
						</scrollbox>
						<box flexDirection="row" gap={2}>
							{/* biome-ignore lint/a11y/noStaticElementInteractions: The palette provides the keyboard equivalent. */}
							<text
								onMouseUp={(event) => {
									if (event.button === 0 && !busy()) void comment(target());
								}}
							>
								[Overall comment]
							</text>
							{/* biome-ignore lint/a11y/noStaticElementInteractions: The palette provides the keyboard equivalent. */}
							<text
								onMouseUp={(event) => {
									if (event.button === 0 && !busy()) void finish(target());
								}}
							>
								[Finish]
							</text>
						</box>
						<text>Keyboard: command palette → Open developer review</text>
					</box>
				)}
			</Show>
		</>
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
