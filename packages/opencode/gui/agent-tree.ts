import type plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	type FilterMode,
	filterAgents,
	type Status,
	stateGlyph,
} from "../src/features/agent-tree/model";
import {
	createGuiAgentTracker,
	type DesktopAgentSession,
	describeGuiModel,
	guiAgentTree,
	guiModelCatalog,
	isTrackedGuiAgentEvent,
} from "./agent-tree-model";

type WindowCtx = Parameters<Parameters<typeof plugin.defineWindow>[0]>[0];

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function statusColor(status: Status): Color {
	switch (status) {
		case "failed":
			return "status-danger";
		case "working":
		case "attention":
			return "status-warning";
		case "completed":
			return "status-success";
		default:
			return "text-weak";
	}
}

export function registerAgentTreeGui(ctx: WindowCtx) {
	const Models = ctx.GetService("Models");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const Tabs = ctx.GetService("Tabs");
	const System = ctx.GetService("System");
	const changed = ctx.CreateSignal();
	const tracker = createGuiAgentTracker();

	let collapsed = false;
	let filter: FilterMode = "active";
	let spinnerFrame = 0;
	let timer: number | undefined;
	let disposed = false;

	function familySessions(
		routed: NonNullable<ReturnType<typeof Sessions.Routed>>,
	) {
		const all = Sessions.List({ server: routed.serverId });
		return all.some((session) => session.id === routed.id)
			? all
			: [routed, ...all];
	}

	function updateTimer() {
		const shouldRun = !disposed && !collapsed && tracker.anyRunning();
		if (shouldRun && timer === undefined) {
			timer = setInterval(() => {
				spinnerFrame = (spinnerFrame + 1) % SPINNER_FRAMES.length;
				changed.Fire();
			}, 100);
		} else if (!shouldRun && timer !== undefined) {
			clearInterval(timer);
			timer = undefined;
		}
	}

	function sync(now = System.Now()): boolean {
		const routed = Sessions.Routed();
		const updated = routed
			? tracker.syncFamily(familySessions(routed), routed.id, now)
			: tracker.syncFamily([], "", now);
		updateTimer();
		return updated;
	}

	Sessions.Changed.Connect(() => {
		sync();
		changed.Fire();
	});

	Sessions.RoutedChanged.Connect(() => {
		sync();
		changed.Fire();
	});

	Models.Changed.Connect(() => {
		changed.Fire();
	});

	Server.Connected.Connect((connected) => {
		if (connected) {
			sync();
		} else {
			tracker.disconnect(System.Now());
			updateTimer();
		}
		changed.Fire();
	});

	Server.OnEvent<Record<string, unknown>>("session.", {
		allServers: true,
	}).Connect((event) => {
		if (!event || !isTrackedGuiAgentEvent(event.type)) return;
		const routed = Sessions.Routed();
		if (!routed) return;
		if (event.serverId && routed.serverId && event.serverId !== routed.serverId)
			return;
		const now = System.Now();
		let updated = tracker.handleEvent(event, now);
		if (event.type.startsWith("session.execution.")) {
			updated = sync(now) || updated;
		}
		if (updated) changed.Fire();
	});

	ctx.Disposing.Connect(() => {
		disposed = true;
		updateTimer();
	});

	ctx.AddCommand({
		id: "agent-tree.expand",
		title: "Expand Agents sidebar",
		description: "Reopen the Agents section in the session sidebar",
		group: "Agents",
		requiresSession: true,
		enabled: () => {
			if (!collapsed) return false;
			const routed = Sessions.Routed();
			return (
				!!routed && guiAgentTree(familySessions(routed), routed.id).length > 0
			);
		},
		run: () => {
			if (!collapsed) return;
			collapsed = false;
			updateTimer();
			changed.Fire();
		},
	});

	ctx.AddSlot({
		id: "agents",
		at: "sidebar.footer",
		order: 20,
		render: (view) => {
			const routed = Sessions.Routed();
			if (!routed) return null;
			const sessions = familySessions(routed);
			const allRows = guiAgentTree(sessions, routed.id);
			if (allRows.length === 0) return null;
			const rows = filterAgents(allRows, filter);
			const catalog = guiModelCatalog(Models.List());
			const now = System.Now();
			const byId = new Map(
				sessions.map((session) => [session.id, session as DesktopAgentSession]),
			);
			const toggleExpanded = () => {
				collapsed = !collapsed;
				updateTimer();
				changed.Fire();
			};
			return view.Memo(
				"agent-tree-sidebar",
				`${routed.id}:${collapsed}:${filter}:${spinnerFrame}:${changed.Version()}`,
				() =>
					ui.frame(
						{
							direction: "col",
							w: "full",
							px: 10,
							py: 6,
							gap: 6,
							border: "border-weak",
							borderSides: [1, 0, 0, 0],
						},
						[
							ui.row({ w: "full", gap: 6, align: "center" }, [
								ui.frame(
									{
										key: "agents-toggle",
										direction: "row",
										gap: 4,
										align: "center",
										role: "button",
										label: collapsed
											? "Expand Agents sidebar"
											: "Collapse Agents sidebar",
										cursor: "pointer",
										focusable: true,
										keys: ["Enter"],
										onKey: view.Handler((event) => {
											if (event.keyName === "Enter") toggleExpanded();
										}),
										onPress: view.Handler(toggleExpanded),
									},
									[
										ui.text(collapsed ? "▶" : "▼", {
											size: 12,
											weight: "bold",
											color: "text-strong",
										}),
										ui.text("Agents", {
											size: 12,
											weight: "bold",
											color: "text-strong",
										}),
									],
								),
								collapsed
									? null
									: ui.segmented({
											key: "agents-filter",
											value: filter,
											showLabels: true,
											items: [
												{ id: "active", label: "Active" },
												{ id: "all", label: "All" },
											],
											onChange: view.Handler((event) => {
												const next: FilterMode =
													event.value === "all" ? "all" : "active";
												if (next === filter) return;
												filter = next;
												changed.Fire();
											}),
										}),
							]),
							collapsed
								? null
								: rows.length === 0
									? ui.text(
											"No active agents · choose All to show all agents",
											{
												size: 11,
												color: "text-weak",
												wrap: true,
											},
										)
									: ui.frame(
											{
												direction: "col",
												w: "full",
												gap: 2,
												scrollY: true,
												maxH: 360,
											},
											rows.map((row) => {
												const session = byId.get(row.id);
												const metrics = tracker.metricsFor(row.id);
												const model = describeGuiModel(
													session,
													metrics,
													catalog,
												);
												const elapsed = tracker.durationFor(row.id, now);
												const rate =
													model.rate === "—" ? "" : `${model.rate}t/s`;
												const metricText = [elapsed, rate]
													.filter((value) => value && value !== "—")
													.join(" ");
												const modelName = model.name === "—" ? "" : model.name;
												const activity =
													row.status === "working"
														? tracker.activityTextFor(row.id)
														: "";
												const current = row.id === routed.id;
												const indent = Math.min(row.depth, 4) * 12;
												const glyph = stateGlyph(
													row.status,
													row.status === "working"
														? SPINNER_FRAMES[spinnerFrame]
														: "",
												);
												const open = () => {
													const server = session?.serverId ?? routed.serverId;
													Tabs.Open({
														sessionId: row.id,
														...(server ? { server } : {}),
														focus: true,
													});
												};
												return ui.frame(
													{
														key: row.id,
														direction: "col",
														w: "full",
														px: 6,
														py: 4,
														gap: 2,
														radius: 4,
														...(current ? { fill: "surface-selected" } : {}),
														hover: current ? undefined : "surface-hover",
														cursor: "pointer",
														role: "button",
														label: row.label,
														help: "Open agent session",
														focusable: true,
														keys: ["Enter"],
														onKey: view.Handler((event) => {
															if (event.keyName === "Enter") open();
														}),
														onPress: view.Handler(open),
													},
													[
														ui.row({ w: "full", gap: 6, align: "center" }, [
															ui.row(
																{
																	pl: indent,
																	gap: 6,
																	align: "center",
																	shrink: true,
																	minW: 0,
																	grow: 1,
																},
																[
																	ui.text(glyph, {
																		size: 12,
																		color: statusColor(row.status),
																		w: 12,
																	}),
																	ui.text(row.label, {
																		size: 12,
																		weight: current ? "semibold" : "regular",
																		color: current
																			? "text-interactive"
																			: "text-base",
																		truncate: true,
																		grow: 1,
																		shrink: true,
																		minW: 0,
																	}),
																],
															),
															activity
																? ui.text(activity, {
																		size: 11,
																		color: "text-weak",
																		truncate: true,
																		maxW: 120,
																		shrink: true,
																	})
																: null,
														]),
														modelName || metricText
															? ui.row(
																	{
																		w: "full",
																		gap: 6,
																		align: "center",
																		pl: indent + 18,
																	},
																	[
																		ui.text(modelName, {
																			size: 11,
																			color: "text-weak",
																			truncate: true,
																			grow: 1,
																			shrink: true,
																			minW: 0,
																		}),
																		metricText
																			? ui.text(metricText, {
																					size: 11,
																					color: "text-weak",
																					mono: true,
																					tabular: true,
																					noWrap: true,
																				})
																			: null,
																	],
																)
															: null,
													],
												);
											}),
										),
						],
					),
			);
		},
	});

	sync();
}
