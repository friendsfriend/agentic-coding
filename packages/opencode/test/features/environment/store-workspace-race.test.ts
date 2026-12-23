import { expect, test } from "bun:test";
import { createEnvironmentStore } from "../../../src/features/environment/views/store.ts";

const empty = <T>(repository: string, value: T) => ({ repository, ...value });

function snapshot(requested: string, family: string, app?: string) {
	return {
		requested,
		current: requested,
		primary: requested,
		repositoryFamily: family,
		prefix: "",
		workspaces: [
			{
				path: requested,
				directory: requested,
				detached: false,
				bare: false,
				main: true,
				current: true,
				browsed: false,
				authorized: Boolean(app),
				apps: app ? [{ id: app, directory: requested }] : [],
			},
		],
	};
}

function client(
	workspaces: (directory?: string) => Promise<unknown>,
	overrides: Readonly<Record<string, unknown>> = {},
) {
	return {
		async list() {
			return {
				apps: [],
				services: [],
				repositories: [],
				total: 0,
			};
		},
		async status() {
			return { owned: [] };
		},
		async history() {
			return { operations: [], total: 0, nextOffset: null };
		},
		async git() {
			return [];
		},
		workspaces,
		async gitBranches(repository: string) {
			return empty(repository, { branches: [], remoteBranches: [] });
		},
		async gitWorktrees(repository: string) {
			return empty(repository, { worktrees: [] });
		},
		async gitRemotes(repository: string) {
			return empty(repository, { remotes: [] });
		},
		async gitChanges(repository: string) {
			return empty(repository, { changes: [] });
		},
		async gitLog(repository: string) {
			return empty(repository, { commits: [] });
		},
		async gitTags(repository: string) {
			return empty(repository, { tags: [] });
		},
		async gitReflog(repository: string) {
			return empty(repository, { entries: [] });
		},
		async gitOperation() {
			return undefined;
		},
		...overrides,
	};
}

function gate<T>() {
	let release: ((value: T) => void) | undefined;
	let reject: ((reason: unknown) => void) | undefined;
	let start: (() => void) | undefined;
	const started = new Promise<void>((resolve) => {
		start = resolve;
	});
	const promise = new Promise<T>((resolve, rejectValue) => {
		release = resolve;
		reject = rejectValue;
	});
	const value = {
		started,
		promise,
		mark: () => start?.(),
		resolve: (result: T) => release?.(result),
		reject: (reason: unknown) => reject?.(reason),
	};
	return value;
}

test("late workspace discovery success cannot overwrite a fresh host directory", async () => {
	const pendingA = gate<unknown>();
	const fake = client(async (directory) => {
		if (directory === "/a") {
			pendingA.mark();
			return pendingA.promise;
		}
		return snapshot("/b", "/b/.git");
	});
	const store = createEnvironmentStore(fake as never);
	const discoveryA = store.loadWorkspaces("/a");
	await pendingA.started;
	await store.loadSessionGit("/b", undefined, true);
	expect(store.workspaces()?.repositoryFamily).toBe("/b/.git");
	pendingA.resolve(snapshot("/a", "/a/.git"));
	await discoveryA;
	expect(store.workspaces()?.repositoryFamily).toBe("/b/.git");
	expect(store.executionWorktree()).toBeUndefined();
});

test("late workspace discovery failure cannot clear a fresh host directory", async () => {
	const pendingA = gate<unknown>();
	const fake = client(async (directory) => {
		if (directory === "/a") {
			pendingA.mark();
			return pendingA.promise;
		}
		return snapshot("/b", "/b/.git");
	});
	const store = createEnvironmentStore(fake as never);
	const discoveryA = store.loadWorkspaces("/a");
	await pendingA.started;
	await store.loadSessionGit("/b", undefined, true);
	pendingA.reject(new Error("late failure"));
	await discoveryA;
	expect(store.workspaces()?.repositoryFamily).toBe("/b/.git");
});

test("late Git reads cannot overwrite a fresh session", async () => {
	const readA = gate<unknown>();
	const fake = client(
		async (directory) =>
			directory === "/b"
				? snapshot("/b", "/b/.git")
				: snapshot("/a", "/a/.git"),
		{
			async gitBranches(repository: string) {
				if (repository !== "/a")
					return { repository, branches: [], remoteBranches: [] };
				readA.mark();
				await readA.promise;
				return { repository, branches: [], remoteBranches: [] };
			},
		},
	);
	const store = createEnvironmentStore(fake as never);
	const first = store.loadSessionGit("/a", undefined, true);
	await readA.started;
	await store.loadSessionGit("/b", undefined, true);
	readA.resolve(undefined);
	await first;
	expect(store.branches()?.repository).toBe("/b");
	expect(store.busy()).toBe(false);
});

