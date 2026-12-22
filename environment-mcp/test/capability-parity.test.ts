import { expect, test } from "bun:test";
import fs from "node:fs";
import type { GitDiffSide } from "../src/domain/git-status.ts";
import {
	createCapabilities,
	ENVIRONMENT_APPLICATIONS_APP_URI,
	ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI,
	ENVIRONMENT_CLUSTER_EVENTS_APP_URI,
	ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI,
	ENVIRONMENT_CLUSTER_RESOURCES_APP_URI,
	ENVIRONMENT_CLUSTERS_APP_URI,
	ENVIRONMENT_CONFIG_REVISION_APP_URI,
	ENVIRONMENT_CONTAINER_STATS_APP_URI,
	ENVIRONMENT_GIT_APP_URI,
	ENVIRONMENT_GIT_BRANCHES_APP_URI,
	ENVIRONMENT_GIT_CHANGES_APP_URI,
	ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI,
	ENVIRONMENT_GIT_COMMIT_APP_URI,
	ENVIRONMENT_GIT_DIFF_APP_URI,
	ENVIRONMENT_GIT_LOG_APP_URI,
	ENVIRONMENT_GIT_OPERATION_APP_URI,
	ENVIRONMENT_GIT_REFLOG_APP_URI,
	ENVIRONMENT_GIT_REMOTES_APP_URI,
	ENVIRONMENT_GIT_STASHES_APP_URI,
	ENVIRONMENT_GIT_TAGS_APP_URI,
	ENVIRONMENT_GIT_WORKTREES_APP_URI,
	ENVIRONMENT_LAUNCH_APP_URI,
	ENVIRONMENT_NOTIFICATIONS_APP_URI,
	ENVIRONMENT_POD_LOGS_APP_URI,
	ENVIRONMENT_PROVIDER_CHANGE_APP_URI,
	ENVIRONMENT_PROVIDER_CHANGE_FILES_APP_URI,
	ENVIRONMENT_PROVIDER_CHANGE_VERSIONS_APP_URI,
	ENVIRONMENT_PROVIDER_CHANGES_APP_URI,
	ENVIRONMENT_PROVIDER_CHECKOUT_SOURCE_APP_URI,
	ENVIRONMENT_PROVIDER_DISCUSSIONS_APP_URI,
	ENVIRONMENT_PROVIDER_ISSUE_APP_URI,
	ENVIRONMENT_PROVIDER_ISSUE_COMMENTS_APP_URI,
	ENVIRONMENT_PROVIDER_ISSUES_APP_URI,
	ENVIRONMENT_PROVIDER_JOB_LOGS_APP_URI,
	ENVIRONMENT_PROVIDER_JOBS_APP_URI,
	ENVIRONMENT_PROVIDER_PIPELINES_APP_URI,
	ENVIRONMENT_PROVIDER_REPOS_APP_URI,
	ENVIRONMENT_PROVIDER_REPOSITORY_APP_URI,
	ENVIRONMENT_PROVIDER_WRITES_APP_URI,
	ENVIRONMENT_PROVIDERS_APP_URI,
	ENVIRONMENT_SERVICES_APP_URI,
	ENVIRONMENT_TELEMETRY_APP_URI,
	ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
	type EnvironmentCapabilities,
} from "../src/interface/capabilities.ts";
import { describeAction } from "../src/interface/descriptors.ts";
import { mcpToolSurface } from "../src/mcp/tool-surface.ts";
import { createUiCapabilityApi } from "../src/ui/capability-api.ts";

const fakeCatalog = { list: () => ({ mode: "fixture" }) } as never;
const fakeExecution = {
	sharedService: () => null,
	admit: async () => ({ id: "operation" }),
	execute: async () => ({ receipt: null }),
	status: async () => ({ owned: [] }),
	containerStats: async () => ({
		containers: [],
		unavailable: 0,
		note: "",
	}),
	stop: async () => ({ stopped: [] }),
	logs: async () => ({ output: "" }),
	history: async () => ({ operations: [], total: 0, nextOffset: null }),
} as never;

