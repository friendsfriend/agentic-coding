import { expect, spyOn, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import serverPlugin from "../../src/server.ts";

function createServerContext(
	options: Record<string, unknown>,
	directory: string,
	hooks?: {
		onToolTransform?: (callIndex: number) => void;
		onMcpReload?: () => Promise<void>;
	},
) {
	const disposed: string[] = [];
	const agents = new Map<string, Record<string, unknown>>();
	const skills: Array<Record<string, unknown>> = [];
	const tools: Array<Record<string, unknown>> = [];
	const mcpServers = new Map<string, Record<string, unknown>>();
	let reloadCount = 0;
	let toolTransformCalls = 0;

	const context = {
		options,
		location: { directory, project: { id: "proj-1" } },
		storage: {
			async get() {
				return undefined;
			},
			async set() {},
			async remove() {},
			async scan() {
				return { entries: [] };
			},
		},
		experimental: {
			automation: {
				async delete() {},
			},
		},
		rpc: {
			async register(def: { id: string }) {
				return {
					async dispose() {
						disposed.push(`rpc:${def.id}`);
					},
					events: {
						async emit() {},
					},
				};
			},
		},
		session: {
			async get() {
				return { location: { directory } };
			},
			async create() {
				return { id: "ses-child" };
			},
			async move() {},
			async prompt() {},
			async remove() {},
			async synthetic() {},
		},
		worktree: {
			async create() {
				return { directory };
			},
			async list() {
				return [];
			},
			async remove() {},
		},
		permission: {
			async hook() {
				return {
					async dispose() {
						disposed.push("permission");
					},
				};
			},
			async assert() {},
		},
		event: {
			async *subscribe({ signal }: { signal: AbortSignal }) {
				if (!signal.aborted) {
					await new Promise<void>((resolve) =>
						signal.addEventListener("abort", () => resolve(), { once: true }),
					);
				}
			},
		},
		agent: {
			async get() {
				return { data: { mode: "subagent" } };
			},
			async transform(
				callback: (editor: {
					update(
						id: string,
						fn: (agent: Record<string, unknown>) => void,
					): void;
				}) => void,
			) {
				callback({
					update(id, fn) {
						const record = agents.get(id) ?? { id };
						fn(record);
						agents.set(id, record);
					},
				});
				return {
					async dispose() {
						disposed.push("agent");
					},
				};
			},
		},
		skill: {
			async transform(
				callback: (editor: {
					add(skill: Record<string, unknown>): void;
				}) => void,
			) {
				callback({
					add(skill) {
						skills.push(skill);
					},
				});
				return {
					async dispose() {
						disposed.push("skill");
					},
				};
			},
		},
		mcp: {
			async transform(
				callback: (editor: {
					set(name: string, config: Record<string, unknown>): void;
				}) => void,
			) {
				callback({
					set(name, config) {
						mcpServers.set(name, config);
					},
				});
				return {
					async dispose() {
						disposed.push("mcp");
					},
				};
			},
			async reload() {
				reloadCount++;
				await hooks?.onMcpReload?.();
			},
			async list() {
				return { data: [] };
			},
		},
		tool: {
			async transform(
				callback: (editor: {
					list(): readonly unknown[];
					update(): void;
					add(tool: Record<string, unknown>): void;
				}) => void,
			) {
				const index = ++toolTransformCalls;
				hooks?.onToolTransform?.(index);
				callback({
					list: () => [],
					update() {},
					add(tool) {
						tools.push(tool);
					},
				});
				return {
					async dispose() {
						disposed.push(`tool:${index}`);
					},
				};
			},
			async hook() {
				return {
					async dispose() {
						disposed.push("tool.hook");
					},
				};
			},
		},
	};

	return {
		context,
		agents,
		skills,
		tools,
		mcpServers,
		disposed,
		getReloadCount: () => reloadCount,
	};
}

test("registers embedded agents/skills and tools, logs diagnostic and skips env integration on missing config", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-server-test-"));
	const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const missingConfig = join(dir, "missing-config");
		const harness = createServerContext(
			{ configDir: missingConfig, stateDir: join(dir, "state") },
			dir,
		);
		const dispose = await serverPlugin.setup(harness.context as never);

		expect([...harness.agents.keys()].sort()).toEqual([
			"orchestrator",
			"reviewer",
		]);
		for (const agent of harness.agents.values()) {
			expect(agent.model).toBeUndefined();
			expect(typeof agent.instructions).toBe("string");
			expect((agent.instructions as string).startsWith("---")).toBe(false);
		}
		expect(harness.skills.length).toBeGreaterThanOrEqual(17);
		for (const skill of harness.skills) {
			expect(skill.path).toBe(`skill://${skill.id}/SKILL.md`);
			expect((skill.content as string).startsWith("---")).toBe(false);
		}

		expect(harness.mcpServers.size).toBe(0);
		expect(harness.getReloadCount()).toBe(0);
		expect(warnSpy).toHaveBeenCalled();
		expect(String(warnSpy.mock.calls[0]?.[0])).toContain(
			"Environment MCP integration disabled",
		);

		const toolNames = harness.tools.map((tool) => tool.name);
		expect(toolNames).toContain("review_git");
		expect(toolNames).toContain("create_worktree");
		expect(toolNames).toContain("developer_review");
		expect(toolNames).toContain("design_review");
		expect(toolNames).toContain("plugin_metrics");
		expect(toolNames).not.toContain("env_git_select_worktree");

		await dispose?.();
		expect(harness.disposed).toContain("agent");
		expect(harness.disposed).toContain("skill");
	} finally {
		warnSpy.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("keeps server surfaces when metrics setup fails", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-server-metrics-failure-"));
	const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const harness = createServerContext(
			{
				configDir: join(dir, "missing-config"),
				stateDir: join(dir, "state"),
			},
			dir,
			{
				onToolTransform(callIndex) {
					if (callIndex === 5) throw new Error("metrics unavailable");
				},
			},
		);
		const dispose = await serverPlugin.setup(harness.context as never);
		const toolNames = harness.tools.map((tool) => tool.name);
		expect(toolNames).toContain("review_git");
		expect(toolNames).toContain("design_review");
		expect(toolNames).not.toContain("plugin_metrics");
		expect(
			warnSpy.mock.calls.some((call) =>
				String(call[0]).includes("Local metrics disabled"),
			),
		).toBe(true);
		await dispose?.();
	} finally {
		warnSpy.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("gates developerReview:false, designReview:false, environmentMcp:false, and metrics:false without warnings", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-server-gates-"));
	const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const harness = createServerContext(
			{
				developerReview: false,
				designReview: false,
				environmentMcp: false,
				metrics: false,
			},
			dir,
		);
		const dispose = await serverPlugin.setup(harness.context as never);
		const toolNames = harness.tools.map((tool) => tool.name);
		expect(toolNames).toContain("review_git");
		expect(toolNames).not.toContain("developer_review");
		expect(toolNames).not.toContain("design_review");
		expect(toolNames).not.toContain("plugin_metrics");
		expect(toolNames).not.toContain("env_git_select_worktree");
		expect(warnSpy).not.toHaveBeenCalled();
		await dispose?.();
	} finally {
		warnSpy.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("valid environment runtime registers MCP bridge, loads env server plugin, and cleans up in reverse", async () => {
	const dir = mkdtempSync(join(tmpdir(), "opencode-server-env-"));
	const repoPath = join(dir, "repo");
	mkdirSync(repoPath, { recursive: true });
	const repo = realpathSync(repoPath);
	const configDir = join(dir, "config");
	const stateDir = join(dir, "state");
	mkdirSync(configDir, { recursive: true, mode: 0o700 });
	writeFileSync(
		join(configDir, "config.json"),
		JSON.stringify({ repositories: [repo] }),
		{ mode: 0o600 },
	);
	writeFileSync(
		join(configDir, "environments.json"),
		JSON.stringify({ version: 1, projects: [] }),
		{ mode: 0o600 },
	);
	const binary = join(dir, "fake-env-mcp");
	writeFileSync(binary, "#!/bin/sh\nexit 0\n", { mode: 0o755 });

	const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (
		input: string | URL | Request,
	) => {
		const url = String(input);
		if (url.endsWith("/capabilities")) {
			return new Response(JSON.stringify({ actions: [] }), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}
		if (url.endsWith("/mcp")) {
			return new Response(null, { status: 503 });
		}
		throw new Error(`Unexpected fetch: ${url}`);
	}) as typeof fetch);

	try {
		const harness = createServerContext(
			{ configDir, stateDir, binary, port: 41099 },
			repo,
		);
		const dispose = await serverPlugin.setup(harness.context as never);

		const bridge = harness.mcpServers.get("environment-mcp");
		expect(bridge).toBeDefined();
		expect(bridge?.type).toBe("local");
		expect((bridge?.command as string[] | undefined)?.[0]).toBe(binary);
		expect(harness.getReloadCount()).toBe(1);
		expect(harness.tools.map((tool) => tool.name)).toContain(
			"env_git_select_worktree",
		);

		await dispose?.();
		expect(harness.disposed).toContain("mcp");
		expect(harness.getReloadCount()).toBe(2);
		expect(harness.disposed.indexOf("mcp")).toBeLessThan(
			harness.disposed.indexOf("agent"),
		);
	} finally {
		fetchSpy.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});