test("late Git read failure cannot clear a fresh session", async () => {
	const readA = gate<unknown>();
	const fake = client(
		async (directory) =>
			directory === "/b"
				? snapshot("/b", "/b/.git")
				: snapshot("/a", "/a/.git"),
		{
			async gitBranches(repository: string) {
				if (repository !== "/a")
					return { repository, branches: [], remoteBranches: [] };
				readA.mark();
				await readA.promise;
				return { repository, branches: [], remoteBranches: [] };
			},
		},
	);
	const store = createEnvironmentStore(fake as never);
	const first = store.loadSessionGit("/a", undefined, true);
	await readA.started;
	await store.loadSessionGit("/b", undefined, true);
	readA.reject(new Error("late read"));
	await first;
	expect(store.branches()?.repository).toBe("/b");
	expect(store.busy()).toBe(false);
});

test("a stale Git operation failure cannot clear a newer session busy state", async () => {
	const readA = gate<unknown>();
	const operationA = gate<unknown>();
	const readB = gate<unknown>();
	const fake = client(
		async (directory) =>
			directory === "/b"
				? snapshot("/b", "/b/.git")
				: snapshot("/a", "/a/.git"),
		{
			async gitBranches(repository: string) {
				if (repository === "/a") {
					readA.mark();
					await readA.promise;
					return { repository, branches: [], remoteBranches: [] };
				}
				readB.mark();
				await readB.promise;
				return { repository, branches: [], remoteBranches: [] };
			},
			async gitOperation(repository: string) {
				if (repository !== "/a") return undefined;
				operationA.mark();
				await operationA.promise;
				return undefined;
			},
		},
	);
	const store = createEnvironmentStore(fake as never);
	const first = store.loadSessionGit("/a", undefined, true);
	await readA.started;
	readA.resolve(undefined);
	await operationA.started;
	const second = store.loadSessionGit("/b", undefined, true);
	await readB.started;
	operationA.reject(new Error("late operation"));
	await first;
	expect(store.busy()).toBe(true);
	readB.resolve(undefined);
	await second;
	expect(store.busy()).toBe(false);
	expect(store.branches()?.repository).toBe("/b");
});

test("a workspace selection finishing after exit cannot restore old navigation", async () => {
	const git = gate<unknown>();
	const fake = client(async () => snapshot("/repo", "/repo/.git"), {
		async gitBranches() {
			git.mark();
			return git.promise;
		},
	});
	const store = createEnvironmentStore(fake as never);
	await store.loadWorkspaces("/repo");
	const selection = store.selectWorkspace(0);
	await git.started;
	store.selectTab("applications");
	git.resolve({ branches: [], remoteBranches: [] });
	await selection;
	expect(store.view()).toBe("table");
	expect(store.workspaceIndex()).toBe(0);
	expect(store.gitTab()).toBe("changes");
	expect(store.message()).toBeUndefined();
});

test("a late early-lookup failure cannot suspend a newer validated session binding", async () => {
	const familyGate = gate<unknown>();
	const app = {
		id: "api",
		repository: "/repo",
		kind: "app",
		defaults: {},
		targets: [],
	};
	const fake = client(
		async (directory) => {
			if (directory === "/repo/apps/api") {
				familyGate.mark();
				return familyGate.promise;
			}
			if (directory === "/other") return snapshot("/other", "/other/.git");
			return snapshot("/repo", "/repo/.git", "api");
		},
		{
			async list() {
				return { apps: [app], services: [], repositories: ["/repo"], total: 1 };
			},
		},
	);
	const store = createEnvironmentStore(fake as never);
	await store.load();
	await store.loadSessionGit("/repo", app, true);
	await store.loadWorkspaces("/repo");
	const late = store.loadSessionGit("/repo/apps/api");
	await familyGate.started;
	store.beginAppEdit();
	expect(store.view()).toBe("git");
	await store.loadWorkspaces();
	familyGate.reject(new Error("late lookup failure"));
	await late;
	store.beginAppEdit();
	expect(store.view()).toBe("config-write");
	expect(store.configRepository()).toBe("/repo");
	expect(store.error()).toBeUndefined();
	expect(store.busy()).toBe(false);
});