function fixture(
	protectedRepository?: Parameters<
		typeof createCapabilities
	>[0]["protectedRepository"],
	onFamily?: () => void,
): EnvironmentCapabilities {
	return createCapabilities({
		catalog: fakeCatalog,
		protectedRepository,
		repositories: ["/fixture/repo"],
		execution: fakeExecution,
		notifications: {
			list: () => ({ rows: [], overflow: false }),
			acknowledge: () => ({ acknowledged: true }),
			subscribe: () => Object.assign(() => {}, { revalidate: () => true }),
		},
		gitActions: {
			family: async (directory) => {
				onFamily?.();
				return {
					requested: directory,
					root: directory,
					directory,
					commonDirectory: directory,
					prefix: "",
					worktrees: [],
				};
			},
			branches: async (repository) => ({
				repository,
				branches: [],
				remoteBranches: [],
			}),
			worktrees: async (repository) => ({
				repository,
				worktrees: [],
			}),
			remotes: async (repository) => ({
				repository,
				remotes: [],
			}),
			log: async (repository) => ({
				repository,
				commits: [],
			}),
			reflog: async (repository) => ({
				repository,
				entries: [],
			}),
			cherryPlan: async (repository, source) => ({
				repository,
				source,
				targetCommits: [],
				sourceCommits: [],
				missing: [],
				present: [],
				merges: [],
				targetOnly: [],
			}),
			operation: async () => undefined,
			commit: async (repository, sha) => ({
				repository,
				sha,
				shortSha: sha.slice(0, 8),
				subject: "",
				author: "",
				parents: [],
				body: "",
				files: [],
				diff: "",
				truncated: false,
			}),
			tags: async (repository) => ({
				repository,
				tags: [],
			}),
			stashes: async (repository) => ({
				repository,
				stashes: [],
			}),
			run: async (repository, request) => ({
				repository,
				action: request.action,
				status: "completed",
				output: "",
				truncated: false,
			}),
			write: async (repository, request, requestId, confirm) =>
				confirm
					? {
							status: "completed",
							digest: confirm,
							outcome: {
								repository,
								action: request.action,
								status: "completed",
								output: "",
								truncated: false,
							},
						}
					: {
							status: "confirmation-required",
							digest: "0".repeat(64),
							intent: {
								repository,
								action: request.action,
								target: requestId,
							},
						},
		},
		git: {
			status: async () => [],
			changes: async (repository) => ({
				repository,
				changes: [],
				truncated: false,
			}),
			diff: async (repository, path, _signal, side: GitDiffSide = "all") => ({
				repository,
				path,
				side,
				diff: "",
				binary: false,
				truncated: false,
				note: "no-change",
			}),
		},
		config: {
			revision: () => ({
				digest: "a".repeat(64),
				apps: 1,
				targets: 2,
				repositories: ["/fixture/repo"],
			}),
			preview: () => ({
				status: "confirmation-required",
				expectedDigest: "a".repeat(64),
				nextDigest: "b".repeat(64),
				confirm: "c".repeat(64),
				summary: "create app",
			}),
			apply: async () => ({
				status: "completed",
				digest: "b".repeat(64),
				summary: "created",
			}),
		},
		kubernetes: {
			list: () => [
				{
					id: "devenv",
					context: "kind-devenv",
					repositories: ["/fixture/repo"],
				},
			],
			resources: async (_repositories, cluster, namespace) => ({
				cluster,
				namespace,
				output: "",
				truncated: false,
				items: [],
			}),
			namespaces: async (_repositories, cluster) => ({
				cluster,
				namespaces: [],
			}),
			events: async (_repositories, cluster, namespace) => ({
				cluster,
				namespace,
				output: "",
				truncated: false,
				events: [],
			}),
			describe: async (_repositories, cluster, namespace, kind, name) => ({
				cluster,
				namespace,
				kind,
				name,
				output: "",
				truncated: false,
			}),
			podLogs: async (_repositories, cluster, namespace, pod, container) => ({
				cluster,
				namespace,
				pod,
				...(container ? { container } : {}),
				output: "",
				truncated: false,
			}),
		},
		providers: {
			list: () => [
				{
					name: "github-fixture",
					type: "github" as const,
					baseUrl: "https://api.github.example",
					username: "fixture",
					hasToken: true,
				},
			],
			repositories: async () => [],
			checkoutSource: async () => ({
				reference: "owner/repo",
				remote: "https://github.com/owner/repo.git",
				defaultBranch: "main",
				branches: ["main"],
			}),
			changes: async () => [],
			issues: async () => [],
			pipelines: async () => [],
			jobs: async () => [],
			change: async (_provider, _repository, number) => ({
				id: `github-change-${number}`,
				number,
				title: "",
				state: "open",
				sourceBranch: "",
				targetBranch: "",
				author: "",
				url: "",
				body: "",
			}),
			changeFiles: async () => ({ files: [], truncated: false }),
			changeVersions: async () => [],
			issue: async (_provider, _repository, number) => ({
				id: `github-issue-${number}`,
				number,
				title: "",
				state: "open",
				author: "",
				labels: [],
				url: "",
				body: "",
			}),
			discussions: async () => [],
			issueComments: async () => [],
			jobLogs: async () => ({ output: "", truncated: false }),
			write: async (intent) => ({
				status: "confirmation-required",
				digest: "a".repeat(64),
				intent: {
					provider: intent.provider,
					action: intent.action,
					target: "fixture:1",
				},
			}),
			writes: () => [],
		},
		refresh: () => ({ refreshed: true }),
	});
}

