import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	type AgentState,
	buildAgentTree,
	type FilterMode,
	formatAge,
	formatCost,
	type SessionSummary,
	stateLabel,
	type TreeNode,
} from "./model";

function badgeVariant(
	state: AgentState,
): "accent" | "warning" | "danger" | "neutral" {
	if (state === "running") return "accent";
	if (state === "attention") return "warning";
	if (state === "error") return "danger";
	return "neutral";
}

function toSummary(session: Session): SessionSummary {
	return {
		id: session.id,
		serverId: session.serverId,
		title: session.title || session.id,
		parentId: session.parentId,
		agent: session.agent,
		busy: session.busy,
		status: session.status,
		providerId: session.providerId,
		modelId: session.modelId,
		cost: session.cost,
		created: session.created,
		updated: session.updated,
		messages: session.messages,
	};
}

export default plugin.defineWindow((ctx) => {
	const Layout = ctx.GetService("Layout");
	const Models = ctx.GetService("Models");
	const Sessions = ctx.GetService("Sessions");
	const Store = ctx.GetService("Store");
	const System = ctx.GetService("System");
	const Tabs = ctx.GetService("Tabs");
	const changed = ctx.CreateSignal();

	const filterStore = Store.Memory<FilterMode>("filter", "all");
	let collapsed = false;

	Sessions.Changed.Connect(() => changed.Fire());
	Sessions.RoutedChanged.Connect(() => changed.Fire());
	Models.Changed.Connect(() => changed.Fire());

	function describeModel(session: SessionSummary): string {
		if (!session.providerId || !session.modelId) return "";
		const info = Models.Get(session.providerId, session.modelId);
		return info.modelName || session.modelId;
	}

	function familyNodes(sessionId: string): {
		nodes: TreeNode[];
		allCount: number;
		runningCount: number;
		attentionCount: number;
		version: string;
	} {
		const raw = Sessions.List({ server: "*" });
		const summaries = raw.map(toSummary);
		const filter = filterStore.Get();
		const allNodes = buildAgentTree(summaries, sessionId, "all");
		const nodes =
			filter === "all"
				? allNodes
				: buildAgentTree(summaries, sessionId, filter);
		let runningCount = 0;
		let attentionCount = 0;
		for (const node of allNodes) {
			if (node.state === "running") runningCount++;
			if (node.state === "attention" || node.state === "error") {
				attentionCount++;
			}
		}
		const version = raw
			.filter((s) => allNodes.some((n) => n.session.id === s.id))
			.map((s) => `${s.id}:${s.version}:${s.status ?? ""}:${s.busy}`)
			.join("|");
		return {
			nodes,
			allCount: allNodes.length,
			runningCount,
			attentionCount,
			version,
		};
	}

	function renderNodeRow(
		view: View,
		node: TreeNode,
		compact: boolean,
		now: number,
	): UiNode {
		const indent = Math.min(node.depth, 5) * (compact ? 10 : 14);
		const model = describeModel(node.session);
		const cost = formatCost(node.session.cost);
		const age = formatAge(node.session.updated ?? node.session.created, now);
		const title = node.session.agent
			? `${node.session.agent} · ${node.session.title}`
			: node.session.title;
		const meta = [model, age, cost].filter(Boolean).join(" · ");

		return ui.frame(
			{
				direction: "col",
				w: "full",
				pl: (compact ? 8 : 10) + indent,
				pr: compact ? 8 : 10,
				py: compact ? 5 : 7,
				gap: 3,
				fill: node.isCurrent ? "surface-selected" : "surface-1",
				border: node.isCurrent ? "border-strong" : "border-weak",
				borderWidth: 1,
				radius: 6,
				onPress: view.Handler(() => {
					Tabs.Open({
						sessionId: node.session.id,
						server: node.session.serverId,
					});
				}),
			},
			[
				ui.row({ w: "full", gap: 6, align: "center" }, [
					node.state === "running"
						? ui.loader({ size: 10 })
						: ui.text(node.depth > 0 ? "└" : "●", {
								size: 11,
								color:
									node.state === "attention"
										? "status-warning"
										: node.state === "error"
											? "status-danger"
											: "text-weaker",
							}),
					ui.text(title, {
						size: 12,
						weight: node.isCurrent ? "semibold" : "medium",
						color: node.isCurrent ? "text-strong" : "text-base",
						truncate: true,
						grow: 1,
						minW: 0,
					}),
					ui.badge({
						text: stateLabel(node.state, node.session.status),
						variant: badgeVariant(node.state),
					}),
				]),
				meta
					? ui.text(meta, {
							size: 11,
							color: "text-weaker",
							truncate: true,
						})
					: null,
			],
		);
	}

	ctx.AddCommand({
		id: "toggle",
		title: "Agent tree: Toggle panel",
		description: "Open or close the agent family tree panel",
		group: "Session",
		bind: "mod+shift+a",
		slash: { name: "agents" },
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return;
			Layout.TogglePanel("main", { sessionId: routed.id });
		},
	});

	ctx.AddSlot({
		id: "sidebar",
		at: "sidebar.section",
		order: 20,
		render: (view) => {
			const routed = Sessions.Routed();
			if (!routed) return null;
			const filter = filterStore.Get();
			const { nodes, allCount, runningCount, attentionCount, version } =
				familyNodes(routed.id);
			const now = System.Now();
			return view.Memo(
				"agent-tree-sidebar",
				`${routed.id}:${collapsed}:${filter}:${version}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", px: 10, py: 6, gap: 6 }, [
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.button({
								text: `${collapsed ? "▸" : "▾"} Agents`,
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									collapsed = !collapsed;
									changed.Fire();
								}),
							}),
							ui.badge({ text: String(allCount), variant: "neutral" }),
							runningCount > 0
								? ui.badge({
										text: `${runningCount} active`,
										variant: "accent",
									})
								: null,
							attentionCount > 0
								? ui.badge({
										text: String(attentionCount),
										variant: "warning",
									})
								: null,
							ui.spacer(),
							ui.button({
								text: filter === "active" ? "Active" : "All",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									filterStore.Set(filter === "all" ? "active" : "all");
									changed.Fire();
								}),
							}),
						]),
						collapsed
							? null
							: nodes.length === 0
								? ui.text("No matching agents", {
										size: 12,
										color: "text-weak",
									})
								: ui.col(
										{ w: "full", gap: 4 },
										nodes.map((node) => renderNodeRow(view, node, true, now)),
									),
					]),
			);
		},
	});

	ctx.AddPanel({
		id: "main",
		title: "Agent tree",
		description: "Hierarchy of the current session and its subagents",
		icon: "workspace",
		launcher: true,
		render: (view, props) => {
			const filter = filterStore.Get();
			const { nodes, allCount, runningCount, attentionCount, version } =
				familyNodes(props.sessionId);
			const now = System.Now();
			return view.Memo(
				"agent-tree-panel",
				`${props.sessionId}:${filter}:${version}:${changed.Version()}`,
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
								ui.text("Agent Tree", {
									size: 13,
									weight: "semibold",
									color: "text-strong",
								}),
								ui.badge({ text: `${allCount} total`, variant: "neutral" }),
								runningCount > 0
									? ui.badge({
											text: `${runningCount} running`,
											variant: "accent",
										})
									: null,
								attentionCount > 0
									? ui.badge({
											text: `${attentionCount} needs input`,
											variant: "warning",
										})
									: null,
								ui.spacer(),
								ui.segmented({
									value: filter,
									items: [
										{ id: "all", label: "All" },
										{ id: "active", label: "Active" },
									],
									onChange: view.Handler((ev) => {
										const next = ev.value === "active" ? "active" : "all";
										filterStore.Set(next);
										changed.Fire();
									}),
								}),
							],
						),
						ui.col({ w: "full", grow: 1, pad: 12, gap: 6, scrollY: true }, [
							nodes.length === 0
								? ui.text("No matching sessions in this family.", {
										size: 12,
										color: "text-weak",
									})
								: ui.col(
										{ w: "full", gap: 6 },
										nodes.map((node) => renderNodeRow(view, node, false, now)),
									),
						]),
					]),
			);
		},
	});
});
