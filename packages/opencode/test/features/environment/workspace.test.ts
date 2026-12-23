import { expect, test } from "bun:test";
import {
	nextGitTab,
	ownedFor,
	parseContainerStats,
	parseOwned,
	parseTarget,
	parseWorkspaces,
	statsFor,
	workspaceInstanceDirectory,
	workspaceSelection,
} from "../../../src/features/environment/views/model.ts";
import { resolveSessionDirectory } from "../../../src/features/environment/views/session.ts";

test("session directory uses host context then process cwd", () => {
	expect(resolveSessionDirectory({ directory: "/fixture/session" })).toBe(
		"/fixture/session",
	);
	expect(resolveSessionDirectory({ cwd: "/fixture/cwd" })).toBe("/fixture/cwd");
	expect(resolveSessionDirectory({})).toBe(process.cwd());
});

test("workspace selection routes browsing to the subdirectory and execution to the worktree root", () => {
	const snapshot = parseWorkspaces({
		requested: "/repo/worktrees/change",
		current: "/repo/worktrees/change",
		primary: "/repo",
		repositoryFamily: "/repo/.git",
		prefix: "",
		workspaces: [
			{
				path: "/repo",
				directory: "/repo",
				branch: "main",
				detached: false,
				bare: false,
				main: true,
				current: false,
				browsed: false,
				authorized: true,
				apps: [{ id: "api", directory: "/repo" }],
			},
			{
				path: "/repo/worktrees/change",
				directory: "/repo/worktrees/change/apps/api",
				branch: "change",
				detached: false,
				bare: false,
				main: false,
				current: true,
				browsed: true,
				authorized: true,
				apps: [{ id: "api", directory: "/repo/worktrees/change/apps/api" }],
			},
		],
	});
	expect(snapshot.workspaces[1]).toMatchObject({
		current: true,
		browsed: true,
		authorized: true,
	});
	expect(nextGitTab("changes")).toBe("workspaces");
	expect(nextGitTab("workspaces")).toBe("changes");
	expect(workspaceSelection(snapshot, 1)).toEqual({
		browseDirectory: "/repo/worktrees/change/apps/api",
		worktree: "/repo/worktrees/change",
		app: "api",
		appDirectory: "/repo/worktrees/change/apps/api",
	});
	expect(workspaceSelection(snapshot, 1)).not.toHaveProperty("sessionID");
	const linkedWorkspace = snapshot.workspaces[1];
	if (!linkedWorkspace) throw new Error("missing linked workspace");
	expect(
		workspaceInstanceDirectory(
			{
				...linkedWorkspace,
				directory: "/repo/worktrees/change",
			},
			"api",
		),
	).toBe("/repo/worktrees/change/apps/api");
});

test("owned resources and container stats preserve instance attribution", () => {
	const first = parseOwned({
		id: "a",
		app: "api",
		kind: "container",
		runtimeId: "a",
		workspace: "/repo/one",
		instance: "/repo/one",
	});
	const second = parseOwned({
		id: "b",
		app: "api",
		kind: "container",
		runtimeId: "b",
		workspace: "/repo/two",
		instance: "/repo/two",
	});
	const legacy = parseOwned({
		id: "legacy",
		app: "api",
		kind: "container",
		runtimeId: "c",
	});
	if (!first || !second || !legacy) throw new Error("owned parse failed");
	expect(
		ownedFor({ owned: [first, second, legacy] }, "api", "/repo/two").map(
			(item) => item.id,
		),
	).toEqual(["b", "legacy"]);
	const stats = parseContainerStats({
		containers: [
			{
				container: "a",
				provider: "docker",
				app: "api",
				workspace: "/repo/one",
				instance: "/repo/one",
			},
			{
				container: "b",
				provider: "docker",
				app: "api",
				workspace: "/repo/two",
				instance: "/repo/two",
			},
			{
				container: "c",
				provider: "docker",
				app: "other",
				workspace: "/repo/two",
				instance: "/repo/two",
			},
		],
		unavailable: 0,
		note: "",
	});
	expect(stats.containers[0]).toMatchObject({
		app: "api",
		workspace: "/repo/one",
		instance: "/repo/one",
	});
	expect(
		statsFor(stats, "api", "/repo/two")?.containers.map(
			(entry) => entry.container,
		),
	).toEqual(["b"]);
});

test("target parsing exposes configured launch and image bindings", () => {
	expect(
		parseTarget({
			id: "app",
			action: "run",
			runtime: "compose",
			launch: {
				prepare: { app: "api", target: "prepare" },
				build: [{ app: "api", target: "image" }],
			},
			serviceImages: { api: "api-image" },
			imageOutput: "api-image",
		}),
	).toMatchObject({
		launch: {
			prepare: { app: "api", target: "prepare" },
			builds: [{ app: "api", target: "image" }],
		},
		serviceImages: { api: "api-image" },
		imageOutput: "api-image",
	});
});