test("workspace inspection refuses a protected effective cwd before Git discovery", async () => {
	const cwd = process.cwd();
	let gitCalls = 0;
	const capabilities = fixture(
		(directory) =>
			directory === cwd ? { repository: cwd, valid: true } : undefined,
		() => {
			gitCalls++;
		},
	);
	const signal = new AbortController().signal;
	for (const input of [
		{},
		{ directory: "." },
		{ repository: "." },
		{ directory: "/fixture/repo", browsed: "." },
	])
		await expect(
			Promise.resolve().then(() =>
				capabilities.invoke("env_workspaces", input, { signal }),
			),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
	expect(gitCalls).toBe(0);
});

test("MCP and UI expose exactly the same capabilities from one registry", async () => {
	const capabilities = fixture();
	const mcp = mcpToolSurface(capabilities);
	const ui = createUiCapabilityApi(capabilities);
	const signal = new AbortController().signal;
	const actions = await ui.list();
	const names = capabilities.list().map((capability) => capability.name);
	expect(mcp.map((tool) => tool.name)).toEqual(names);
	expect(names).not.toContain("env_wait");
	expect(actions.map((action) => action.name)).toEqual(names);
	expect(new Set(names).size).toBe(names.length);
	expect(names).toContain("env_refresh");
	expect(names).toContain("env_notifications");
	expect(mcp.find((tool) => tool.name === "env_list")?.config._meta).toEqual({
		ui: {
			resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
			visibility: ["model", "app"],
		},
	});
	expect(mcp.find((tool) => tool.name === "env_launch")?.config._meta).toEqual({
		ui: {
			resourceUri: ENVIRONMENT_LAUNCH_APP_URI,
			visibility: ["model", "app"],
		},
	});
	expect(
		mcp.find((tool) => tool.name === "env_services")?.config._meta,
	).toEqual({
		ui: {
			resourceUri: ENVIRONMENT_SERVICES_APP_URI,
			visibility: ["model", "app"],
		},
	});
	for (const [tool, resourceUri] of [
		["env_container_stats", ENVIRONMENT_CONTAINER_STATS_APP_URI],
		["env_telemetry", ENVIRONMENT_TELEMETRY_APP_URI],
		["env_notifications", ENVIRONMENT_NOTIFICATIONS_APP_URI],
		["env_workspace_retirement", ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI],
		["env_config_revision", ENVIRONMENT_CONFIG_REVISION_APP_URI],
		["env_git", ENVIRONMENT_GIT_APP_URI],
		["env_git_changes", ENVIRONMENT_GIT_CHANGES_APP_URI],
		["env_git_diff", ENVIRONMENT_GIT_DIFF_APP_URI],
		["env_git_branches", ENVIRONMENT_GIT_BRANCHES_APP_URI],
		["env_git_worktrees", ENVIRONMENT_GIT_WORKTREES_APP_URI],
		["env_git_remotes", ENVIRONMENT_GIT_REMOTES_APP_URI],
		["env_git_log", ENVIRONMENT_GIT_LOG_APP_URI],
		["env_git_reflog", ENVIRONMENT_GIT_REFLOG_APP_URI],
		["env_git_commit", ENVIRONMENT_GIT_COMMIT_APP_URI],
		["env_git_operation", ENVIRONMENT_GIT_OPERATION_APP_URI],
		["env_git_cherry_plan", ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI],
		["env_git_tags", ENVIRONMENT_GIT_TAGS_APP_URI],
		["env_git_stashes", ENVIRONMENT_GIT_STASHES_APP_URI],
		["env_clusters", ENVIRONMENT_CLUSTERS_APP_URI],
		["env_cluster_resources", ENVIRONMENT_CLUSTER_RESOURCES_APP_URI],
		["env_cluster_namespaces", ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI],
		["env_cluster_events", ENVIRONMENT_CLUSTER_EVENTS_APP_URI],
		["env_cluster_describe", ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI],
		["env_pod_logs", ENVIRONMENT_POD_LOGS_APP_URI],
		["env_providers", ENVIRONMENT_PROVIDERS_APP_URI],
		["env_provider_repos", ENVIRONMENT_PROVIDER_REPOS_APP_URI],
		[
			"env_provider_checkout_source",
			ENVIRONMENT_PROVIDER_CHECKOUT_SOURCE_APP_URI,
		],
		["env_provider_repository", ENVIRONMENT_PROVIDER_REPOSITORY_APP_URI],
		["env_provider_changes", ENVIRONMENT_PROVIDER_CHANGES_APP_URI],
		["env_provider_change", ENVIRONMENT_PROVIDER_CHANGE_APP_URI],
		["env_provider_change_files", ENVIRONMENT_PROVIDER_CHANGE_FILES_APP_URI],
		[
			"env_provider_change_versions",
			ENVIRONMENT_PROVIDER_CHANGE_VERSIONS_APP_URI,
		],
		["env_provider_issues", ENVIRONMENT_PROVIDER_ISSUES_APP_URI],
		["env_provider_issue", ENVIRONMENT_PROVIDER_ISSUE_APP_URI],
		["env_provider_discussions", ENVIRONMENT_PROVIDER_DISCUSSIONS_APP_URI],
		[
			"env_provider_issue_comments",
			ENVIRONMENT_PROVIDER_ISSUE_COMMENTS_APP_URI,
		],
		["env_provider_pipelines", ENVIRONMENT_PROVIDER_PIPELINES_APP_URI],
		["env_provider_jobs", ENVIRONMENT_PROVIDER_JOBS_APP_URI],
		["env_provider_job_logs", ENVIRONMENT_PROVIDER_JOB_LOGS_APP_URI],
		["env_provider_writes", ENVIRONMENT_PROVIDER_WRITES_APP_URI],
	]) {
		expect(
			mcp.find((candidate) => candidate.name === tool)?.config._meta,
		).toEqual({
			ui: { resourceUri, visibility: ["model", "app"] },
		});
	}
	expect(names).toContain("env_acknowledge_notification");
	expect(names).toContain("env_container_stats");
	expect(names).toContain("env_providers");
	expect(names).toContain("env_provider_repository");
	expect(names).toContain("env_provider_pipelines");
	expect(names).toContain("env_provider_change");
	expect(names).toContain("env_provider_job_logs");
	expect(names).toContain("env_provider_comment_change");
	expect(names).toContain("env_provider_approve_change");
	expect(names).toContain("env_provider_cancel_pipeline");
	expect(names).toContain("env_provider_merge_change");
	expect(names).toContain("env_provider_set_issue_state");
	expect(names).toContain("env_provider_rebase_change");
	expect(names).toContain("env_provider_unapprove_change");
	expect(names).toContain("env_provider_reply_discussion");
	expect(names).toContain("env_provider_set_discussion_resolved");
	expect(names).toContain("env_provider_add_labels");
	expect(names).toContain("env_provider_set_assignees");
	expect(names).toContain("env_provider_retry_job");
	expect(names).toContain("env_provider_writes");
	expect(names).toContain("env_config_revision");
	expect(names).toContain("env_app_create");
	expect(names).toContain("env_target_update");
	expect(names).toContain("env_clusters");
	expect(names).toContain("env_cluster_resources");
	expect(names).toContain("env_cluster_namespaces");
	expect(names).toContain("env_cluster_events");
	expect(names).toContain("env_cluster_describe");
	expect(names).toContain("env_pod_logs");
	expect(await capabilities.invoke("env_providers", {}, { signal })).toEqual({
		providers: [
			expect.objectContaining({
				name: "github-fixture",
				hasToken: true,
			}),
		],
	});
	expect(
		await capabilities.invoke(
			"env_provider_repository",
			{ repository: "/fixture/repo" },
			{ signal },
		),
	).toEqual({ repository: "/fixture/repo", matches: [] });
	expect(
		await capabilities.invoke(
			"env_provider_repository",
			{ repository: "/outside/repo", session: true },
			{ signal },
		),
	).toEqual({ repository: "/outside/repo", matches: [] });
	expect(
		await capabilities.invoke("env_config_revision", {}, { signal }),
	).toEqual({
		digest: "a".repeat(64),
		apps: 1,
		targets: 2,
		repositories: ["/fixture/repo"],
	});
	expect(await capabilities.invoke("env_clusters", {}, { signal })).toEqual({
		clusters: [
			{
				id: "devenv",
				context: "kind-devenv",
				repositories: ["/fixture/repo"],
			},
		],
	});
	expect(
		await capabilities.invoke(
			"env_provider_change",
			{ provider: "github-fixture", repository: "org/repo", number: 1 },
			{ signal },
		),
	).toMatchObject({ change: { number: 1 } });
	expect(
		names.some((name) => /^env_(approve|reject|decision)/.test(name)),
	).toBe(false);
	for (const tool of mcp) {
		const capability = capabilities
			.list()
			.find((item) => item.name === tool.name);
		const action = actions.find((item) => item.name === tool.name);
		expect(action).toBeDefined();
		if (!capability || !action) throw new Error("Missing parity fixture");
		expect(tool.config.inputSchema).toBe(capability.inputSchema);
		expect(action.inputSchema).toEqual(describeAction(capability).inputSchema);
		expect(action.label.length).toBeGreaterThan(0);
	}
});

test("the UI layer has no server, MCP or service-construction dependency", () => {
	const directory = new URL("../src/ui/", import.meta.url);
	const files = fs
		.readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name.endsWith(".ts"));
	expect(files.length).toBeGreaterThan(0);
	for (const file of files) {
		const source = fs.readFileSync(new URL(file.name, directory), "utf8");
		expect(source).not.toMatch(
			/from "\.\.\/(mcp|services|operator|persistence)\//,
		);
		expect(source).not.toContain("Bun.serve");
		expect(source).not.toContain("createExecutionService");
	}
});

