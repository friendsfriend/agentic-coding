import { expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	buildMetricsReport,
	classifyTool,
	formatMetricsReport,
	type MetricRecord,
} from "../../../src/features/metrics/model.ts";
import metricsPlugin from "../../../src/features/metrics/server.ts";
import {
	appendMetricRecord,
	metricsDirectory,
	metricsFile,
	readMetricLines,
} from "../../../src/features/metrics/store.ts";

const NOW = Date.parse("2026-12-26T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

test("classifies plugin, MCP, and host tools without name collisions", () => {
	const servers = new Set(["git", "environment-mcp"]);
	expect(
		classifyTool(
			{
				tool: "git_list_worktrees",
				info: { name: "list_worktrees", options: { namespace: "git" } },
			},
			servers,
		),
	).toEqual({ kind: "mcp", name: "list_worktrees", namespace: "git" });
	expect(
		classifyTool(
			{
				tool: "environment-mcp_env_git_select_worktree",
				info: {
					name: "env_git_select_worktree",
					options: { namespace: "environment-mcp" },
				},
			},
			servers,
		),
	).toEqual({ kind: "plugin", name: "env_git_select_worktree" });
	expect(
		classifyTool({ tool: "review_git", info: { name: "review_git" } }, servers),
	).toEqual({ kind: "plugin", name: "review_git" });
	expect(
		classifyTool(
			{
				tool: "opencode_worktree_create",
				info: { name: "worktree_create", options: { namespace: "opencode" } },
			},
			servers,
		),
	).toBeUndefined();
	expect(
		classifyTool(
			{ tool: "mcp__git__list_worktrees", info: { name: "list_worktrees" } },
			servers,
		),
	).toEqual({ kind: "mcp", name: "list_worktrees", namespace: "git" });
});

test("aggregates stored tool and skill usage with time filtering", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-metrics-report-"));
	try {
		expect(metricsDirectory({ metricsDir: dir })).toBe(resolve(dir));
		expect(
			metricsDirectory(
				{},
				{ XDG_STATE_HOME: "/tmp/example-state" },
				"/home/example",
			),
		).toBe(resolve("/tmp/example-state/agentic-coding/metrics"));

		const records: MetricRecord[] = [
			{
				v: 1,
				ts: new Date(NOW - HOUR).toISOString(),
				kind: "plugin",
				name: "design_review",
				status: "completed",
				durationMs: 120,
				agent: "orchestrator",
				session: "ses_1",
				codemode: false,
			},
			{
				v: 1,
				ts: new Date(NOW - 2 * HOUR).toISOString(),
				kind: "plugin",
				name: "design_review",
				status: "error",
				durationMs: 30,
				session: "ses_2",
			},
			{
				v: 1,
				ts: new Date(NOW - 3 * HOUR).toISOString(),
				kind: "mcp",
				name: "env_execute",
				namespace: "environment-mcp",
				status: "completed",
				durationMs: 50,
				session: "ses_1",
			},
			{
				v: 1,
				ts: new Date(NOW - 4 * HOUR).toISOString(),
				kind: "mcp",
				name: "env_execute",
				namespace: "environment-mcp",
				status: "completed",
				durationMs: 70,
				session: "ses_2",
			},
			{
				v: 1,
				ts: new Date(NOW - HOUR).toISOString(),
				kind: "skill",
				name: "openspec-apply-change",
				session: "ses_1",
			},
			{
				v: 1,
				ts: new Date(NOW - 40 * DAY).toISOString(),
				kind: "skill",
				name: "static-review",
				session: "ses_old",
			},
		];
		for (const record of records) await appendMetricRecord(dir, record);
		appendFileSync(metricsFile(dir), "not json\n");

		const report = buildMetricsReport({
			lines: await readMetricLines(dir),
			file: metricsFile(dir),
			days: 30,
			limit: 10,
			now: NOW,
		});
		expect(report.events).toBe(5);
		expect(report.malformed).toBe(1);
		expect(report.totals).toEqual({ mcp: 2, plugin: 2, skill: 1 });
		expect(report.distinct).toEqual({ mcp: 1, plugin: 1, skill: 1 });
		expect(report.mcp[0]).toMatchObject({
			name: "environment-mcp.env_execute",
			count: 2,
			errors: 0,
			avgDurationMs: 60,
			sessions: 2,
		});
		expect(report.plugin[0]).toMatchObject({
			name: "design_review",
			count: 2,
			errors: 1,
			avgDurationMs: 75,
			sessions: 2,
		});
		expect(report.skills[0]).toMatchObject({
			name: "openspec-apply-change",
			count: 1,
			sessions: 1,
		});

		const text = formatMetricsReport(report);
		expect(text).toContain("Range: last 30 days");
		expect(text).toContain("MCP tools (top 1 of 1):");
		expect(text).toContain("| environment-mcp.env_execute | 2 | 0 | 60ms |");
		expect(text).toContain("| design_review | 2 | 1 | 75ms |");
		expect(text).toContain("| openspec-apply-change | 1 | 1 |");
		expect(text).not.toContain("static-review");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("records MCP tools, plugin tools, and skill activations without breaking calls", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-metrics-plugin-"));
	const blocked = join(dir, "blocked");
	writeFileSync(blocked, "not a directory");
	try {
		const tools = new Map<
			string,
			{ execute(input: unknown): Promise<{ content?: unknown }> }
		>();
		const hooks = new Map<string, (event: unknown) => unknown>();
		const disposed: string[] = [];
		const queue: unknown[] = [];
		let waiter: ((event: unknown) => void) | undefined;
		let consumed: (() => void) | undefined;

		async function* subscribe({ signal }: { signal: AbortSignal }) {
			while (!signal.aborted) {
				const event = queue.length
					? queue.shift()
					: await new Promise<unknown>((resolve) => {
							waiter = resolve;
							signal.addEventListener("abort", () => resolve(undefined), {
								once: true,
							});
						});
				if (signal.aborted || event === undefined) return;
				yield event;
				const done = consumed;
				consumed = undefined;
				done?.();
			}
		}

		async function emit(event: unknown) {
			const done = new Promise<void>((resolve) => {
				consumed = resolve;
			});
			if (waiter) {
				const resolve = waiter;
				waiter = undefined;
				resolve(event);
			} else queue.push(event);
			await done;
		}

		const context = {
			options: { metricsDir: dir },
			mcp: {
				async list() {
					return { data: [] };
				},
			},
			event: { subscribe },
			tool: {
				async transform(
					callback: (editor: {
						add(tool: {
							name: string;
							execute(input: unknown): Promise<{ content?: unknown }>;
						}): void;
					}) => void,
				) {
					callback({
						add(tool) {
							tools.set(tool.name, tool);
						},
					});
					return {
						async dispose() {
							disposed.push("tool");
						},
					};
				},
				async hook(name: string, callback: (event: unknown) => unknown) {
					hooks.set(name, callback);
					return {
						async dispose() {
							disposed.push(`hook:${name}`);
						},
					};
				},
			},
		};
		const dispose = await metricsPlugin.setup(context as never);
		if (typeof dispose !== "function")
			throw new Error("metrics plugin did not return a cleanup");
		const before = hooks.get("execute.before");
		const after = hooks.get("execute.after");
		expect(before).toBeDefined();
		expect(after).toBeDefined();

		await emit({
			id: "evt-mcp-1",
			created: Date.now(),
			type: "mcp.status.changed",
			data: { server: "environment-mcp" },
		});

		const mcpEvent = {
			id: "call-1",
			tool: "environment-mcp_env_execute",
			info: { name: "env_execute", options: { namespace: "environment-mcp" } },
			codemode: false,
			sessionID: "ses_1",
			agent: "orchestrator",
		};
		await before?.({ ...mcpEvent, status: "completed" });
		await after?.({ ...mcpEvent, status: "completed" });

		const pluginEvent = {
			id: "call-2",
			tool: "environment-mcp_env_git_select_worktree",
			info: {
				name: "env_git_select_worktree",
				options: { namespace: "environment-mcp" },
			},
			codemode: false,
			sessionID: "ses_1",
			agent: "orchestrator",
		};
		await before?.(pluginEvent);
		await after?.(pluginEvent);

		const skillEvent = {
			id: "evt-skill-1",
			created: Date.now(),
			type: "session.skill.activated",
			data: {
				sessionID: "ses_1",
				id: "openspec-apply-change",
				name: "openspec-apply-change",
				text: "secret skill text must not be stored",
			},
		};
		await emit(skillEvent);
		await emit(skillEvent);

		const reportTool = tools.get("plugin_metrics");
		expect(reportTool).toBeDefined();
		const result = await reportTool?.execute({ format: "json" });
		const report = JSON.parse(String(result?.content));
		expect(report.totals).toEqual({ mcp: 1, plugin: 1, skill: 1 });
		expect(report.mcp[0].name).toBe("environment-mcp.env_execute");
		expect(report.plugin[0].name).toBe("env_git_select_worktree");
		expect(report.skills[0].name).toBe("openspec-apply-change");
		const raw = await readMetricLines(dir);
		expect(raw.join("\n")).toContain("env_execute");
		expect(raw.join("\n")).not.toContain("secret skill text");

		await dispose();
		expect(disposed).toContain("tool");
		expect(disposed).toContain("hook:execute.before");
		expect(disposed).toContain("hook:execute.after");

		const blockedHooks = new Map<string, (event: unknown) => unknown>();
		const blockedPlugin = await metricsPlugin.setup({
			...context,
			options: { metricsDir: blocked },
			mcp: {
				async list() {
					return { data: [{ name: "environment-mcp" }] };
				},
			},
			tool: {
				...context.tool,
				async hook(name: string, callback: (event: unknown) => unknown) {
					blockedHooks.set(name, callback);
					return { async dispose() {} };
				},
			},
		} as never);
		await expect(
			Promise.resolve(
				blockedHooks.get("execute.before")?.({ ...mcpEvent, id: "call-3" }),
			),
		).resolves.toBeUndefined();
		await expect(
			Promise.resolve(
				blockedHooks.get("execute.after")?.({
					...mcpEvent,
					id: "call-3",
					status: "completed",
				}),
			),
		).resolves.toBeUndefined();
		if (typeof blockedPlugin !== "function")
			throw new Error("metrics plugin did not return a cleanup");
		await expect(blockedPlugin()).resolves.toBeUndefined();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
