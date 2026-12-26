export type MetricKind = "mcp" | "plugin" | "skill";
export type ToolMetricStatus = "completed" | "error";

export type MetricRecord = {
	readonly v: 1;
	readonly ts: string;
	readonly kind: MetricKind;
	readonly name: string;
	readonly namespace?: string;
	readonly status?: ToolMetricStatus;
	readonly durationMs?: number;
	readonly agent?: string;
	readonly session?: string;
	readonly codemode?: boolean;
};

export type MetricsReportRow = {
	readonly name: string;
	readonly count: number;
	readonly errors?: number;
	readonly avgDurationMs?: number;
	readonly sessions: number;
	readonly lastUsed: string;
};

export type MetricsReport = {
	readonly file: string;
	readonly generatedAt: string;
	readonly days?: number;
	readonly since?: string;
	readonly events: number;
	readonly malformed: number;
	readonly totals: {
		readonly mcp: number;
		readonly plugin: number;
		readonly skill: number;
	};
	readonly distinct: {
		readonly mcp: number;
		readonly plugin: number;
		readonly skill: number;
	};
	readonly mcp: readonly MetricsReportRow[];
	readonly plugin: readonly MetricsReportRow[];
	readonly skills: readonly MetricsReportRow[];
};

export type ToolMetricEvent = {
	readonly tool: string;
	readonly info?: {
		readonly name?: string;
		readonly options?: {
			readonly namespace?: string;
		};
	};
};

export type ToolClassification = {
	readonly kind: "mcp" | "plugin";
	readonly name: string;
	readonly namespace?: string;
};

/**
 * Tools contributed by this plugin, used to separate them from MCP tools and
 * host built-ins in the local usage report.
 */
export const PLUGIN_TOOL_NAMES: ReadonlySet<string> = new Set([
	"review_git",
	"create_worktree",
	"list_worktrees",
	"remove_worktree",
	"move_session",
	"start_agent",
	"developer_review",
	"design_review",
	"env_git_select_worktree",
	"plugin_metrics",
]);

