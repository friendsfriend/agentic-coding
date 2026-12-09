export interface AgentSession {
	id: string;
	parentID?: string;
	agent?: string;
	title?: string;
	outcome?: "succeeded" | "failed" | "interrupted";
	time: { created: number };
}

export type Status =
	| "attention"
	| "idle"
	| "working"
	| "completed"
	| "failed"
	| "interrupted";

export interface AgentRow {
	id: string;
	depth: number;
	label: string;
	status: Status;
}

const fallbackTitle =
	/^(?:New|Child) session(?: - \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;

export function stateGlyph(status: Status, spinner: string): string {
	switch (status) {
		case "working":
			return spinner;
		case "idle":
			return "○";
		case "attention":
			return "!";
		case "completed":
			return "✓";
		case "failed":
			return "✗";
		case "interrupted":
			return "■";
	}
}

export type FilterMode = "active" | "all";

/** Keep active rows and their full ancestor chain, without flattening the tree. */
export function filterAgents(
	rows: readonly AgentRow[],
	mode: FilterMode,
): AgentRow[] {
	if (mode === "all") return [...rows];
	const ancestors: number[] = [];
	const parents: (number | undefined)[] = [];
	const keep: boolean[] = [];
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index];
		while (
			ancestors.length &&
			rows[ancestors[ancestors.length - 1]].depth >= row.depth
		)
			ancestors.pop();
		parents.push(ancestors.at(-1));
		keep.push(
			row.status === "working" ||
				row.status === "idle" ||
				row.status === "attention",
		);
		ancestors.push(index);
	}
	for (let index = rows.length - 1; index >= 0; index--) {
		const parent = parents[index];
		if (keep[index] && parent !== undefined) keep[parent] = true;
	}
	return rows.filter((_, index) => keep[index]);
}

export function moveSelection(
	rows: readonly AgentRow[],
	selectedID: string,
	direction: number,
): string | undefined {
	const index = Math.max(
		0,
		rows.findIndex((row) => row.id === selectedID),
	);
	return rows[Math.max(0, Math.min(rows.length - 1, index + direction))]?.id;
}

/** Preserve mouse scroll unless selection must be revealed; clamp after filtering. */
export const AGENT_ROW_HEIGHT = 2;

/** OpenTUI's scrollbar change event wraps the numeric offset. */
export function metricScrollListener(update: (offset: number) => void) {
	return ({ position }: { position: number }) => update(position);
}

/** Only entries whose second terminal line intersects the viewport need a metric update. */
export function visibleMetricIDs(
	ids: readonly string[],
	top: number,
	height: number,
): readonly string[] {
	const first = Math.floor(top / AGENT_ROW_HEIGHT);
	const end = Math.floor((top + height) / AGENT_ROW_HEIGHT);
	return ids.slice(first, end);
}

export function scrollOffset(
	count: number,
	height: number,
	current: number,
	selected?: number,
): number {
	const maximum = Math.max(0, count * AGENT_ROW_HEIGHT - height);
	let top = Math.max(0, Math.min(current, maximum));
	if (selected !== undefined && selected >= 0 && selected < count) {
		const start = selected * AGENT_ROW_HEIGHT;
		const end = start + AGENT_ROW_HEIGHT;
		if (start < top || height < AGENT_ROW_HEIGHT) top = start;
		else if (end > top + height) top = end - height;
	}
	return Math.max(0, Math.min(top, maximum));
}

export function agentStatus(session: AgentSession, running: boolean): Status {
	if (running) return "working";
	if (session.outcome === "failed") return "failed";
	if (session.outcome === "interrupted") return "interrupted";
	if (session.parentID && session.outcome === "succeeded") return "completed";
	return "idle";
}

/** Only reachable descendants are shown; malformed cycles cannot trap rendering. */
export function agentTree(
	sessions: readonly AgentSession[],
	rootID: string,
	isRunning: (id: string) => boolean,
	needsAttention: (id: string) => boolean = () => false,
): AgentRow[] {
	const byID = new Map(sessions.map((session) => [session.id, session]));
	const root = byID.get(rootID);
	if (!root) return [];
	const children = new Map<string, AgentSession[]>();
	for (const session of byID.values()) {
		if (!session.parentID) continue;
		const siblings = children.get(session.parentID) ?? [];
		siblings.push(session);
		children.set(session.parentID, siblings);
	}
	for (const siblings of children.values()) {
		siblings.sort(
			(a, b) => a.time.created - b.time.created || a.id.localeCompare(b.id),
		);
	}
	const rows: AgentRow[] = [];
	const seen = new Set<string>();
	const stack = [{ session: root, depth: 0 }];
	while (stack.length) {
		const next = stack.pop();
		if (!next || seen.has(next.session.id)) continue;
		const { session, depth } = next;
		seen.add(session.id);
		const name =
			session.agent?.replace(/\s+/g, " ").trim() ||
			(depth === 0 ? "main agent" : "subagent");
		const title = session.title?.replace(/[\s\p{Cc}]+/gu, " ").trim();
		rows.push({
			id: session.id,
			depth,
			label:
				depth > 0 && title && title !== name && !fallbackTitle.test(title)
					? `${title} · ${name}`
					: name,
			status: needsAttention(session.id)
				? "attention"
				: agentStatus(session, isRunning(session.id)),
		});
		for (const child of (children.get(session.id) ?? []).toReversed()) {
			stack.push({ session: child, depth: depth + 1 });
		}
	}
	return rows;
}
