import { Plugin, usePlugin } from "@opencode/plugin/tui";
import { MouseButton, TextAttributes } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/solid";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	Match,
	on,
	onCleanup,
	Show,
	Switch,
} from "solid-js";
import {
	type WatchSnapshot,
	watchLabel,
	watchReader,
} from "./event-watch-snapshot";

function EventWatches(props: { sessionID: string }) {
	const context = usePlugin();
	const theme = () => context.theme;
	const dimensions = useTerminalDimensions();
	const [expanded, setExpanded] = createSignal(true);
	const [refreshHovered, setRefreshHovered] = createSignal(false);
	let disclosurePressed = false;
	const cancelDisclosurePress = () => {
		disclosurePressed = false;
	};
	const [snapshot, setSnapshot] = createSignal<{
		key: string;
		state: WatchSnapshot;
	}>();
	const state = (): WatchSnapshot => {
		const current = snapshot();
		return current?.key === props.sessionID
			? current.state
			: { kind: "loading" };
	};
	const rows = createMemo(() => {
		const current = state();
		return current.kind === "ready" ? current.rows : [];
	});
	const automation = context.client?.experimental?.automation;
	const reader = watchReader(
		typeof automation?.list === "function"
			? (sessionID, signal) => automation.list({ sessionID }, { signal })
			: undefined,
		(key, state) => setSnapshot({ key, state }),
	);
	const canRefresh = () => state().kind !== "loading";
	const refresh = () => {
		void reader.refresh(props.sessionID);
	};
	createEffect(on(() => props.sessionID, refresh));
	onCleanup(reader.dispose);
	context.keymap.layer(() => ({
		commands: [
			{
				id: "events.refresh",
				title: "Refresh event watches",
				palette: true,
				bind: false,
				run: refresh,
			},
		],
	}));
	const viewport = () =>
		Math.min(
			rows().length * 3,
			6,
			Math.max(1, Math.floor(dimensions().height / 4)),
		);
	const ownerLabel = (id: string) => {
		const owner = context.data.session.get(id);
		return watchLabel(owner?.agent ? `${owner.agent} · ${id}` : id);
	};
	return (
		<box
			flexDirection="column"
			flexShrink={0}
			marginBottom={expanded() ? 1 : 0}
		>
			<box
				flexDirection="row"
				justifyContent="space-between"
				height={1}
				flexShrink={0}
				overflow="hidden"
			>
				{/* biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI disclosure text, not HTML. */}
				{/* biome-ignore lint/a11y/useKeyWithMouseEvents: Mouse-out only cancels an in-progress pointer press. */}
				<text
					fg={theme().text.base}
					attributes={TextAttributes.BOLD}
					selectable={false}
					alignSelf="flex-start"
					flexShrink={0}
					wrapMode="none"
					onMouseDown={(event) => {
						if (event.button !== MouseButton.LEFT) return;
						disclosurePressed = !event.defaultPrevented;
						event.preventDefault();
					}}
					// OpenTUI sends both captured and hit-tested ups after a drag.
					onMouseDragEnd={cancelDisclosurePress}
					onMouseDrop={cancelDisclosurePress}
					onMouseOut={cancelDisclosurePress}
					onMouseUp={(event) => {
						if (event.button !== MouseButton.LEFT) return;
						const wasPressed = disclosurePressed;
						disclosurePressed = false;
						if (!wasPressed || event.isDragging) return;
						event.preventDefault();
						event.stopPropagation();
						setExpanded((value) => !value);
					}}
				>
					{expanded() ? "▼" : "▶"} Events
				</text>
				<Show when={expanded()}>
					{/* biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI text; the same action is available in the keyboard command palette. */}
					{/* biome-ignore lint/a11y/useKeyWithMouseEvents: Pointer hover only changes foreground; activation is separate. */}
					<text
						fg={
							!canRefresh()
								? theme().text.muted
								: refreshHovered()
									? theme().text.base
									: theme().text.action.primary.base
						}
						onMouseOver={() => setRefreshHovered(true)}
						onMouseOut={() => setRefreshHovered(false)}
						selectable={false}
						flexShrink={0}
						wrapMode="none"
						onMouseUp={(event) => {
							if (
								event.button !== MouseButton.LEFT ||
								event.isDragging ||
								!canRefresh()
							)
								return;
							event.preventDefault();
							event.stopPropagation();
							refresh();
						}}
					>
						↻
					</text>
				</Show>
			</box>
			<Show when={expanded()}>
				<Switch>
					<Match when={state().kind === "loading"}>
						<text fg={theme().text.muted}>Loading watches…</text>
					</Match>
					<Match when={state().kind === "unavailable"}>
						<text fg={theme().text.feedback.warning.base}>
							Watch API unavailable
						</text>
					</Match>
					<Match when={state().kind === "failed"}>
						<text fg={theme().text.feedback.warning.base}>
							Could not read watches
						</text>
					</Match>
					<Match when={rows().length === 0}>
						<text fg={theme().text.muted}>No event watches</text>
					</Match>
					<Match when={rows().length > 0}>
						<scrollbox
							height={viewport()}
							flexShrink={0}
							focusable={false}
							scrollX={false}
							scrollY
							horizontalScrollbarOptions={{ visible: false }}
							verticalScrollbarOptions={{ visible: true }}
						>
							<For each={rows()}>
								{(row) => (
									<box
										flexDirection="column"
										paddingLeft={1}
										flexShrink={0}
										overflow="hidden"
									>
										<text fg={theme().text.base} wrapMode="word">
											{row.name}
										</text>
										<text
											fg={theme().text.muted}
											wrapMode="word"
										>{`${row.status === "active" ? "● Registered" : "◌ Paused"} · ${row.server} · ${row.event}`}</text>
										<text fg={theme().text.muted} wrapMode="word">
											{ownerLabel(row.owner)}
										</text>
									</box>
								)}
							</For>
						</scrollbox>
					</Match>
				</Switch>
			</Show>
		</box>
	);
}

export default Plugin.define({
	id: "events",
	setup(context) {
		return context.ui.slot({
			prepend: "sidebar.content",
			render: (props) => <EventWatches sessionID={props.sessionID} />,
		});
	},
});
