import { Plugin } from "@opencode/plugin";
import {
	buildMetricsReport,
	classifyTool,
	formatMetricsReport,
	type MetricRecord,
} from "./model.ts";
import {
	appendMetricRecord,
	metricsDirectory,
	metricsFile,
	readMetricLines,
} from "./store.ts";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;
const MAX_DAYS = 3650;

function integerOption(
	value: unknown,
	fallback: number,
	minimum: number,
	maximum: number,
): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.min(maximum, Math.max(minimum, Math.floor(value)));
}

function rememberEvent(seen: Set<string>, id: string): boolean {
	if (seen.has(id)) return false;
	if (seen.size >= 2048) {
		const first = seen.values().next().value;
		if (first !== undefined) seen.delete(first);
	}
	seen.add(id);
	return true;
}

function eventTime(created: unknown): string {
	const milliseconds =
		typeof created === "number" && Number.isFinite(created) && created > 0
			? created
			: Date.now();
	return new Date(milliseconds).toISOString();
}

function serverNames(value: unknown): string[] {
	const rows = Array.isArray(value)
		? value
		: value && typeof value === "object" && "data" in value
			? (value as { readonly data?: unknown }).data
			: undefined;
	if (!Array.isArray(rows)) return [];
	return rows.flatMap((row) => {
		if (!row || typeof row !== "object") return [];
		const name = (row as { readonly name?: unknown }).name;
		return typeof name === "string" && name ? [name] : [];
	});
}

