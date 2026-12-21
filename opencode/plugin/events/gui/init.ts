import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	extractWatchRecords,
	ownedWatches,
	type WatchRow,
	type WatchState,
	watchLabel,
} from "./model";

export default plugin.defineWindow((ctx) => {
	const Layout = ctx.GetService("Layout");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const changed = ctx.CreateSignal();

	const snapshots = new Map<string, { attempt: number; state: WatchState }>();
	let collapsed = false;

	function currentState(sessionId: string): WatchState {
		return snapshots.get(sessionId)?.state ?? { kind: "idle" };
	}

	function refresh(sessionId: string) {
		const previous = snapshots.get(sessionId);
		const attempt = (previous?.attempt ?? 0) + 1;
		if (!Server.IsLive()) {
			snapshots.set(sessionId, { attempt, state: { kind: "unavailable" } });
			changed.Fire();
			return;
		}
		snapshots.set(sessionId, { attempt, state: { kind: "loading" } });
		changed.Fire();
		const encoded = Server.EncodeUri(sessionId);
		task.spawn(async () => {
			const res = await Server.RequestAsync(
				"GET",
				`/api/experimental/automation?sessionID=${encoded}`,
			);
			const latest = snapshots.get(sessionId);
			if (!latest || latest.attempt !== attempt) return;
			if (!res.ok) {
				const kind =
					res.status === 404 || res.status === 501 ? "unavailable" : "failed";
				snapshots.set(sessionId, { attempt, state: { kind } });
				changed.Fire();
				return;
			}
			const rows = ownedWatches(sessionId, extractWatchRecords(res.json));
			snapshots.set(sessionId, { attempt, state: { kind: "ready", rows } });
			changed.Fire();
		});
	}

	function ensureLoaded(sessionId: string) {
		if (!snapshots.has(sessionId)) {
			refresh(sessionId);
		}
	}

	function ownerLabel(sessionId: string): string {
		const session = Sessions.Get(sessionId);
		return watchLabel(
			session?.agent ? `${session.agent} · ${sessionId}` : sessionId,
		);
	}

	function renderWatchRow(row: WatchRow, compact: boolean): UiNode {
		const badgeVariant = row.status === "active" ? "success" : "warning";
		const statusText = row.status === "active" ? "Registered" : "Paused";
		return ui.frame(
			{
				direction: "col",
				w: "full",
				px: compact ? 8 : 12,
				py: compact ? 6 : 8,
				gap: 4,
				fill: "surface-1",
				border: "border-weak",
				borderWidth: 1,
				radius: 6,
			},
			[
				ui.row({ w: "full", gap: 6, align: "center" }, [
					ui.badge({ text: statusText, variant: badgeVariant }),
					ui.text(row.name, {
						size: 12,
						weight: "medium",
						color: "text-strong",
						truncate: true,
						grow: 1,
						minW: 0,
					}),
				]),
				ui.text(ownerLabel(row.owner), {
					size: 11,
					color: "text-weak",
					truncate: true,
				}),
				ui.text(`${row.server} · ${row.event}`, {
					size: 11,
					color: "text-weaker",
					truncate: true,
				}),
			],
		);
	}

	function renderStateBody(state: WatchState, compact: boolean): UiNode {
		if (state.kind === "loading" || state.kind === "idle") {
			return ui.row({ gap: 6, align: "center", py: 4 }, [
				ui.loader({ size: 12 }),
				ui.text("Loading watches…", { size: 12, color: "text-weak" }),
			]);
		}
		if (state.kind === "unavailable") {
			return ui.text("Watch API unavailable", {
				size: 12,
				color: "status-warning",
			});
		}
		if (state.kind !== "ready") {
			return ui.text("Could not read watches", {
				size: 12,
				color: "status-warning",
			});
		}
		if (state.rows.length === 0) {
			return ui.text("No event watches", { size: 12, color: "text-weak" });
		}
		const visible = compact ? state.rows.slice(0, 6) : state.rows;
		return ui.col({ w: "full", gap: 6 }, [
			...visible.map((row) => renderWatchRow(row, compact)),
			...(compact && state.rows.length > visible.length
				? [
						ui.text(`+${state.rows.length - visible.length} more in panel`, {
							size: 11,
							color: "text-weaker",
						}),
					]
				: []),
		]);
	}

	Sessions.RoutedChanged.Connect((session) => {
		if (session) refresh(session.id);
		changed.Fire();
	});

	Server.Connected.Connect((connected) => {
		if (connected) {
			const routed = Sessions.Routed();
			if (routed) refresh(routed.id);
		}
		changed.Fire();
	});

	ctx.AddCommand({
		id: "refresh",
		title: "Refresh event watches",
		description:
			"Reload active and paused event watches for the current session",
		group: "Events",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (routed) refresh(routed.id);
		},
	});

	ctx.AddCommand({
		id: "open",
		title: "Open event watches panel",
		description: "Show event watches in the session side panel",
		group: "Events",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (routed) {
				refresh(routed.id);
				Layout.OpenPanel("main", { sessionId: routed.id });
			}
		},
	});

	ctx.AddSlot({
		id: "sidebar",
		at: "sidebar.section",
		order: 30,
		render: (view) => {
			const routed = Sessions.Routed();
			if (!routed) return null;
			ensureLoaded(routed.id);
			const state = currentState(routed.id);
			const count = state.kind === "ready" ? state.rows.length : 0;
			return view.Memo(
				"events-sidebar",
				`${routed.id}:${collapsed}:${state.kind}:${count}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", px: 10, py: 6, gap: 6 }, [
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.button({
								text: `${collapsed ? "▸" : "▾"} Events`,
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									collapsed = !collapsed;
									changed.Fire();
								}),
							}),
							count > 0
								? ui.badge({ text: String(count), variant: "neutral" })
								: null,
							ui.spacer(),
							ui.text("snapshot", { size: 11, color: "text-weaker" }),
							ui.iconButton({
								icon: "refresh",
								label: "Refresh event watches",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => refresh(routed.id)),
							}),
						]),
						collapsed ? null : renderStateBody(state, true),
					]),
			);
		},
	});

	ctx.AddPanel({
		id: "main",
		title: "Events",
		description: "Event watches registered for this session",
		icon: "status",
		launcher: true,
		render: (view, props) => {
			ensureLoaded(props.sessionId);
			const state = currentState(props.sessionId);
			const count = state.kind === "ready" ? state.rows.length : 0;
			return view.Memo(
				"events-panel",
				`${props.sessionId}:${state.kind}:${count}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", h: "full", fill: "bg-base" }, [
						ui.frame(
							{
								direction: "row",
								w: "full",
								px: 12,
								py: 8,
								gap: 8,
								align: "center",
								fill: "surface-1",
								border: "border-weak",
								borderSides: [0, 0, 1, 0],
							},
							[
								ui.text("Events", {
									size: 13,
									weight: "semibold",
									color: "text-strong",
								}),
								ui.text("· snapshot", { size: 12, color: "text-weaker" }),
								ui.spacer(),
								ui.button({
									text: "Refresh",
									icon: "refresh",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => refresh(props.sessionId)),
								}),
							],
						),
						ui.col({ w: "full", grow: 1, pad: 12, gap: 8, scrollY: true }, [
							renderStateBody(state, false),
						]),
					]),
			);
		},
	});
});
