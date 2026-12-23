import { Plugin, usePlugin } from "@opencode/plugin/tui";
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
import { SidebarAction, SidebarSection } from "../../ui/index.ts";
import { type WatchSnapshot, watchLabel, watchReader } from "./snapshot.ts";

function EventWatches(props: { sessionID: string }) {
	const context = usePlugin();
	const theme = () => context.theme;
	const dimensions = useTerminalDimensions();
	const [expanded, setExpanded] = createSignal(true);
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
		<SidebarSection
			theme={theme}
			label="Events"
			expanded={expanded()}
			onToggle={() => setExpanded((value) => !value)}
			headerRight={
				<SidebarAction
					theme={theme}
					primary
					disabled={!canRefresh()}
					selectable={false}
					onActivate={refresh}
				>
					↻
				</SidebarAction>
			}
		>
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
		</SidebarSection>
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
