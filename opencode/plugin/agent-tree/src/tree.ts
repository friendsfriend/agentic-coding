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

/** Hidden ancestors do not force completed agents into Active. */
export function filterAgents(
	rows: readonly AgentRow[],
	mode: FilterMode,
): AgentRow[] {
	if (mode === "all") return [...rows];
	const ancestors: number[] = [];
	const result: AgentRow[] = [];
	for (const row of rows) {
		while (ancestors.length && ancestors[ancestors.length - 1] >= row.depth)
			ancestors.pop();
		if (
			row.status !== "working" &&
			row.status !== "idle" &&
			row.status !== "attention"
		)
			continue;
		result.push({ ...row, depth: ancestors.length });
		ancestors.push(row.depth);
	}
	return result;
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

export function selectionWindow(
	rows: readonly AgentRow[],
	selectedID: string,
	limit: number,
): AgentRow[] {
	const index = Math.max(
		0,
		rows.findIndex((row) => row.id === selectedID),
	);
	const start = Math.max(
		0,
		Math.min(index - Math.floor(limit / 2), rows.length - limit),
	);
	return rows.slice(start, start + limit);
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
		const name = session.agent || (depth === 0 ? "main agent" : "subagent");
		rows.push({
			id: session.id,
			depth,
			label: name.replace(/\s+/g, " ").trim(),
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

/** Keep active agents and their ancestry visible before filling with older rows. */
export function visibleRows(
	rows: readonly AgentRow[],
	limit: number,
): AgentRow[] {
	if (rows.length <= limit) return [...rows];
	const selected = new Set<number>();
	if (limit > 0) selected.add(0);
	for (let index = 1; index < rows.length; index++) {
		if (rows[index].status !== "working" && rows[index].status !== "attention")
			continue;
		const branch = [index];
		let depth = rows[index].depth;
		for (let parent = index - 1; parent >= 0 && depth > 0; parent--) {
			if (rows[parent].depth >= depth) continue;
			branch.push(parent);
			depth = rows[parent].depth;
		}
		const missing = branch.filter((item) => !selected.has(item));
		if (selected.size + missing.length <= limit) {
			for (const item of missing) selected.add(item);
		}
	}
	for (let index = 0; index < rows.length && selected.size < limit; index++) {
		selected.add(index);
	}
	return rows.filter((_, index) => selected.has(index));
}
