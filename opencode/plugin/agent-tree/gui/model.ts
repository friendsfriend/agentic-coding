export type FilterMode = "all" | "active";

export type AgentState = "running" | "attention" | "error" | "idle";

export interface SessionSummary {
	readonly id: string;
	readonly serverId: string;
	readonly title: string;
	readonly parentId?: string;
	readonly agent?: string;
	readonly busy: boolean;
	readonly status?: string;
	readonly providerId?: string;
	readonly modelId?: string;
	readonly cost: number;
	readonly created?: number;
	readonly updated?: number;
	readonly messages?: number;
}

export interface TreeNode {
	readonly session: SessionSummary;
	readonly depth: number;
	readonly state: AgentState;
	readonly isCurrent: boolean;
}

export function classifyState(session: SessionSummary): AgentState {
	if (
		session.status === "waiting-permission" ||
		session.status === "waiting-question"
	) {
		return "attention";
	}
	if (session.status === "error") return "error";
	if (session.busy || session.status === "busy") return "running";
	return "idle";
}

export function stateLabel(state: AgentState, rawStatus?: string): string {
	if (rawStatus === "waiting-permission") return "Permission";
	if (rawStatus === "waiting-question") return "Question";
	if (state === "attention") return "Attention";
	if (state === "error") return "Error";
	if (state === "running") return "Running";
	return "Idle";
}

export function formatCost(cost: number): string {
	if (!Number.isFinite(cost) || cost <= 0) return "";
	if (cost < 0.01) return `$${cost.toFixed(4)}`;
	return `$${cost.toFixed(2)}`;
}

export function formatAge(timestamp: number | undefined, now: number): string {
	if (!timestamp || !Number.isFinite(timestamp)) return "";
	const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.floor(hours / 24)}d`;
}

export function buildAgentTree(
	sessions: readonly SessionSummary[],
	currentId: string,
	filter: FilterMode,
): TreeNode[] {
	const byId = new Map<string, SessionSummary>();
	for (const session of sessions) byId.set(session.id, session);
	const current = byId.get(currentId);
	if (!current) return [];

	// Walk up parentId to find the root of this session family.
	const seen = new Set<string>();
	let root = current;
	while (root.parentId && !seen.has(root.id)) {
		seen.add(root.id);
		const parent = byId.get(root.parentId);
		if (!parent) break;
		root = parent;
	}

	const childrenByParent = new Map<string, SessionSummary[]>();
	for (const session of sessions) {
		if (!session.parentId || !byId.has(session.parentId)) continue;
		const list = childrenByParent.get(session.parentId) ?? [];
		list.push(session);
		childrenByParent.set(session.parentId, list);
	}
	for (const list of childrenByParent.values()) {
		list.sort((a, b) => (a.created ?? 0) - (b.created ?? 0));
	}

	const activeBranch = new Set<string>();
	const markActive = (id: string): boolean => {
		const node = byId.get(id);
		if (!node) return false;
		const state = classifyState(node);
		let keep =
			id === currentId ||
			state === "running" ||
			state === "attention" ||
			state === "error";
		for (const child of childrenByParent.get(id) ?? []) {
			if (markActive(child.id)) keep = true;
		}
		if (keep) activeBranch.add(id);
		return keep;
	};
	if (filter === "active") markActive(root.id);

	const result: TreeNode[] = [];
	const visited = new Set<string>();
	const visit = (session: SessionSummary, depth: number) => {
		if (visited.has(session.id)) return;
		visited.add(session.id);
		if (filter === "active" && !activeBranch.has(session.id)) return;
		result.push({
			session,
			depth,
			state: classifyState(session),
			isCurrent: session.id === currentId,
		});
		for (const child of childrenByParent.get(session.id) ?? []) {
			visit(child, depth + 1);
		}
	};
	visit(root, 0);
	return result;
}