test("entry points do not carry their own action tables", () => {
	for (const file of [
		"src/mcp/create-server.ts",
		"src/mcp/tool-surface.ts",
		"src/ui/capability-api.ts",
	]) {
		const source = fs.readFileSync(
			new URL(`../${file}`, import.meta.url),
			"utf8",
		);
		expect(source).not.toMatch(/"env_[a-z_]+"/);
	}
	expect(
		fs.readFileSync(
			new URL("../src/mcp/create-server.ts", import.meta.url),
			"utf8",
		),
	).toContain("mcpToolSurface");
	expect(
		fs.readFileSync(
			new URL("../src/mcp/create-server.ts", import.meta.url),
			"utf8",
		),
	).toContain("instructions: environmentServerInstructions");
	expect(
		fs.readFileSync(
			new URL("../src/ui/capability-api.ts", import.meta.url),
			"utf8",
		),
	).toContain("capabilities.list()");
});

test("capability schemas carry field descriptions and accurate contract metadata", () => {
	const capabilities = fixture();
	const byName = new Map(
		capabilities.list().map((item) => [item.name, item] as const),
	);
	const jobs = byName.get("env_provider_jobs");
	expect(jobs?.description).not.toContain("retries are not exposed");
	expect(jobs?.description).toContain("env_provider_retry_job");

	const revision = byName.get("env_config_revision");
	expect(revision?.description).toContain("apply checks expectedDigest");

	const providerChanges = byName.get("env_provider_changes");
	const gitChanges = byName.get("env_git_changes");
	const targetUpdate = byName.get("env_target_update");
	const workspaces = byName.get("env_workspaces");
	if (!providerChanges || !gitChanges || !targetUpdate || !workspaces)
		throw new Error("Missing expected capabilities");

	const providerProps = describeAction(providerChanges).inputSchema
		.properties as Record<string, { description?: string }>;
	expect(providerProps.repository?.description).toContain("slug");

	const gitProps = describeAction(gitChanges).inputSchema.properties as Record<
		string,
		{ description?: string }
	>;
	expect(gitProps.repository?.description).toContain("local directory path");

	const targetUpdateProps = describeAction(targetUpdate).inputSchema
		.properties as Record<
		string,
		{
			description?: string;
			items?: { properties?: Record<string, { description?: string }> };
		}
	>;
	expect(targetUpdateProps.dependsOn?.items?.properties?.service).toBeDefined();
	expect(
		targetUpdateProps.dependsOn?.items?.properties?.lifecycle,
	).toBeDefined();

	const workspaceProps = describeAction(workspaces).inputSchema
		.properties as Record<string, { description?: string }>;
	expect(workspaceProps.directory?.description).toBeTruthy();
	expect(workspaceProps.browsed?.description).toBeTruthy();
	expect(workspaceProps.change?.description).toBeTruthy();
	expect(workspaceProps.session?.description).toBeTruthy();
});

