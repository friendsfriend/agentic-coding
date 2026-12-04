import { usePlugin } from "@opencode/plugin/tui";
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
	Switch,
} from "solid-js";
import {
	type WatchSnapshot,
	watchLabel,
	watchReader,
} from "./event-watch-snapshot";

export function EventWatches(props: { sessionID: string }) {
	const context = usePlugin();
	const theme = () => context.theme;
	const dimensions = useTerminalDimensions();
	const scope = createMemo(
		() => {
			const root = context.data.session.root(props.sessionID);
			const owners = [
				...new Set([
					root,
					props.sessionID,
					...context.data.session.family(root),
				]),
			].sort();
			return { key: JSON.stringify([root, owners]), owners };
		},
		undefined,
		{ equals: (a, b) => a.key === b.key },
	);
	const [snapshot, setSnapshot] = createSignal<{
		key: string;
		state: WatchSnapshot;
	}>();
	const state = (): WatchSnapshot => {
		const current = snapshot();
		return current?.key === scope().key ? current.state : { kind: "loading" };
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
	const refresh = () => {
		const { key, owners } = scope();
		void reader.refresh(key, owners);
	};
	createEffect(on(scope, refresh));
	onCleanup(reader.dispose);
	context.keymap.layer(() => ({
		commands: [
			{
				id: "agent-tree.event-watches.refresh",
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
			marginBottom={1}
			backgroundColor={theme().background.raised.base}
		>
			<text fg={theme().text.base} attributes={TextAttributes.BOLD}>
				Event watches
			</text>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: OpenTUI text; the same action is available in the keyboard command palette. */}
			<text
				fg={theme().hue.accent[200]}
				selectable={false}
				onMouseUp={(event) => {
					if (event.button !== MouseButton.LEFT || event.isDragging) return;
					event.preventDefault();
					event.stopPropagation();
					refresh();
				}}
			>
				[Refresh] · snapshot
			</text>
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
								<box flexDirection="column" flexShrink={0} overflow="hidden">
									<text
										fg={theme().text.base}
										wrapMode="char"
									>{`${row.status === "active" ? "Registered" : "Paused"} · ${row.name}`}</text>
									<text fg={theme().text.muted} wrapMode="char">
										{ownerLabel(row.owner)}
									</text>
									<text
										fg={theme().text.muted}
										wrapMode="char"
									>{`${row.server} · ${row.event}`}</text>
								</box>
							)}
						</For>
					</scrollbox>
				</Match>
			</Switch>
		</box>
	);
}
