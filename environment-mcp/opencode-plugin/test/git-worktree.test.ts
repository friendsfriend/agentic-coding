import { describe, expect, test } from "bun:test";
import {
	createGitWorktreeSelection,
	worktreeCreationPath,
	worktreeFamilyUnavailable,
	worktreePathInFamily,
	worktreePathsFromResult,
} from "../src/git-worktree.ts";
import { uiCapabilityRpc } from "../src/ui-rpc.ts";

describe("git worktree selection rules", () => {
	test("derives automatic selection only from successful worktree creation", () => {
		expect(
			worktreeCreationPath({
				tools: ["create_worktree"],
				input: {},
				output: { directory: "/repo/linked" },
			}),
		).toBe("/repo/linked");
		expect(
			worktreeCreationPath({
				tools: ["start_agent"],
				input: { agent: "general", worktree: { name: "review" } },
				output: {
					sessionID: "child",
					directory: "/repo/review-wt",
					status: "running",
				},
			}),
		).toBe("/repo/review-wt");
		expect(
			worktreeCreationPath({
				tools: ["start_agent"],
				input: { agent: "general", directory: "/repo/linked" },
				output: {
					sessionID: "child",
					directory: "/repo/linked",
					status: "running",
				},
			}),
		).toBeUndefined();
		expect(
			worktreeCreationPath({
				tools: ["environment-mcp.env_git_action"],
				input: {
					action: "worktree-add",
					path: "/repo/from-git",
					branch: "feature",
					create: true,
				},
				output: {
					content: [
						{
							type: "text",
							text: JSON.stringify({
								status: "completed",
								path: "/repo/from-git",
							}),
						},
					],
					structuredContent: {
						status: "completed",
						path: "/repo/from-git",
					},
				},
			}),
		).toBe("/repo/from-git");
		expect(
			worktreeCreationPath({
				tools: ["env_git_action"],
				input: {
					action: "worktree-add",
					path: "/repo/from-git",
					branch: "feature",
					create: true,
				},
				output: { status: "refused", reason: "path-exists" },
			}),
		).toBeUndefined();
		expect(
			worktreeCreationPath({
				tools: ["env_git_action"],
				input: { action: "fetch" },
				output: { status: "completed" },
			}),
		).toBeUndefined();
	});

	test("matches only worktrees in the repository family and keeps family paths", () => {
		const paths = worktreePathsFromResult({
			repository: "/repo/main",
			worktrees: [
				{ path: "/repo/main", current: true },
				{ path: "/repo/linked/" },
				{ branch: "missing-path" },
			],
		});
		expect(paths).toEqual(["/repo/main", "/repo/linked/"]);
		expect(worktreePathInFamily(paths, "/repo/linked")).toBe("/repo/linked");
		expect(worktreePathInFamily(paths, "/other/linked")).toBeUndefined();
		expect(worktreePathInFamily(paths, "relative/linked")).toBeUndefined();
		expect(
			worktreeFamilyUnavailable({
				repository: "/repo/main",
				worktrees: [],
				note: "unavailable",
			}),
		).toBe(true);
		expect(
			worktreeFamilyUnavailable({
				repository: "/repo/main",
				worktrees: [{ path: "/repo/main" }],
			}),
		).toBe(false);
	});

	test("selects, validates and clears session worktrees with persistence", async () => {
		const sessions = new Map([["s1", "/repo/main"]]);
		const stored = new Map<string, string>();
		const changes: string[] = [];
		const selection = createGitWorktreeSelection({
			sessionDirectory: async (sessionID) => sessions.get(sessionID),
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, worktree) => {
				if (worktree) stored.set(sessionID, worktree);
				else stored.delete(sessionID);
			},
			onChange: (_sessionID, state) => changes.push(state.directory),
		});
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
		});
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
		});
		expect(stored.get("s1")).toBe("/repo/linked");
		expect(changes).toEqual(["/repo/linked"]);
		await expect(selection.set("s1", "/other/linked")).rejects.toThrow(
			"repository family",
		);
		expect(stored.get("s1")).toBe("/repo/linked");
		await selection.clear("s1");
		expect(stored.has("s1")).toBe(false);
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
		});
		expect(await selection.set("s1", null)).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
		});
		expect(stored.has("s1")).toBe(false);
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
		});
		await selection.forget("s1");
		expect(stored.has("s1")).toBe(false);
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
		});

		stored.set("s1", "/removed/worktree");
		const reloaded = createGitWorktreeSelection({
			sessionDirectory: async (sessionID) => sessions.get(sessionID),
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, worktree) => {
				if (worktree) stored.set(sessionID, worktree);
				else stored.delete(sessionID);
			},
		});
		expect(await reloaded.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
		});
		expect(stored.has("s1")).toBe(false);
	});

	test("shares in-flight loads and ignores a load that resolves after a selection", async () => {
		const stored = new Map<string, string>();
		let loadCalls = 0;
		const pending = Promise.withResolvers<string | undefined>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async () => {
				loadCalls += 1;
				return pending.promise;
			},
			save: async (sessionID, worktree) => {
				if (worktree) stored.set(sessionID, worktree);
				else stored.delete(sessionID);
			},
		});
		const first = selection.state("s1");
		const second = selection.state("s1");
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
		});
		pending.resolve("/repo/main");
		expect(await Promise.all([first, second])).toEqual([
			{
				sessionDirectory: "/repo/main",
				worktree: "/repo/linked",
				directory: "/repo/linked",
			},
			{
				sessionDirectory: "/repo/main",
				worktree: "/repo/linked",
				directory: "/repo/linked",
			},
		]);
		expect(loadCalls).toBe(1);
		expect(stored.get("s1")).toBe("/repo/linked");
	});

	test("canonicalizes candidates and family entries before matching", async () => {
		const aliases = new Map([
			["/link/main", "/real/main"],
			["/link/linked", "/real/linked"],
		]);
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/link/main",
			listWorktrees: async () => ["/real/main", "/link/linked"],
			canonicalize: async (value) => aliases.get(value) ?? value,
			load: async () => "/link/linked",
			save: async () => {},
		});
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/link/main",
			worktree: "/link/linked",
			directory: "/link/linked",
		});
		expect(await selection.set("s1", "/link/linked")).toEqual({
			sessionDirectory: "/link/main",
			worktree: "/link/linked",
			directory: "/link/linked",
		});
		await expect(selection.set("s1", "/real/other")).rejects.toThrow(
			"repository family",
		);
	});

	test("keeps a saved selection when family inspection is unavailable", async () => {
		let unavailable = false;
		const stored = new Map<string, string>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => {
				if (unavailable) throw new Error("unavailable");
				return ["/repo/main", "/repo/linked"];
			},
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, worktree) => {
				if (worktree) stored.set(sessionID, worktree);
				else stored.delete(sessionID);
			},
		});
		await selection.set("s1", "/repo/linked");
		unavailable = true;
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
		});
		expect(stored.get("s1")).toBe("/repo/linked");
		unavailable = false;
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
		});
	});

	test("does not restore a selection when the session changes during set", async () => {
		const listed = Promise.withResolvers<void>();
		const family = Promise.withResolvers<readonly string[]>();
		const stored = new Map<string, string>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: () => {
				listed.resolve();
				return family.promise;
			},
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, worktree) => {
				if (worktree) stored.set(sessionID, worktree);
				else stored.delete(sessionID);
			},
		});
		const setting = selection.set("s1", "/repo/linked");
		await listed.promise;
		await selection.clear("s1");
		family.resolve(["/repo/main", "/repo/linked"]);
		await expect(setting).rejects.toThrow("Session changed");
		expect(stored.has("s1")).toBe(false);
	});

	test("shared GUI RPC schema accepts worktree state and events", () => {
		const state = {
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
		};
		expect(uiCapabilityRpc.methods.gitWorktree.output.parse(state)).toEqual(
			state,
		);
		expect(
			uiCapabilityRpc.methods.selectGitWorktree.input.parse({
				sessionID: "s1",
				path: null,
			}),
		).toEqual({ sessionID: "s1", path: null });
		expect(
			uiCapabilityRpc.events["git-worktree"].schema.parse({
				sessionID: "s1",
				...state,
			}),
		).toEqual({ sessionID: "s1", ...state });
	});
});