test("git status is limited to the authenticated repository allowlist", async () => {
	const capabilities = fixture();
	const signal = new AbortController().signal;
	await expect(
		capabilities.invoke(
			"env_git",
			{ repositories: ["/fixture/repo"] },
			{ signal },
		),
	).resolves.toEqual({ repositories: [] });
	await expect(
		capabilities.invoke(
			"env_git",
			{ repositories: ["/fixture/other"] },
			{ signal },
		),
	).rejects.toMatchObject({ code: "repository-unauthorized" });
	await expect(
		capabilities.invoke(
			"env_git_changes",
			{ repository: "/fixture/repo" },
			{ signal },
		),
	).resolves.toMatchObject({ changes: [], truncated: false });
	await expect(
		capabilities.invoke(
			"env_git_diff",
			{ repository: "/fixture/repo", path: "src/a.ts" },
			{ signal },
		),
	).resolves.toMatchObject({ path: "src/a.ts", diff: "" });
	await expect(
		capabilities.invoke(
			"env_git_changes",
			{ repository: "/fixture/other" },
			{ signal },
		),
	).rejects.toMatchObject({ code: "repository-unauthorized" });
	await expect(
		capabilities.invoke(
			"env_git_changes",
			{ repository: "/fixture/outside", session: true },
			{ signal },
		),
	).resolves.toMatchObject({ changes: [] });
	await expect(
		capabilities.invoke(
			"env_git_diff",
			{
				repository: "/fixture/outside",
				path: "src/a.ts",
				side: "staged",
				session: true,
			},
			{ signal },
		),
	).resolves.toMatchObject({ path: "src/a.ts", side: "staged" });
	await expect(
		capabilities.invoke(
			"env_git_remotes",
			{ repository: "/fixture/repo" },
			{ signal },
		),
	).resolves.toMatchObject({ remotes: [] });
	await expect(
		capabilities.invoke(
			"env_git_remotes",
			{ repository: "/fixture/outside", session: true },
			{ signal },
		),
	).resolves.toMatchObject({ remotes: [] });
});