export default Plugin.define({
	id: "agentic-coding.metrics",
	async setup(context) {
		const directory = metricsDirectory(context.options);
		const file = metricsFile(directory);
		const servers = new Set<string>();
		const starts = new Map<
			string,
			{ readonly at: number; readonly perf: number }
		>();
		const seenSkillEvents = new Set<string>();
		const unknownNamespaces = new Map<string, number>();
		const lifecycle = new AbortController();
		let writes: Promise<void> = Promise.resolve();
		let lastRefresh = 0;

		async function refreshServers(minIntervalMs = 5_000): Promise<boolean> {
			const now = Date.now();
			if (now - lastRefresh < minIntervalMs) return false;
			lastRefresh = now;
			try {
				for (const name of serverNames(await context.mcp.list())) {
					servers.add(name);
					unknownNamespaces.delete(name);
				}
			} catch {
				// MCP discovery is best-effort; unknown calls stay unclassified.
			}
			return true;
		}

		function write(record: MetricRecord): Promise<void> {
			writes = writes
				.then(() => appendMetricRecord(directory, record))
				.catch(() => {
					// Local metrics must never break tool execution or host lifecycle.
				});
			return writes;
		}

		await refreshServers(0);

		const events = (async () => {
			try {
				for await (const event of context.event.subscribe({
					types: ["session.skill.activated", "mcp.status.changed"],
					signal: lifecycle.signal,
				})) {
					if (event.type === "mcp.status.changed") {
						if (event.data.server) {
							servers.add(event.data.server);
							unknownNamespaces.delete(event.data.server);
						}
						continue;
					}
					if (event.type !== "session.skill.activated") continue;
					if (!rememberEvent(seenSkillEvents, event.id)) continue;
					const name = event.data.name || event.data.id;
					if (!name) continue;
					await write({
						v: 1,
						ts: eventTime(event.created),
						kind: "skill",
						name,
						...(event.data.sessionID ? { session: event.data.sessionID } : {}),
					});
				}
			} catch {
				// The subscription ends on cleanup or host shutdown.
			}
		})();

		let tool: Awaited<ReturnType<typeof context.tool.transform>> | undefined;
		let before: Awaited<ReturnType<typeof context.tool.hook>> | undefined;
		let after: Awaited<ReturnType<typeof context.tool.hook>> | undefined;
		try {
			tool = await context.tool.transform((editor) => {
				editor.add({
					name: "plugin_metrics",
					description:
						'Report local usage statistics for MCP tools, plugin tools, and skills recorded by @agentic-coding/opencode. Reads the local append-only JSONL metrics file; it contains tool/skill names, timing, status, agent and session IDs, but no prompts, tool arguments, outputs, or credentials. Use `days` to limit to recent history, `limit` for ranking depth, and `format: "json"` for structured data.',
					input: {
						type: "object",
						properties: {
							days: {
								type: "integer",
								minimum: 0,
								maximum: MAX_DAYS,
								description:
									"Only include events from the last N days. Omit or use 0 for all time.",
							},
							limit: {
								type: "integer",
								minimum: 1,
								maximum: MAX_LIMIT,
								description: "Maximum rows per ranking (default 10).",
							},
							format: {
								type: "string",
								enum: ["text", "json"],
								description: "Output format (default text).",
							},
						},
						additionalProperties: false,
					},
					async execute(input) {
						const request =
							input !== null && typeof input === "object"
								? (input as Record<string, unknown>)
								: {};
						const days = integerOption(request.days, 0, 0, MAX_DAYS);
						const limit = integerOption(
							request.limit,
							DEFAULT_LIMIT,
							1,
							MAX_LIMIT,
						);
						const report = buildMetricsReport({
							lines: await readMetricLines(directory),
							file,
							...(days > 0 ? { days } : {}),
							limit,
							now: Date.now(),
						});
						return {
							content:
								request.format === "json"
									? JSON.stringify(report, null, 2)
									: formatMetricsReport(report),
						};
					},
				});
			});

			if (typeof context.tool.hook === "function") {
				before = await context.tool.hook("execute.before", (event) => {
					try {
						const id = String(event.id);
						starts.set(id, { at: Date.now(), perf: performance.now() });
						if (starts.size > 2048) {
							const first = starts.keys().next().value;
							if (first !== undefined) starts.delete(first);
						}
					} catch {
						// Metrics hooks are observational only.
					}
				});

				after = await context.tool.hook("execute.after", async (event) => {
					const id = String(event.id);
					try {
						const started = starts.get(id);
						starts.delete(id);
						let classification = classifyTool(event, servers);
						if (!classification) {
							const namespace = event.info?.options?.namespace;
							const now = Date.now();
							const retryAt = namespace
								? unknownNamespaces.get(namespace)
								: undefined;
							if (namespace && (retryAt === undefined || now >= retryAt)) {
								const refreshed = await refreshServers(
									retryAt === undefined ? 0 : 2_000,
								);
								classification = classifyTool(event, servers);
								if (refreshed && !classification && !servers.has(namespace))
									unknownNamespaces.set(namespace, Date.now() + 30_000);
							}
						}
						if (!classification) return;
						const durationMs =
							started === undefined
								? undefined
								: Math.max(0, Math.round(performance.now() - started.perf));
						await write({
							v: 1,
							ts: new Date(started?.at ?? Date.now()).toISOString(),
							kind: classification.kind,
							name: classification.name,
							...(classification.namespace
								? { namespace: classification.namespace }
								: {}),
							status: event.status === "error" ? "error" : "completed",
							...(durationMs !== undefined ? { durationMs } : {}),
							...(event.agent ? { agent: event.agent } : {}),
							...(event.sessionID ? { session: event.sessionID } : {}),
							codemode: event.codemode === true,
						});
					} catch {
						// Metrics hooks are observational only.
					}
				});
			}
		} catch (error) {
			lifecycle.abort();
			await Promise.allSettled([
				tool?.dispose(),
				before?.dispose(),
				after?.dispose(),
				events,
			]);
			throw error;
		}

		return async () => {
			lifecycle.abort();
			starts.clear();
			await Promise.allSettled([
				tool?.dispose(),
				before?.dispose(),
				after?.dispose(),
				events,
			]);
			await writes;
		};
	},
});
