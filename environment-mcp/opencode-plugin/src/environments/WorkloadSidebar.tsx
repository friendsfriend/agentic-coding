/** @jsxImportSource @opentui/solid */
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { createEnvironmentApi, createEnvironmentEvents } from "../client.ts";
import type { Context } from "../opencode-types.ts";
import type { PushHealth } from "../push-health.ts";
import { watchPushHealth } from "./push-health-client.ts";
import {
	type SidebarInventory,
	watchWorkloads,
	workloadPushLabel,
} from "./workload-sidebar.ts";

export function WorkloadSidebar(props: {
	context: Context;
	sessionID: string;
}) {
	const context = props.context;
	const [inventory, setInventory] = createSignal<SidebarInventory>();
	const [stale, setStale] = createSignal(true);
	const [reading, setReading] = createSignal(false);
	const [push, setPush] = createSignal<PushHealth>();
	const [refresh, setRefresh] = createSignal<() => void>();
	const [session, setSession] = createSignal<{
		id: string;
		directory: string;
	}>();
	createEffect(() => {
		const id = props.sessionID;
		const cached = context.data?.session.get(id);
		const abort = new AbortController();
		onCleanup(() => abort.abort());
		let moved = false;
		const update = (directory: string | undefined) =>
			setSession((current) =>
				current?.id === id && current.directory === directory
					? current
					: directory
						? { id, directory }
						: undefined,
			);
		const off = context.data?.on?.("session.moved", (event) => {
			if (abort.signal.aborted || event.data.sessionID !== id) return;
			moved = true;
			update(event.data.location.directory);
		});
		if (off) onCleanup(off);
		update(cached?.location.directory);
		if (cached) return;
		void context.client?.session
			.get?.({ sessionID: id }, { signal: abort.signal })
			.then(
				(value) => {
					if (!abort.signal.aborted && !moved && value.id === id)
						update(value.location.directory);
				},
				() => {},
			);
	});
	createEffect(() => {
		const selected = session();
		setInventory(undefined);
		setRefresh(undefined);
		setReading(false);
		setStale(true);
		setPush(undefined);
		if (!selected || selected.id !== props.sessionID || !selected.directory)
			return;
		const directory = selected.directory;
		const location =
			context.location?.directory === directory
				? context.location
				: { directory };
		onCleanup(watchPushHealth(context.client, location, setPush));
		try {
			const watch = watchWorkloads({
				workspace: directory,
				api: createEnvironmentApi(context.options),
				events: createEnvironmentEvents(context.options),
				show(state) {
					setInventory(state.inventory);
					setStale(state.stale);
					setReading(state.reading);
				},
			});
			setRefresh(() => watch.refresh);
			onCleanup(watch.dispose);
		} catch {
			/* Missing configuration is unavailable. */
		}
	});
	const transport = () =>
		workloadPushLabel(session()?.id === props.sessionID ? push() : undefined);
	const visible = () =>
		session()?.id === props.sessionID ? inventory() : undefined;
	const requestRefresh = () => {
		if (session()?.id === props.sessionID && !reading()) refresh()?.();
	};
	context.keymap.layer(() => ({
		mode: "global",
		commands: [
			{
				id: "environment.refresh-workloads",
				title: "Refresh Environment workloads",
				group: "Environment",
				palette: true,
				enabled: () =>
					session()?.id === props.sessionID && Boolean(refresh()) && !reading(),
				run: requestRefresh,
			},
		],
	}));
	return (
		<box flexDirection="column">
			<text fg={context.theme.text.base}>Environment workloads</text>
			<text fg={context.theme.text.muted}>{transport()}</text>
			<Show
				when={visible()}
				fallback={
					<text fg={context.theme.text.muted}>
						{reading() ? "Reading workloads" : "Workloads unavailable"}
					</text>
				}
			>
				{(data) => (
					<>
						<Show when={stale()}>
							<text fg={context.theme.text.muted}>
								Updates offline · last observation
							</text>
						</Show>
						<For each={data().rows}>
							{(row) => (
								<box flexDirection="column">
									<text fg={context.theme.text.base} wrapMode="none">
										{row.name}
									</text>
									<text fg={context.theme.text.muted}>● {row.status}</text>
								</box>
							)}
						</For>
						<Show when={!data().rows.length}>
							<text fg={context.theme.text.muted}>
								No verified running workloads
							</text>
						</Show>
						<Show when={data().unknown}>
							<text fg={context.theme.text.muted}>○ Some statuses unknown</text>
						</Show>
						<Show when={data().truncated}>
							<text fg={context.theme.text.muted}>
								More workloads not shown
							</text>
						</Show>
					</>
				)}
			</Show>
			<Show when={refresh()}>
				<text
					fg={context.theme.text.action.primary.base}
					onMouseUp={requestRefresh}
				>
					{reading() ? "Refreshing…" : "Refresh workloads"}
				</text>
			</Show>
		</box>
	);
}
