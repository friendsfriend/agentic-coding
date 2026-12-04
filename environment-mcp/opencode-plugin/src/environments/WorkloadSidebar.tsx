/** @jsxImportSource @opentui/solid */
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { createEnvironmentApi, createEnvironmentEvents } from "../client.ts";
import type { Context } from "../opencode-types.ts";
import type { PushHealth } from "../push-health.ts";
import { watchPushHealth } from "./push-health-client.ts";
import {
	type InventoryIssue,
	inventoryGuidance,
	type SidebarInventory,
	watchWorkloads,
	workloadPushIndicator,
} from "./workload-sidebar.ts";

export function WorkloadSidebar(props: {
	context: Context;
	sessionID: string;
}) {
	const context = props.context;
	const [inventory, setInventory] = createSignal<SidebarInventory>();
	const [issue, setIssue] = createSignal<
		InventoryIssue | "setup-unavailable"
	>();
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
		setIssue(undefined);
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
		let events: ReturnType<typeof createEnvironmentEvents> | undefined;
		try {
			events = createEnvironmentEvents(context.options);
		} catch {
			// Inventory observation does not require an event stream.
		}
		try {
			const watch = watchWorkloads({
				workspace: directory,
				api: createEnvironmentApi(context.options),
				events,
				show(state) {
					setInventory(state.inventory);
					setIssue(state.issue);
					setStale(state.stale);
					setReading(state.reading);
				},
			});
			setRefresh(() => watch.refresh);
			onCleanup(watch.dispose);
		} catch {
			setIssue("setup-unavailable");
		}
	});
	const pushIndicator = () =>
		workloadPushIndicator(
			session()?.id === props.sessionID ? push() : undefined,
		);
	const pushColor = () => {
		const tone = pushIndicator().tone;
		const { muted, feedback } = context.theme.text;
		return tone === "muted" ? muted : feedback[tone].base;
	};
	const visible = () =>
		session()?.id === props.sessionID ? inventory() : undefined;
	const guidance = () => {
		const failure = session()?.id === props.sessionID ? issue() : undefined;
		if (failure === "setup-unavailable")
			return "Can’t check apps. Check the Environment controller connection settings.";
		return failure ? inventoryGuidance[failure] : "Waiting for workspace…";
	};
	const canRefresh = () =>
		session()?.id === props.sessionID && Boolean(refresh()) && !reading();
	const requestRefresh = () => {
		if (canRefresh()) refresh()?.();
	};
	context.keymap.layer(() => ({
		mode: "global",
		commands: [
			{
				id: "environment.show-push-status",
				title: "Show Environment push status",
				group: "Environment",
				palette: true,
				run: () => context.ui.toast.show({ message: pushIndicator().label }),
			},
			{
				id: "environment.refresh-workloads",
				title: "Refresh Environment apps",
				group: "Environment",
				palette: true,
				enabled: canRefresh,
				run: requestRefresh,
			},
		],
	}));
	return (
		<box flexDirection="column">
			<box flexDirection="row" justifyContent="space-between">
				<text fg={context.theme.text.base}>Environment</text>
				<box flexDirection="row" gap={1}>
					<text fg={pushColor()}>{pushIndicator().glyph}</text>
					<Show when={refresh()}>
						<text
							fg={
								canRefresh()
									? context.theme.text.action.primary.base
									: context.theme.text.muted
							}
							onMouseUp={requestRefresh}
						>
							↻
						</text>
					</Show>
				</box>
			</box>
			<Show when={pushIndicator().detail}>
				{(label) => <text fg={context.theme.text.muted}>{label()}</text>}
			</Show>
			<Show
				when={visible()}
				fallback={
					<text fg={context.theme.text.muted}>
						{reading() ? "Checking apps…" : guidance()}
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
								{data().unknown || data().truncated || stale()
									? "No verified running apps"
									: "No running apps"}
							</text>
						</Show>
						<Show when={data().unknown}>
							<text fg={context.theme.text.muted}>○ Some statuses unknown</text>
						</Show>
						<Show when={data().truncated}>
							<text fg={context.theme.text.muted}>More apps not shown</text>
						</Show>
					</>
				)}
			</Show>
		</box>
	);
}