function text(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function toolNamed(name: string, expected: string): boolean {
	if (name === expected) return true;
	for (const separator of ["/", ".", ":", "_"])
		if (name.endsWith(`${separator}${expected}`)) return true;
	return false;
}

function effectiveName(tool: string, namespace: string): string {
	const prefix = `${namespace}_`;
	return tool.startsWith(prefix) && tool.length > prefix.length
		? tool.slice(prefix.length)
		: tool;
}

function classifyMcpTool(
	event: ToolMetricEvent,
	servers: ReadonlySet<string>,
): ToolClassification | undefined {
	const tool = text(event.tool);
	if (!tool) return undefined;
	const rawName = text(event.info?.name);
	if (tool.startsWith("mcp__")) {
		const rest = tool.slice(5);
		const separator = rest.indexOf("__");
		if (separator > 0) {
			const namespace = rest.slice(0, separator);
			const name =
				separator + 2 < rest.length
					? rest.slice(separator + 2)
					: (rawName ?? tool);
			return { kind: "mcp", name, namespace };
		}
	}
	const namespace = text(event.info?.options?.namespace);
	if (namespace && servers.has(namespace)) {
		return {
			kind: "mcp",
			name: rawName ?? effectiveName(tool, namespace),
			namespace,
		};
	}
	const sorted = [...servers].sort((left, right) => right.length - left.length);
	for (const server of sorted) {
		for (const separator of ["_", ".", ":", "/"]) {
			const prefix = `${server}${separator}`;
			if (tool.startsWith(prefix) && tool.length > prefix.length) {
				return {
					kind: "mcp",
					name: rawName ?? tool.slice(prefix.length),
					namespace: server,
				};
			}
		}
	}
	return undefined;
}

export function classifyTool(
	event: ToolMetricEvent,
	servers: ReadonlySet<string>,
): ToolClassification | undefined {
	const tool = text(event.tool);
	if (!tool) return undefined;
	const rawName = text(event.info?.name);
	const namespace = text(event.info?.options?.namespace);

	// This plugin tool intentionally lives in the Environment MCP namespace.
	if (
		rawName === "env_git_select_worktree" ||
		toolNamed(tool, "env_git_select_worktree")
	) {
		return { kind: "plugin", name: "env_git_select_worktree" };
	}

	if (tool.startsWith("mcp__")) return classifyMcpTool(event, servers);

	if (namespace) {
		if (servers.has(namespace)) {
			return {
				kind: "mcp",
				name: rawName ?? effectiveName(tool, namespace),
				namespace,
			};
		}
		// Namespaced host built-ins and not-yet-discovered MCP servers are not
		// plugin tools; the caller may refresh MCP discovery and retry.
		return undefined;
	}

	if (PLUGIN_TOOL_NAMES.has(tool)) return { kind: "plugin", name: tool };
	if (rawName && PLUGIN_TOOL_NAMES.has(rawName))
		return { kind: "plugin", name: rawName };
	return classifyMcpTool(event, servers);
}

export function parseMetricLine(line: string): MetricRecord | undefined {
	if (!line.trim()) return undefined;
	let raw: unknown;
	try {
		raw = JSON.parse(line);
	} catch {
		return undefined;
	}
	if (typeof raw !== "object" || raw === null || Array.isArray(raw))
		return undefined;
	const value = raw as Record<string, unknown>;
	if (value.v !== 1) return undefined;
	const kind = value.kind;
	if (kind !== "mcp" && kind !== "plugin" && kind !== "skill") return undefined;
	const name = text(value.name);
	const ts = text(value.ts);
	if (!name || !ts || !Number.isFinite(Date.parse(ts))) return undefined;
	const namespace = text(value.namespace);
	const status =
		value.status === "completed" || value.status === "error"
			? value.status
			: undefined;
	const durationMs =
		typeof value.durationMs === "number" &&
		Number.isFinite(value.durationMs) &&
		value.durationMs >= 0
			? Math.round(value.durationMs)
			: undefined;
	const agent = text(value.agent);
	const session = text(value.session);
	const codemode =
		typeof value.codemode === "boolean" ? value.codemode : undefined;
	return {
		v: 1,
		ts: new Date(Date.parse(ts)).toISOString(),
		kind,
		name,
		...(kind === "mcp" && namespace ? { namespace } : {}),
		...(kind !== "skill" && status ? { status } : {}),
		...(kind !== "skill" && durationMs !== undefined ? { durationMs } : {}),
		...(agent ? { agent } : {}),
		...(session ? { session } : {}),
		...(kind !== "skill" && codemode !== undefined ? { codemode } : {}),
	};
}

function reportName(record: MetricRecord): string {
	return record.kind === "mcp" && record.namespace
		? `${record.namespace}.${record.name}`
		: record.name;
}

type Accumulator = {
	readonly name: string;
	count: number;
	errors: number;
	durationTotal: number;
	durationCount: number;
	readonly sessions: Set<string>;
	lastUsed: number;
};

function newAccumulator(name: string): Accumulator {
	return {
		name,
		count: 0,
		errors: 0,
		durationTotal: 0,
		durationCount: 0,
		sessions: new Set(),
		lastUsed: 0,
	};
}

function addRecord(accumulator: Accumulator, record: MetricRecord): void {
	accumulator.count++;
	if (record.status === "error") accumulator.errors++;
	if (record.durationMs !== undefined) {
		accumulator.durationTotal += record.durationMs;
		accumulator.durationCount++;
	}
	if (record.session) accumulator.sessions.add(record.session);
	accumulator.lastUsed = Math.max(accumulator.lastUsed, Date.parse(record.ts));
}

function finishRows(
	accumulators: ReadonlyMap<string, Accumulator>,
	limit: number,
	kind: "tool" | "skill",
): MetricsReportRow[] {
	return [...accumulators.values()]
		.sort(
			(left, right) =>
				right.count - left.count || left.name.localeCompare(right.name),
		)
		.slice(0, limit)
		.map((accumulator) => ({
			name: accumulator.name,
			count: accumulator.count,
			...(kind === "tool" ? { errors: accumulator.errors } : {}),
			...(kind === "tool" && accumulator.durationCount > 0
				? {
						avgDurationMs: Math.round(
							accumulator.durationTotal / accumulator.durationCount,
						),
					}
				: {}),
			sessions: accumulator.sessions.size,
			lastUsed: new Date(accumulator.lastUsed).toISOString(),
		}));
}

export function buildMetricsReport(input: {
	readonly lines: readonly string[];
	readonly file: string;
	readonly days?: number;
	readonly limit: number;
	readonly now: number;
}): MetricsReport {
	const requestedDays =
		input.days !== undefined && Number.isFinite(input.days)
			? Math.floor(input.days)
			: 0;
	const days = requestedDays > 0 ? requestedDays : undefined;
	const cutoff = days ? input.now - days * 24 * 60 * 60 * 1000 : undefined;
	const mcp = new Map<string, Accumulator>();
	const plugin = new Map<string, Accumulator>();
	const skills = new Map<string, Accumulator>();
	let malformed = 0;
	let mcpEvents = 0;
	let pluginEvents = 0;
	let skillEvents = 0;

	for (const line of input.lines) {
		if (!line.trim()) continue;
		const record = parseMetricLine(line);
		if (!record) {
			malformed++;
			continue;
		}
		const usedAt = Date.parse(record.ts);
		if (cutoff !== undefined && usedAt < cutoff) continue;
		const collection =
			record.kind === "mcp" ? mcp : record.kind === "plugin" ? plugin : skills;
		const name = reportName(record);
		let accumulator = collection.get(name);
		if (!accumulator) {
			accumulator = newAccumulator(name);
			collection.set(name, accumulator);
		}
		addRecord(accumulator, record);
		if (record.kind === "mcp") mcpEvents++;
		else if (record.kind === "plugin") pluginEvents++;
		else skillEvents++;
	}

	return {
		file: input.file,
		generatedAt: new Date(input.now).toISOString(),
		...(days !== undefined
			? {
					days,
					since: new Date(input.now - days * 24 * 60 * 60 * 1000).toISOString(),
				}
			: {}),
		events: mcpEvents + pluginEvents + skillEvents,
		malformed,
		totals: { mcp: mcpEvents, plugin: pluginEvents, skill: skillEvents },
		distinct: {
			mcp: mcp.size,
			plugin: plugin.size,
			skill: skills.size,
		},
		mcp: finishRows(mcp, input.limit, "tool"),
		plugin: finishRows(plugin, input.limit, "tool"),
		skills: finishRows(skills, input.limit, "skill"),
	};
}

function cell(value: string): string {
	return value.replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function durationLabel(milliseconds: number): string {
	return milliseconds < 1000
		? `${milliseconds}ms`
		: `${(milliseconds / 1000).toFixed(1)}s`;
}

function timeLabel(iso: string): string {
	return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

function toolTable(
	title: string,
	rows: readonly MetricsReportRow[],
	distinct: number,
): string {
	const heading = `${title} (top ${rows.length} of ${distinct}):`;
	if (rows.length === 0) return `${heading}\nNo calls recorded.`;
	const lines = [
		heading,
		"| Tool | Calls | Errors | Avg duration | Sessions | Last used |",
		"| --- | ---: | ---: | ---: | ---: | --- |",
	];
	for (const row of rows) {
		lines.push(
			`| ${cell(row.name)} | ${row.count} | ${row.errors ?? 0} | ${
				row.avgDurationMs === undefined ? "—" : durationLabel(row.avgDurationMs)
			} | ${row.sessions} | ${timeLabel(row.lastUsed)} |`,
		);
	}
	return lines.join("\n");
}

function skillTable(
	rows: readonly MetricsReportRow[],
	distinct: number,
): string {
	const heading = `Skills (top ${rows.length} of ${distinct}):`;
	if (rows.length === 0) return `${heading}\nNo activations recorded.`;
	const lines = [
		heading,
		"| Skill | Activations | Sessions | Last used |",
		"| --- | ---: | ---: | --- |",
	];
	for (const row of rows) {
		lines.push(
			`| ${cell(row.name)} | ${row.count} | ${row.sessions} | ${timeLabel(row.lastUsed)} |`,
		);
	}
	return lines.join("\n");
}

export function formatMetricsReport(report: MetricsReport): string {
	const range = report.days
		? `last ${report.days} days (since ${report.since})`
		: "all time";
	const lines = [
		"Local plugin metrics",
		`File: ${report.file}`,
		`Range: ${range}`,
		`Events: ${report.events} (MCP ${report.totals.mcp}, plugin ${report.totals.plugin}, skills ${report.totals.skill})`,
	];
	if (report.malformed > 0)
		lines.push(`Skipped malformed lines: ${report.malformed}`);
	lines.push(
		"",
		toolTable("MCP tools", report.mcp, report.distinct.mcp),
		"",
		toolTable("Plugin tools", report.plugin, report.distinct.plugin),
		"",
		skillTable(report.skills, report.distinct.skill),
	);
	return `${lines.join("\n")}\n`;
}
