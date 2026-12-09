import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import {
	buildWorkspaceSnapshot,
	type RepositoryFamily,
	resolveWorkspaceDirectory,
} from "../src/domain/workspace.ts";
import { createCapabilities } from "../src/interface/capabilities.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

const worktree = (
	root: string,
	branch: string,
	current: boolean,
	main = false,
) => ({
	path: path.join(root, branch),
	head: "a".repeat(40),
	branch,
	detached: false,
	bare: false,
	main,
	current,
});

test("workspace projection retains the active authorized binding beyond the display limit", () => {
	const primary = "/fixture/repo";
	const family: RepositoryFamily = {
		requested: "/fixture/linked/apps/api",
		root: "/fixture/linked",
		directory: "/fixture/linked/apps/api",
		commonDirectory: "/fixture/repo/.git",
		prefix: "apps/api",
		worktrees: [
			{
				path: primary,
				branch: "main",
				detached: false,
				bare: false,
				main: true,
				current: false,
			},
			...Array.from({ length: 70 }, (_, index) =>
				worktree("/fixture", `other-${index}`, false),
			),
			worktree("/fixture", "linked", false),
		],
	};
	const snapshot = buildWorkspaceSnapshot({
		family,
		apps: [
			{
				id: "api",
				repository: primary,
				commonDirectory: "/fixture/repo/.git",
			},
		],
		browsed: "/fixture/other-69/apps/api",
		change: "workspace-openspec-environments",
	});
	expect(snapshot.primary).toBe(primary);
	expect(snapshot.repositoryFamily).toBe("/fixture/repo/.git");
	expect(snapshot.association?.change).toBe("workspace-openspec-environments");
	expect(snapshot.workspaces[0]).toMatchObject({
		path: primary,
		directory: path.join(primary, "apps", "api"),
		main: true,
		authorized: true,
		apps: [{ id: "api", directory: primary }],
		detached: false,
		bare: false,
		current: false,
		browsed: false,
	});
	expect(snapshot.workspaces).toHaveLength(64);
	expect(snapshot.truncated).toBe(true);
	expect(snapshot.workspaces.find((row) => row.browsed)).toMatchObject({
		path: "/fixture/other-69",
		authorized: true,
	});
	expect(snapshot.workspaces.find((row) => row.current)).toMatchObject({
		path: "/fixture/linked",
		directory: "/fixture/linked/apps/api",
		authorized: true,
		current: true,
		browsed: false,
		apps: [{ id: "api", directory: "/fixture/linked" }],
		detached: false,
		bare: false,
		main: false,
	});
});

test("workspace association rejects an independent nested Git repository", () => {
	const primary = "/fixture/repo";
	const family: RepositoryFamily = {
		requested: primary,
		root: primary,
		directory: primary,
		commonDirectory: "/fixture/repo/.git",
		prefix: "",
		worktrees: [
			{
				path: primary,
				detached: false,
				bare: false,
				main: true,
				current: true,
			},
		],
	};
	const snapshot = buildWorkspaceSnapshot({
		family,
		apps: [
			{
				id: "api",
				repository: path.join(primary, "apps", "api"),
				commonDirectory: "/fixture/repo/.git",
			},
			{
				id: "nested",
				repository: path.join(primary, "vendor", "nested"),
				commonDirectory: "/fixture/repo/vendor/nested/.git",
			},
		],
	});
	expect(snapshot.workspaces[0]?.apps).toEqual([
		{ id: "api", directory: path.join(primary, "apps", "api") },
	]);
	expect(snapshot.workspaces[0]?.authorized).toBe(true);
});

