import { describe, expect, test } from "bun:test";
import {
	createGitWorktreeSelection,
	type GitWorktreeSelectionSnapshot,
	worktreeCreationPath,
	worktreeFamilyUnavailable,
	worktreePathInFamily,
	worktreePathsFromResult,
	worktreePrimaryPathFromResult,
	worktreePrunePrompt,
} from "../../../src/features/environment/git-worktree.ts";
import { uiCapabilityRpc } from "../../../src/features/environment/ui-rpc.ts";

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
		const stored = new Map<string, unknown>();
		const changes: string[] = [];
		const selection = createGitWorktreeSelection({
			sessionDirectory: async (sessionID) => sessions.get(sessionID),
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, snapshot) => {
				if (!snapshot.worktree && snapshot.recent.length === 0)
					stored.delete(sessionID);
				else stored.set(sessionID, snapshot);
			},
			onChange: (_sessionID, state) => changes.push(state.directory),
		});
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: [],
		});
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
			recent: ["/repo/linked"],
		});
		expect(stored.get("s1")).toEqual({
			worktree: "/repo/linked",
			recent: ["/repo/linked"],
		});
		expect(changes).toEqual(["/repo/linked"]);
		await expect(selection.set("s1", "/other/linked")).rejects.toThrow(
			"repository family",
		);
		expect(stored.get("s1")).toEqual({
			worktree: "/repo/linked",
			recent: ["/repo/linked"],
		});
		await selection.clear("s1");
		expect(stored.has("s1")).toBe(false);
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
			recent: ["/repo/linked"],
		});
		expect(await selection.set("s1", null)).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: ["/repo/linked"],
		});
		expect(stored.get("s1")).toEqual({
			worktree: null,
			recent: ["/repo/linked"],
		});
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
			recent: ["/repo/linked"],
		});
		await selection.forget("s1");
		expect(stored.has("s1")).toBe(false);
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: [],
		});

		stored.set("s1", "/removed/worktree");
		const reloaded = createGitWorktreeSelection({
			sessionDirectory: async (sessionID) => sessions.get(sessionID),
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, snapshot) => {
				if (!snapshot.worktree && snapshot.recent.length === 0)
					stored.delete(sessionID);
				else stored.set(sessionID, snapshot);
			},
		});
		expect(await reloaded.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: [],
		});
		expect(stored.has("s1")).toBe(false);
	});

	test("orders recently used worktrees first and keeps them when resetting", async () => {
		const stored = new Map<string, unknown>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => [
				"/repo/main",
				"/repo/a",
				"/repo/b",
				"/repo/c",
			],
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, snapshot) => {
				if (!snapshot.worktree && snapshot.recent.length === 0)
					stored.delete(sessionID);
				else stored.set(sessionID, snapshot);
			},
		});
		await selection.set("s1", "/repo/a");
		await selection.set("s1", "/repo/b");
		expect(await selection.set("s1", "/repo/a")).toMatchObject({
			worktree: "/repo/a",
			recent: ["/repo/a", "/repo/b"],
		});
		expect(await selection.set("s1", "/repo/c")).toMatchObject({
			worktree: "/repo/c",
			recent: ["/repo/c", "/repo/a", "/repo/b"],
		});
		expect(await selection.set("s1", null)).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: ["/repo/c", "/repo/a", "/repo/b"],
		});
		const reloaded = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => [
				"/repo/main",
				"/repo/a",
				"/repo/b",
				"/repo/c",
			],
			load: async (sessionID) => stored.get(sessionID),
			save: async () => {},
		});
		expect(await reloaded.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: ["/repo/c", "/repo/a", "/repo/b"],
		});
	});

	test("shares in-flight loads and keeps stored MRU history when a selection wins", async () => {
		const stored = new Map<string, unknown>();
		let loadCalls = 0;
		const pending = Promise.withResolvers<string | undefined>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async () => {
				loadCalls += 1;
				return pending.promise;
			},
			save: async (sessionID, snapshot) => {
				if (!snapshot.worktree && snapshot.recent.length === 0)
					stored.delete(sessionID);
				else stored.set(sessionID, snapshot);
			},
		});
		const first = selection.state("s1");
		const second = selection.state("s1");
		expect(await selection.set("s1", "/repo/linked")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
			recent: ["/repo/linked"],
		});
		pending.resolve("/repo/main");
		expect(await Promise.all([first, second])).toEqual([
			{
				sessionDirectory: "/repo/main",
				worktree: "/repo/linked",
				directory: "/repo/linked",
				recent: ["/repo/linked", "/repo/main"],
			},
			{
				sessionDirectory: "/repo/main",
				worktree: "/repo/linked",
				directory: "/repo/linked",
				recent: ["/repo/linked", "/repo/main"],
			},
		]);
		expect(loadCalls).toBe(1);
		expect(stored.get("s1")).toEqual({
			worktree: "/repo/linked",
			recent: ["/repo/linked", "/repo/main"],
		});
	});

	test("reconciles loaded history without invalidating an in-flight selection", async () => {
		const loadStarted = Promise.withResolvers<void>();
		const pendingLoad = Promise.withResolvers<string | undefined>();
		const secondListStarted = Promise.withResolvers<void>();
		const releaseSecondList = Promise.withResolvers<void>();
		const reconciled = Promise.withResolvers<void>();
		let listCalls = 0;
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => {
				listCalls += 1;
				if (listCalls === 2) {
					secondListStarted.resolve();
					await releaseSecondList.promise;
				}
				return ["/repo/main", "/repo/a", "/repo/b", "/repo/c"];
			},
			load: async () => {
				loadStarted.resolve();
				return pendingLoad.promise;
			},
			save: async () => {},
			onChange: (_sessionID, state) => {
				if (state.worktree === "/repo/a" && state.recent.includes("/repo/c"))
					reconciled.resolve();
			},
		});
		void selection.state("s1");
		await loadStarted.promise;
		expect(await selection.set("s1", "/repo/a")).toMatchObject({
			worktree: "/repo/a",
			recent: ["/repo/a"],
		});
		const secondSet = selection.set("s1", "/repo/b");
		await secondListStarted.promise;
		pendingLoad.resolve("/repo/c");
		await reconciled.promise;
		releaseSecondList.resolve();
		const expected = {
			sessionDirectory: "/repo/main",
			worktree: "/repo/b",
			directory: "/repo/b",
			recent: ["/repo/b", "/repo/a", "/repo/c"],
		};
		expect(await secondSet).toEqual(expected);
		expect(await selection.state("s1")).toEqual(expected);
	});

	test("keeps reconciled history when it lands during worktree matching", async () => {
		const loadStarted = Promise.withResolvers<void>();
		const pendingLoad = Promise.withResolvers<string | undefined>();
		const matchingStarted = Promise.withResolvers<void>();
		const releaseMatching = Promise.withResolvers<void>();
		const reconciled = Promise.withResolvers<void>();
		let gated = false;
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => [
				"/repo/main",
				"/repo/a",
				"/repo/b",
				"/repo/c",
			],
			canonicalize: async (value) => {
				if (gated && value === "/repo/a") {
					gated = false;
					matchingStarted.resolve();
					await releaseMatching.promise;
				}
				return value;
			},
			load: async () => {
				loadStarted.resolve();
				return pendingLoad.promise;
			},
			save: async () => {},
			onChange: (_sessionID, state) => {
				if (state.worktree === "/repo/a" && state.recent.includes("/repo/c"))
					reconciled.resolve();
			},
		});
		void selection.state("s1");
		await loadStarted.promise;
		expect(await selection.set("s1", "/repo/a")).toMatchObject({
			worktree: "/repo/a",
			recent: ["/repo/a"],
		});
		gated = true;
		const pendingSet = selection.set("s1", "/repo/b");
		await matchingStarted.promise;
		pendingLoad.resolve("/repo/c");
		await reconciled.promise;
		releaseMatching.resolve();
		const expected = {
			sessionDirectory: "/repo/main",
			worktree: "/repo/b",
			directory: "/repo/b",
			recent: ["/repo/b", "/repo/a", "/repo/c"],
		};
		expect(await pendingSet).toEqual(expected);
		expect(await selection.state("s1")).toEqual(expected);
	});

	test("forget invalidates an in-flight load for later state reads", async () => {
		const loadStarted = Promise.withResolvers<void>();
		const pendingLoad = Promise.withResolvers<string | undefined>();
		const saved: GitWorktreeSelectionSnapshot[] = [];
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => ["/repo/main", "/repo/linked"],
			load: async () => {
				loadStarted.resolve();
				return pendingLoad.promise;
			},
			save: async (_sessionID, snapshot) => {
				saved.push({
					worktree: snapshot.worktree,
					recent: [...snapshot.recent],
				});
			},
		});
		const first = selection.state("s1");
		await loadStarted.promise;
		await selection.forget("s1");
		const afterForget = selection.state("s1");
		pendingLoad.resolve("/repo/linked");
		const empty = {
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: [],
		};
		expect(await Promise.all([first, afterForget])).toEqual([empty, empty]);
		expect(
			saved.every(
				(snapshot) =>
					snapshot.worktree === null && snapshot.recent.length === 0,
			),
		).toBe(true);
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
			recent: ["/link/linked"],
		});
		expect(await selection.set("s1", "/link/linked")).toEqual({
			sessionDirectory: "/link/main",
			worktree: "/link/linked",
			directory: "/link/linked",
			recent: ["/link/linked"],
		});
		await expect(selection.set("s1", "/real/other")).rejects.toThrow(
			"repository family",
		);
	});

	test("keeps a saved selection when family inspection is unavailable", async () => {
		let unavailable = false;
		const stored = new Map<string, unknown>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: async () => {
				if (unavailable) throw new Error("unavailable");
				return ["/repo/main", "/repo/linked"];
			},
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, snapshot) => {
				if (!snapshot.worktree && snapshot.recent.length === 0)
					stored.delete(sessionID);
				else stored.set(sessionID, snapshot);
			},
		});
		await selection.set("s1", "/repo/linked");
		unavailable = true;
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: null,
			directory: "/repo/main",
			recent: ["/repo/linked"],
		});
		expect(stored.get("s1")).toEqual({
			worktree: "/repo/linked",
			recent: ["/repo/linked"],
		});
		unavailable = false;
		expect(await selection.state("s1")).toEqual({
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
			recent: ["/repo/linked"],
		});
	});

	test("does not restore a selection when the session changes during set", async () => {
		const listed = Promise.withResolvers<void>();
		const family = Promise.withResolvers<readonly string[]>();
		const stored = new Map<string, unknown>();
		const selection = createGitWorktreeSelection({
			sessionDirectory: async () => "/repo/main",
			listWorktrees: () => {
				listed.resolve();
				return family.promise;
			},
			load: async (sessionID) => stored.get(sessionID),
			save: async (sessionID, snapshot) => {
				if (!snapshot.worktree && snapshot.recent.length === 0)
					stored.delete(sessionID);
				else stored.set(sessionID, snapshot);
			},
		});
		const setting = selection.set("s1", "/repo/linked");
		await listed.promise;
		await selection.clear("s1");
		family.resolve(["/repo/main", "/repo/linked"]);
		await expect(setting).rejects.toThrow("Session changed");
		expect(stored.has("s1")).toBe(false);
	});

	test("resolves the primary worktree and prepares a confirmation-first prune task", () => {
		expect(
			worktreePrimaryPathFromResult({
				worktrees: [
					{ path: "/repo/wt", main: false },
					{ path: "/repo/main", main: true },
				],
			}),
		).toBe("/repo/main");
		expect(worktreePrimaryPathFromResult({ worktrees: [] })).toBeUndefined();
		const prompt = worktreePrunePrompt("/repo/main");
		expect(prompt).toContain("/repo/main");
		expect(prompt).toContain("worktrees to keep");
		expect(prompt).toContain("confirm");
	});

	test("shared GUI RPC schema accepts worktree state and events", () => {
		const state = {
			sessionDirectory: "/repo/main",
			worktree: "/repo/linked",
			directory: "/repo/linked",
			recent: ["/repo/linked", "/repo/main"],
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
			uiCapabilityRpc.methods.pruneGitWorktrees.input.parse({
				sessionID: "s1",
			}),
		).toEqual({ sessionID: "s1" });
		expect(
			uiCapabilityRpc.methods.pruneGitWorktrees.output.parse({
				sessionID: "child",
				directory: "/repo/main",
			}),
		).toEqual({ sessionID: "child", directory: "/repo/main" });
		expect(
			uiCapabilityRpc.events["git-worktree"].schema.parse({
				sessionID: "s1",
				...state,
			}),
		).toEqual({ sessionID: "s1", ...state });
	});
});
