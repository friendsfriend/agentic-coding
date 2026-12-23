import { expect, test } from "bun:test";
import { createEnvironmentStore } from "../../../src/features/environment/views/store.ts";

const emptyBranches = (repository: string) => ({
	repository,
	branches: [],
	remoteBranches: [],
});
const emptyRemotes = (repository: string) => ({ repository, remotes: [] });
const emptyChanges = (repository: string) => ({ repository, changes: [] });
const emptyLog = (repository: string) => ({ repository, commits: [] });
const emptyTags = (repository: string) => ({ repository, tags: [] });
const emptyReflog = (repository: string) => ({ repository, entries: [] });

test("store workspace selection routes execution to the worktree root and switches the Changes tab", async () => {
	const snapshot = {
		requested: "/repo",
		current: "/repo",
		primary: "/repo",
		repositoryFamily: "/repo/.git",
		prefix: "",
		workspaces: [
			{
				path: "/repo",
				directory: "/repo",
				detached: false,
				bare: false,
				main: true,
				current: true,
				browsed: false,
				authorized: true,
				apps: [{ id: "api", directory: "/repo" }],
			},
			{
				path: "/repo/worktrees/change",
				directory: "/repo/worktrees/change",
				branch: "change",
				detached: false,
				bare: false,
				main: false,
				current: false,
				browsed: true,
				authorized: true,
				apps: [{ id: "api", directory: "/repo/worktrees/change/apps/api" }],
			},
		],
	};
	const defaultTarget = {
		id: "api-run",
		action: "run",
		runtime: "compose",
		serviceImages: {},
		dependsOn: [],
		prerequisites: [],
		endpoints: {},
		endpointServices: {},
	};
	const configuredApp = {
		id: "api",
		repository: "/repo",
		kind: "app",
		defaults: { run: "api-run" },
		targets: [
			defaultTarget,
			{ ...defaultTarget, id: "api-alt", profile: "alternate" },
		],
	};
	const stopCalls: {
		app: string;
		repository?: string;
		worktree?: string;
	}[] = [];
	const executionCalls: unknown[] = [];
	let inventoryRepository = configuredApp.repository;
	let workspaceLookupFails = false;
	const client = {
		async execute(
			app: string,
			target: string,
			worktree?: string,
			repository?: string,
		) {
			executionCalls.push({ app, target, worktree, repository });
			return {
				operation: { id: "operation", state: "completed" },
				receipt: null,
			};
		},
		async stop(app: string, repository?: string, worktree?: string) {
			stopCalls.push({ app, repository, worktree });
			return { stopped: [], remaining: 1 };
		},
		async list() {
			return {
				apps: [{ ...configuredApp, repository: inventoryRepository }],
				services: [],
				repositories: ["/repo"],
				total: 1,
			};
		},
		async status() {
			return {
				owned: [
					{
						id: "main",
						app: "api",
						kind: "container",
						runtimeId: "a".repeat(64),
						workspace: "/repo",
						instance: "/repo",
						createdAt: 1,
					},
					{
						id: "linked",
						app: "api",
						kind: "container",
						runtimeId: "b".repeat(64),
						workspace: "/repo/worktrees/change/apps/api",
						instance: "/repo/worktrees/change/apps/api",
						createdAt: 2,
					},
				],
			};
		},
		async history() {
			return { operations: [], total: 0, nextOffset: null };
		},
		async git() {
			return [];
		},
		async workspaces(directory?: string, browsed?: string) {
			if (workspaceLookupFails) throw new Error("discovery unavailable");
			if (directory?.startsWith("/other")) {
				return {
					requested: "/other",
					current: "/other",
					primary: "/other",
					repositoryFamily: "/other/.git",
					prefix: "",
					workspaces: [
						{
							path: "/other",
							directory: "/other",
							detached: false,
							bare: false,
							main: true,
							current: true,
							browsed: false,
							authorized: false,
							apps: [],
						},
					],
				};
			}
			if (browsed === "/repo") {
				return {
					...snapshot,
					workspaces: snapshot.workspaces.map((workspace) => ({
						...workspace,
						browsed: workspace.path === "/repo",
					})),
				};
			}
			if (directory === "/repo/worktrees/change" && !browsed) {
				return {
					...snapshot,
					current: directory,
					workspaces: snapshot.workspaces.map((workspace) => ({
						...workspace,
						current: workspace.path === directory,
						browsed: false,
					})),
				};
			}
			return snapshot;
		},
		async gitBranches(repository: string) {
			return emptyBranches(repository);
		},
		async gitWorktrees(repository: string) {
			return {
				repository,
				worktrees: [
					{
						path: "/repo/worktrees/change",
						branch: "change",
						detached: false,
						bare: false,
						main: false,
						current: false,
					},
				],
			};
		},
		async gitRemotes(repository: string) {
			return emptyRemotes(repository);
		},
		async gitChanges(repository: string) {
			return emptyChanges(repository);
		},
		async gitLog(repository: string) {
			return emptyLog(repository);
		},
		async gitTags(repository: string) {
			return emptyTags(repository);
		},
		async gitReflog(repository: string) {
			return emptyReflog(repository);
		},
		async gitOperation() {
			return undefined;
		},
	};
	const store = createEnvironmentStore(client as never);
	await store.load();
	await store.loadWorkspaces("/repo");
	expect(store.workspaceIndex()).toBe(1);
	await store.selectWorkspace(1);
	expect(store.browsedWorkspace()).toBe("/repo/worktrees/change");
	expect(store.executionWorktree()).toEqual({
		appId: "api",
		path: "/repo/worktrees/change",
	});
	expect(store.executionInstance()).toEqual({
		appId: "api",
		directory: "/repo/worktrees/change/apps/api",
	});
	expect(store.selectedInstanceDirectory()).toBe(
		"/repo/worktrees/change/apps/api",
	);
	expect(store.selectedOwned().map((resource) => resource.id)).toEqual([
		"linked",
	]);
	expect(store.gitTab()).toBe("workspaces");
	store.openApp(configuredApp);
	expect(store.executionWorktree()).toEqual({
		appId: "api",
		path: "/repo/worktrees/change",
	});
	expect(store.executionInstance()).toEqual({
		appId: "api",
		directory: "/repo/worktrees/change/apps/api",
	});
	expect(store.selectedInstanceDirectory()).toBe(
		"/repo/worktrees/change/apps/api",
	);
	expect(store.selectedOwned().map((resource) => resource.id)).toEqual([
		"linked",
	]);
	expect(store.workspaces()).toBeUndefined();
	expect(store.workspaceIndex()).toBe(0);
	expect(store.gitTab()).toBe("changes");
	await store.loadSessionGit("/repo/worktrees/change", configuredApp);
	store.clearWorktreeExecution();
	expect(store.executionWorktree()).toBeUndefined();
	expect(store.executionInstance()).toBeUndefined();
	expect(store.selectedInstanceDirectory()).toBeUndefined();
	expect(store.selectedOwned().map((resource) => resource.id)).toEqual([
		"main",
		"linked",
	]);
	await store.stop();
	expect(stopCalls.at(-1)).toEqual({
		app: "api",
		repository: "/repo",
		worktree: undefined,
	});
	store.useSelectedWorktree();
	expect(store.executionWorktree()).toEqual({
		appId: "api",
		path: "/repo/worktrees/change",
	});
	expect(store.executionInstance()).toEqual({
		appId: "api",
		directory: "/repo/worktrees/change/apps/api",
	});
	expect(store.selectedOwned().map((resource) => resource.id)).toEqual([
		"linked",
	]);
	await store.loadWorkspaces("/repo/worktrees/change");
	store.setGitTab("workspaces");
	store.moveWorkspace(-1);
	expect(store.workspaceHighlight()).toBe(0);
	expect(store.workspaceIndex()).toBe(1);
	expect(store.executionWorktree()).toEqual({
		appId: "api",
		path: "/repo/worktrees/change",
	});
	expect(store.selectedOwned().map((resource) => resource.id)).toEqual([
		"linked",
	]);
	await store.selectWorkspace();
	expect(store.workspaceHighlight()).toBe(0);
	expect(store.workspaceIndex()).toBe(0);
	expect(store.executionWorktree()).toEqual({ appId: "api", path: "/repo" });
	expect(store.executionInstance()).toEqual({
		appId: "api",
		directory: "/repo",
	});
	expect(store.selectedInstanceDirectory()).toBe("/repo");
	expect(store.selectedOwned().map((resource) => resource.id)).toEqual([
		"main",
	]);
	store.toggleGitTab();
	expect(store.gitTab()).toBe("changes");
	await store.loadSessionGit("/repo/worktrees/change/apps/api");
	expect(store.sessionApp()).toMatchObject({
		id: "api",
		repository: "/repo/worktrees/change/apps/api",
	});
	expect(store.sessionApp()?.targets.map((target) => target.id)).toEqual([
		"api-run",
		"api-alt",
	]);
	await store.loadSessionGit("/other", undefined, true);
	expect(store.sessionApp()).toMatchObject({
		repository: "/other",
		kind: "session",
		targets: [],
	});
	expect(store.executionWorktree()).toBeUndefined();
	expect(store.workspaces()?.repositoryFamily).toBe("/other/.git");
	store.beginAppEdit();
	expect(store.view()).toBe("git");
	await store.loadSessionGit("/repo/worktrees/change", undefined, true);
	store.setView("worktrees");
	store.useSelectedWorktree();
	expect(store.view()).toBe("detail");
	store.beginAppEdit();
	expect(store.configRepository()).toBe("/repo");
	const target = store
		.sessionApp()
		?.targets.find((entry) => entry.id === "api-alt");
	expect(target?.profile).toBe("alternate");
	if (!target) throw new Error("Expected the shared app target");
	await store.executeTarget("run", target);
	expect(executionCalls).toEqual([
		{
			app: "api",
			target: "api-alt",
			worktree: "/repo/worktrees/change",
			repository: "/repo",
		},
	]);
	await store.selectWorkspace(
		store
			.workspaces()
			?.workspaces.findIndex((row) => row.path === "/repo/worktrees/change"),
	);
	store.beginAppEdit();
	workspaceLookupFails = true;
	await store.loadWorkspaces();
	expect(store.view()).toBe("config-write");
	expect(store.browsedWorkspace()).toBe("/repo/worktrees/change");
	expect(store.configRepository()).toBe("/repo");
	await store.executeTarget("run", target);
	expect(executionCalls).toHaveLength(1);
	workspaceLookupFails = false;
	await store.loadWorkspaces();
	await store.executeTarget("run", target);
	expect(executionCalls).toHaveLength(2);
	store.beginAppEdit();
	inventoryRepository = "/replacement";
	await store.load();
	expect(store.sessionApp()?.kind).toBe("session");
	expect(store.executionWorktree()).toBeUndefined();
	store.beginAppEdit();
	expect(store.view()).toBe("git");
	inventoryRepository = configuredApp.repository;
	await store.load();
	await store.loadSessionGit("/repo/worktrees/change", undefined, true);
	workspaceLookupFails = true;
	await store.loadWorkspaces();
	store.selectTab("applications");
	store.openApp(configuredApp as never);
	await store.executeTarget("run", target);
	expect(executionCalls).toHaveLength(3);
	expect(executionCalls.at(-1)).toMatchObject({
		repository: "/repo",
		worktree: undefined,
	});
});
