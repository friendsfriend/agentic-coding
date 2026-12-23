import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../../../src/features/environment/server.ts";

type WorktreeState = {
	readonly sessionDirectory: string;
	readonly worktree: string | null;
	readonly directory: string;
	readonly recent: readonly string[];
};

test("server plugin selects, validates and auto-switches session worktrees", async () => {
	const directory = await mkdtemp(join(tmpdir(), "git-worktree-plugin-"));
	const tokenFile = join(directory, "token");
	await writeFile(tokenFile, "a".repeat(32), { mode: 0o600 });
	const family = ["/repo/main", "/repo/wt", "/repo/wt2", "/repo/wt3"];
	let familyUnavailable = false;
	const fetchMock = spyOn(globalThis, "fetch").mockImplementation((async (
		input: string | URL | Request,
	) => {
		const url = String(input);
		if (url.includes("/capabilities/env_git_worktrees")) {
			return new Response(
				JSON.stringify({
					result: {
						repository: "/repo/main",
						worktrees: familyUnavailable
							? []
							: family.map((path, index) => ({
									path,
									...(index === 0 ? { main: true } : {}),
								})),
						...(familyUnavailable ? { note: "unavailable" } : {}),
					},
				}),
				{ headers: { "content-type": "application/json" } },
			);
		}
		if (url.endsWith("/mcp")) return new Response(null, { status: 503 });
		throw new Error(`Unexpected fetch ${url}`);
	}) as typeof fetch);
	const stored = new Map<string, unknown>();
	const events: { name: string; payload: Record<string, unknown> }[] = [];
	const addedTools: {
		name: string;
		options?: { namespace?: string };
		execute(
			input: unknown,
			call: { sessionID: string; signal?: AbortSignal },
		): Promise<{ output?: unknown }>;
	}[] = [];
	let uiHandlers:
		| {
				gitWorktree(
					input: { sessionID: string },
					context: { signal: AbortSignal },
				): Promise<WorktreeState>;
				selectGitWorktree(
					input: { sessionID: string; path: string | null },
					context: { signal: AbortSignal },
				): Promise<WorktreeState>;
				pruneGitWorktrees(
					input: { sessionID: string },
					context: { signal: AbortSignal },
				): Promise<{ sessionID: string; directory: string }>;
		  }
		| undefined;
	let afterTool:
		| ((event: Record<string, unknown>) => Promise<void> | void)
		| undefined;
	const createdSessions: Record<string, unknown>[] = [];
	const promptedSessions: { sessionID: string; text: string }[] = [];
	type Context = Parameters<typeof plugin.setup>[0];
	const fake = {
		options: { url: "http://127.0.0.1:45555", tokenFile },
		storage: {
			async get(key: string) {
				return stored.get(key);
			},
			async set(key: string, value: unknown) {
				stored.set(key, value);
			},
			async remove(key: string) {
				stored.delete(key);
			},
			async scan() {
				return {
					entries: [...stored].map(([key, value]) => ({ key, value })),
				};
			},
		},
		rpc: {
			async register(
				definition: { id?: string },
				handlers: Record<string, (...args: never[]) => Promise<unknown>>,
			) {
				if (definition.id === "environment-ui-v1")
					uiHandlers = handlers as unknown as typeof uiHandlers;
				return {
					async dispose() {},
					events: {
						async emit(name: string, payload: Record<string, unknown>) {
							events.push({ name, payload });
						},
					},
				};
			},
		},
		session: {
			async get() {
				return { location: { directory: "/repo/main" } };
			},
			async create(input: Record<string, unknown>) {
				createdSessions.push(input);
				return { id: "prune-session" };
			},
			async prompt(input: { sessionID: string; text: string }) {
				promptedSessions.push(input);
				return {};
			},
			async remove() {},
			async synthetic() {},
		},
		experimental: { automation: { async delete() {} } },
		event: {
			async *subscribe({ signal }: { signal: AbortSignal }) {
				if (!signal.aborted)
					await new Promise<void>((resolve) =>
						signal.addEventListener("abort", () => resolve(), { once: true }),
					);
			},
		},
		tool: {
			async transform(callback: (editor: unknown) => void) {
				callback({
					list: () => [],
					update() {},
					add(tool: (typeof addedTools)[number]) {
						addedTools.push(tool);
					},
				});
				return { async dispose() {} };
			},
			async hook(
				name: string,
				callback: (event: Record<string, unknown>) => Promise<void> | void,
			) {
				expect(name).toBe("execute.after");
				afterTool = callback;
				return { async dispose() {} };
			},
		},
	} as unknown as Context;
	const unload = await plugin.setup(fake);
	const call = { signal: new AbortController().signal };
	try {
		const tool = addedTools[0];
		expect(tool?.name).toBe("env_git_select_worktree");
		expect(tool?.options?.namespace).toBe("environment-mcp");
		expect(uiHandlers).toBeDefined();
		expect(afterTool).toBeDefined();

		expect(
			await tool?.execute({ path: "/repo/wt" }, { sessionID: "s1" }),
		).toMatchObject({
			output: { directory: "/repo/wt", worktree: "/repo/wt" },
		});
		expect(await uiHandlers?.gitWorktree({ sessionID: "s1" }, call)).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/wt",
			directory: "/repo/wt",
			recent: ["/repo/wt"],
		});
		expect(stored.get("git-worktree/s1")).toEqual({
			worktree: "/repo/wt",
			recent: ["/repo/wt"],
		});
		expect(events.at(-1)).toMatchObject({
			name: "git-worktree",
			payload: {
				sessionID: "s1",
				worktree: "/repo/wt",
				directory: "/repo/wt",
			},
		});
		familyUnavailable = true;
		expect(await uiHandlers?.gitWorktree({ sessionID: "s1" }, call)).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: ["/repo/wt"],
		});
		expect(stored.get("git-worktree/s1")).toEqual({
			worktree: "/repo/wt",
			recent: ["/repo/wt"],
		});
		familyUnavailable = false;
		expect(await uiHandlers?.gitWorktree({ sessionID: "s1" }, call)).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/wt",
			directory: "/repo/wt",
			recent: ["/repo/wt"],
		});
		expect(
			await uiHandlers?.pruneGitWorktrees({ sessionID: "s1" }, call),
		).toEqual({
			sessionID: "prune-session",
			directory: "/repo/main",
		});
		expect(createdSessions.at(-1)).toEqual({
			location: { directory: "/repo/main" },
			title: "Prune merged worktrees",
		});
		expect(promptedSessions.at(-1)?.sessionID).toBe("prune-session");
		expect(promptedSessions.at(-1)?.text).toContain("/repo/main");
		expect(promptedSessions.at(-1)?.text).toContain("worktrees to keep");
		expect(promptedSessions.at(-1)?.text).toContain("confirm");
		await expect(
			tool?.execute({ path: "/elsewhere/wt" }, { sessionID: "s1" }),
		).rejects.toThrow("repository family");
		await expect(
			uiHandlers?.selectGitWorktree(
				{ sessionID: "s1", path: "/elsewhere/wt" },
				call,
			),
		).rejects.toThrow("repository family");

		await afterTool?.({
			tool: "create_worktree",
			info: { name: "create_worktree" },
			sessionID: "s1",
			input: {},
			status: "completed",
			result: { output: { directory: "/repo/wt2" } },
		});
		expect(
			await uiHandlers?.gitWorktree({ sessionID: "s1" }, call),
		).toMatchObject({
			worktree: "/repo/wt2",
			directory: "/repo/wt2",
			recent: ["/repo/wt2", "/repo/wt"],
		});
		await afterTool?.({
			tool: "env_git_action",
			info: { name: "env_git_action" },
			sessionID: "s1",
			input: {
				action: "worktree-add",
				path: "/repo/wt",
				branch: "main",
				create: false,
			},
			status: "completed",
			result: { output: { status: "refused", reason: "path-exists" } },
		});
		expect(
			await uiHandlers?.gitWorktree({ sessionID: "s1" }, call),
		).toMatchObject({
			worktree: "/repo/wt2",
		});
		await afterTool?.({
			tool: "start_agent",
			info: { name: "start_agent" },
			sessionID: "s1",
			input: { agent: "general", worktree: { name: "review" } },
			status: "completed",
			result: {
				output: {
					sessionID: "child",
					directory: "/repo/wt3",
					status: "running",
				},
			},
		});
		expect(
			await uiHandlers?.gitWorktree({ sessionID: "s1" }, call),
		).toMatchObject({
			worktree: "/repo/wt3",
			directory: "/repo/wt3",
			recent: ["/repo/wt3", "/repo/wt2", "/repo/wt"],
		});
		expect(
			await uiHandlers?.selectGitWorktree(
				{ sessionID: "s1", path: null },
				call,
			),
		).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: ["/repo/wt3", "/repo/wt2", "/repo/wt"],
		});
		expect(stored.get("git-worktree/s1")).toEqual({
			worktree: null,
			recent: ["/repo/wt3", "/repo/wt2", "/repo/wt"],
		});
	} finally {
		await unload();
		fetchMock.mockRestore();
		await rm(directory, { recursive: true, force: true });
	}
});