test("browsing falls back to cwd without granting execution authority", async () => {
	expect(resolveWorkspaceDirectory({})).toBe(process.cwd());
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-workspace-context-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	try {
		const source = path.join(root, "separate-source");
		const moved = path.join(root, "moved-source");
		const authorized = [repository];
		const capabilities = createCapabilities({
			catalog: { list: () => ({ apps: [] }) } as never,
			repositories: authorized,
			workspaceApps: () => [
				{ id: "private-app", repository: source },
				{ id: "moved-app", repository: moved },
			],
			git: {
				changes: async (directory: string) => ({
					repository: directory,
					changes: [],
				}),
			} as never,
			gitActions: {
				family: async (directory: string) => {
					if (directory === source)
						throw new Error("source lookup unavailable");
					return {
						requested: repository,
						root: repository,
						directory: repository,
						commonDirectory: path.join(directory, ".git"),
						prefix: "",
						worktrees: [
							{
								path: repository,
								detached: false,
								bare: false,
								main: true,
								current: true,
							},
						],
					};
				},
			} as never,
		});
		const result = await capabilities.invoke(
			"env_workspaces",
			{ directory: repository },
			{ signal: AbortSignal.timeout(10_000) },
		);
		expect(result.workspaces).toEqual([
			expect.objectContaining({
				path: repository,
				current: true,
				authorized: false,
			}),
		]);
		authorized.push(source);
		const unresolved = await capabilities.invoke(
			"env_workspaces",
			{ directory: repository },
			{ signal: AbortSignal.timeout(1000) },
		);
		expect(unresolved).toMatchObject({
			note: "unavailable",
			workspaces: result.workspaces,
		});
		authorized.push(moved);
		for (const bound of [moved, source]) {
			const outcome = await capabilities.invoke(
				"env_workspaces",
				{ directory: repository, repository: bound },
				{ signal: AbortSignal.timeout(1000) },
			);
			expect(outcome.note).toBe(bound === source ? "unavailable" : undefined);
			expect(outcome.workspaces).toEqual(result.workspaces);
		}
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("retirement blocks when required safety observations are unavailable", async () => {
	const capabilities = createCapabilities({
		catalog: { list: () => ({ apps: [] }) } as never,
		repositories: ["/fixture/repo"],
		git: {
			changes: async () => {
				throw new Error("changes-unavailable");
			},
		} as never,
		gitActions: {
			family: async (directory: string) => ({
				requested: directory,
				root: directory,
				directory,
				commonDirectory: directory,
				prefix: "",
				worktrees: [],
			}),
			branches: async () => {
				throw new Error("branches-unavailable");
			},
		} as never,
		execution: {
			status: () => {
				throw new Error("status-unavailable");
			},
			history: () => {
				throw new Error("history-unavailable");
			},
		} as never,
	});
	const result = await capabilities.invoke(
		"env_workspace_retirement",
		{ directory: "/fixture/repo" },
		{ signal: AbortSignal.timeout(10_000) },
	);
	expect(result).toMatchObject({
		removalAllowed: false,
		uncertainty: expect.arrayContaining([
			"changes-unavailable",
			"branches-unavailable",
			"execution-status-unavailable",
			"execution-history-unavailable",
		]),
		blockers: expect.arrayContaining([
			"changes-unavailable",
			"execution-status-unavailable",
			"execution-history-unavailable",
			"commit-retention-uncertain",
		]),
	});
});

test("retirement aggregates configured app-subdirectory instances under a worktree root", async () => {
	const capabilities = createCapabilities({
		catalog: { list: () => ({ apps: [] }) } as never,
		repositories: ["/repo/apps/api"],
		git: {
			changes: async (directory: string) => ({
				repository: directory,
				changes: [],
			}),
		} as never,
		gitActions: {
			family: async (directory: string) => {
				const commonDirectory = "/repo/.git";
				if (directory === "/linked") {
					return {
						requested: directory,
						root: "/linked",
						directory: "/linked",
						commonDirectory,
						prefix: "",
						worktrees: [],
					};
				}
				return {
					requested: directory,
					root: "/repo",
					directory: "/repo/apps/api",
					commonDirectory,
					prefix: "apps/api",
					worktrees: [],
				};
			},
			branches: async (repository: string) => ({
				repository,
				branches: [
					{
						name: "linked",
						current: true,
						upstream: "origin/linked",
						ahead: 0,
						behind: 0,
					},
				],
				remoteBranches: [],
			}),
		} as never,
		execution: {
			status: () => ({
				owned: [
					{
						id: "owned",
						app: "api",
						kind: "container",
						runtimeId: "a".repeat(64),
						workspace: "/linked/apps/api",
						createdAt: 1,
					},
				],
			}),
			history: (offset: number) => ({
				operations:
					offset === 0
						? [
								{
									id: "operation",
									state: "issued",
									subject: {
										app: "api",
										target: "run",
										worktree: "/linked/apps/api",
									},
								},
							]
						: [],
				total: 1,
				nextOffset: null,
			}),
			sharedServices: () => [],
		} as never,
		workspaceApps: () => [{ id: "api", repository: "/repo/apps/api" }],
	});
	const result = await capabilities.invoke(
		"env_workspace_retirement",
		{ directory: "/linked" },
		{ signal: AbortSignal.timeout(10_000) },
	);
	expect(result).toMatchObject({
		removalAllowed: false,
		activeOperations: 1,
		owned: [{ app: "api", workspace: "/linked/apps/api" }],
		blockers: expect.arrayContaining(["owned-resources", "active-execution"]),
	});
});

test("retirement finds unresolved inspection records beyond the first history pages", async () => {
	const total = 240;
	const capabilities = createCapabilities({
		catalog: { list: () => ({ apps: [] }) } as never,
		repositories: ["/repo/apps/api"],
		git: {
			changes: async (directory: string) => ({
				repository: directory,
				changes: [],
			}),
		} as never,
		gitActions: {
			family: async (directory: string) => ({
				requested: directory,
				root: directory === "/linked" ? "/linked" : "/repo",
				directory: directory === "/linked" ? "/linked" : "/repo/apps/api",
				commonDirectory: "/repo/.git",
				prefix: directory === "/linked" ? "" : "apps/api",
				worktrees: [],
			}),
			branches: async (repository: string) => ({
				repository,
				branches: [
					{
						name: "linked",
						current: true,
						upstream: "origin/linked",
						ahead: 0,
						behind: 0,
					},
				],
				remoteBranches: [],
			}),
		} as never,
		execution: {
			status: () => ({ owned: [] }),
			history: (offset: number, limit: number) => ({
				operations:
					offset === 200
						? [
								{
									id: "unresolved",
									state: "interrupted",
									inspectionRequired: true,
									subject: {
										app: "api",
										target: "run",
										worktree: "/linked/apps/api",
									},
								},
							]
						: [],
				total,
				nextOffset: offset + limit < total ? offset + limit : null,
			}),
			sharedServices: () => [],
		} as never,
		workspaceApps: () => [{ id: "api", repository: "/repo/apps/api" }],
	});
	const result = await capabilities.invoke(
		"env_workspace_retirement",
		{ directory: "/linked" },
		{ signal: AbortSignal.timeout(10_000) },
	);
	expect(result).toMatchObject({
		removalAllowed: false,
		unresolvedOperations: 1,
		blockers: expect.arrayContaining(["unresolved-inspection"]),
	});
});

test("retirement uses controller safety inventory across bindings and sees foreign unresolved records", async () => {
	const capabilities = createCapabilities({
		catalog: { list: () => ({ apps: [] }) } as never,
		repositories: ["/repo/apps/api"],
		git: {
			changes: async (directory: string) => ({
				repository: directory,
				changes: [],
			}),
		} as never,
		gitActions: {
			family: async (directory: string) => ({
				requested: directory,
				root: directory === "/linked" ? "/linked" : "/repo",
				directory: directory === "/linked" ? "/linked" : "/repo/apps/api",
				commonDirectory: "/repo/.git",
				prefix: directory === "/linked" ? "" : "apps/api",
				worktrees: [],
			}),
			branches: async (repository: string) => ({
				repository,
				branches: [
					{
						name: "linked",
						current: true,
						upstream: "origin/linked",
						ahead: 0,
						behind: 0,
					},
				],
				remoteBranches: [],
			}),
		} as never,
		execution: {
			status: () => ({
				scope: { id: "caller", state: "active", revision: 1 },
				owned: [],
			}),
			sharedServices: () => [],
			history: () => {
				throw new Error("caller history must not be the safety source");
			},
		} as never,
		safety: {
			owned: () => [],
			pending: () => [],
			operations: () => [
				...Array.from({ length: 300 }, (_, index) => ({
					id: `new-${index}`,
					scope: "other",
					state: "completed",
					inspectionRequired: false,
					subject: { app: "api", target: "run", repository: "/unrelated" },
				})),
				{
					id: "foreign-unresolved",
					scope: "other",
					state: "interrupted",
					inspectionRequired: true,
					subject: { app: "api", target: "run", worktree: "/linked/apps/api" },
				},
			],
		},
		workspaceApps: () => [{ id: "api", repository: "/repo/apps/api" }],
	});
	const result = await capabilities.invoke(
		"env_workspace_retirement",
		{ directory: "/linked" },
		{ signal: AbortSignal.timeout(10_000) },
	);
	expect(result).toMatchObject({
		removalAllowed: false,
		unresolvedOperations: 1,
		blockers: expect.arrayContaining(["unresolved-inspection"]),
	});
});

test("execution refuses a repository outside the bound workspace", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-workspace-auth-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	try {
		const manifest = serverManifestSchema.parse({
			version: 1,
			repositories: [repository],
			services: [],
			apps: [],
		});
		const journal = openOperationJournal(state, [repository]);
		const service = createExecutionService(
			manifest,
			journal,
			{} as never,
			{} as never,
			{ get: () => undefined },
		);
		const scope = journal.createScope("client", repository, "scope");
		const agent = service.bind("client", scope.id);
		await expect(
			agent.admit(
				"unauthorized",
				{ app: "api", target: "run", repository: root },
				AbortSignal.timeout(10_000),
			),
		).rejects.toThrow("repository-unauthorized");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
