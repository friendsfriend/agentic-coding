import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import {
	type Capability,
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
	ENVIRONMENT_HISTORY_APP_URI,
	ENVIRONMENT_LAUNCH_APP_URI,
	ENVIRONMENT_LOGS_APP_URI,
	ENVIRONMENT_NOTIFICATIONS_APP_URI,
	ENVIRONMENT_OPERATION_APP_URI,
	ENVIRONMENT_POD_LOGS_APP_URI,
	ENVIRONMENT_SERVICES_APP_URI,
	ENVIRONMENT_STATUS_APP_URI,
	ENVIRONMENT_TELEMETRY_APP_URI,
	ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
	ENVIRONMENT_WORKSPACES_APP_URI,
	type EnvironmentCapabilities,
} from "../src/interface/capabilities.ts";
import { mcpAppMimeType } from "../src/mcp/apps.ts";
import { createMcpServer } from "../src/mcp/create-server.ts";

const applications = {
	mode: "inspection-only",
	format: "v2-config",
	executionAvailable: false,
	runtimeChecked: false,
	validation: "v2-config-native",
	dependencyDeclarations: "configured",
	repositories: ["/fixture/repo"],
	services: [],
	apps: [
		{
			id: "api",
			repository: "/fixture/repo",
			kind: "app",
			defaults: { run: "local" },
			targets: [{ id: "local", action: "run", runtime: "shell" }],
		},
	],
	total: 1,
	nextOffset: null,
};

const envList: Capability = {
	name: "env_list",
	description:
		"Inspect configured applications, targets and dependency declarations (metadata only). Follow nextOffset for all applications.",
	inputSchema: z.strictObject({
		offset: z.number().int().min(0).default(0),
		limit: z.number().int().min(1).max(10).default(10),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List environments" },
	mcpApp: {
		resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => applications,
};

const envLaunch: Capability = {
	name: "env_launch",
	description: "Launch a configured environment asynchronously.",
	inputSchema: z.strictObject({
		app: z.string(),
		target: z.string(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: false,
		destructiveHint: true,
		idempotentHint: true,
		openWorldHint: true,
	},
	ui: { label: "Launch configured environment" },
	mcpApp: {
		resourceUri: ENVIRONMENT_LAUNCH_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => ({
		operation: {
			id: "00000000-0000-4000-8000-000000000001",
			state: "issued",
			subject: { app: "api", target: "start" },
		},
		receipt: null,
	}),
};

const statusResult = {
	scope: {
		id: "00000000-0000-4000-8000-000000000002",
		state: "active",
		revision: 3,
	},
	owned: [
		{
			id: "00000000-0000-4000-8000-000000000003",
			app: "api",
			kind: "container",
			runtimeId: "0123456789abcdef",
			createdAt: 1760000000000,
			workspace: "/fixture/repo",
		},
	],
	authority:
		"Observation only; borrowed dependencies are absent from this list and are never stopped here.",
};

const historyResult = {
	operations: [
		{
			id: "00000000-0000-4000-8000-000000000004",
			scope: "00000000-0000-4000-8000-000000000002",
			kind: "launch",
			digest: "a".repeat(64),
			state: "completed",
			revision: 4,
			createdAt: 1760000000000,
			updatedAt: 1760000005000,
			subject: {
				app: "api",
				target: "start",
				action: "run",
				repository: "/fixture/repo",
			},
			historical: false,
			inspectionRequired: false,
			hasResult: true,
			outcome: "completed",
		},
	],
	total: 1,
	nextOffset: null,
};

const logsResult = {
	app: "api",
	tail: 200,
	historical: false,
	output: "line one\nERROR boom",
};

const workspacesResult = {
	requested: "/fixture/linked/apps/api",
	current: "/fixture/linked",
	primary: "/fixture/repo",
	repositoryFamily: "/fixture/repo/.git",
	prefix: "apps/api",
	workspaces: [
		{
			path: "/fixture/repo",
			directory: "/fixture/repo/apps/api",
			branch: "main",
			head: "a".repeat(40),
			detached: false,
			bare: false,
			main: true,
			current: false,
			browsed: false,
			authorized: true,
			apps: [{ id: "api", directory: "/fixture/repo" }],
		},
		{
			path: "/fixture/linked",
			directory: "/fixture/linked/apps/api",
			branch: "feature/workspace-view",
			head: "b".repeat(40),
			detached: false,
			bare: false,
			main: false,
			current: true,
			browsed: false,
			authorized: true,
			apps: [{ id: "api", directory: "/fixture/linked" }],
		},
	],
	association: { change: "workspace-ui", session: "session-1" },
};

const servicesResult = {
	services: [
		{
			id: "postgres",
			runtime: "docker",
			readiness: "healthy",
			start: { app: "infra", target: "start" },
			shared: {
				service: "postgres",
				state: "ready",
				operation: "00000000-0000-4000-8000-000000000010",
				scope: "00000000-0000-4000-8000-000000000011",
				containers: ["0123456789ab"],
				socket: "/var/run/docker.sock",
				provider: "docker",
				startedAt: 1760000000000,
				leases: [
					{
						scope: "00000000-0000-4000-8000-000000000012",
						app: "api",
						target: "run",
						workspace: "/fixture/repo",
						operation: "00000000-0000-4000-8000-000000000013",
						acquiredAt: 1760000001000,
					},
				],
			},
		},
		{
			id: "redis",
			runtime: "docker",
			readiness: "running",
			shared: null,
		},
	],
};

const containerStatsResult = {
	containers: [
		{
			container: "0123456789ab",
			provider: "docker",
			app: "api",
			workspace: "/fixture/repo",
			instance: "/fixture/repo",
			cpuPercent: 1.25,
			memoryUsageBytes: 52428800,
			memoryLimitBytes: 536870912,
			memoryPercent: 9.77,
			networkRxBytes: 12345,
			networkTxBytes: 67890,
			pids: 12,
			readAt: "2026-12-22T10:00:00Z",
		},
		{
			container: "abcdef012345",
			provider: "docker",
			service: "postgres",
		},
	],
	unavailable: 0,
	note: "Only containers owned by this scope or registered shared services are observed.",
};

const telemetryResult = {
	app: "api",
	workspace: "/fixture/repo",
	transport: "loopback",
	bytes: 2048,
	logs: [
		{
			time: 1760000000000,
			severity: "ERROR",
			body: "request failed",
			traceId: "a".repeat(32),
			spanId: "b".repeat(16),
			attributes: { "service.name": "api" },
		},
	],
	traces: [
		{
			traceId: "a".repeat(32),
			spanCount: 2,
			startTime: 1760000000000,
			endTime: 1760000000500,
			root: "GET /health",
			errors: 1,
		},
	],
};

const notificationsResult = {
	rows: [
		{
			id: "c".repeat(64),
			app: "api",
			outcome: "failed",
			expiresAt: 1760003600000,
			diagnosis: "application",
			action: "test",
			acknowledgeable: true,
			operationId: "00000000-0000-4000-8000-000000000004",
			details: "available",
		},
	],
	overflow: false,
};

const workspaceRetirementResult = {
	directory: "/fixture/repo",
	dirtyFiles: 2,
	instanceDirectories: ["/fixture/repo"],
	leases: [{ app: "api", target: "run", workspace: "/fixture/repo" }],
	foreignLeases: [],
	pending: [],
	foreignOwned: [],
	owned: [
		{
			app: "api",
			kind: "container",
			runtimeId: "0123456789ab",
			workspace: "/fixture/repo",
		},
	],
	activeOperations: 0,
	unresolvedOperations: 0,
	commitRetention: "unpushed",
	branch: "main",
	uncertainty: [],
	blockers: [
		"dirty-or-untracked-files",
		"owned-resources",
		"shared-service-leases",
		"commit-retention-uncertain",
	],
	removalAllowed: false,
	removalAuthority: "host-native-worktree-remove",
	branchDeletion: "separate-explicit-action",
	sessionDeparture: "host-adapter-leave-workspace-before-native-removal",
	guidance:
		"Stop exact owned resources through env_stop with this worktree, then leave the workspace in the host and run native worktree removal. This capability never removes a worktree, deletes a branch, commits or pushes.",
};

const configRevisionResult = {
	digest: "d".repeat(64),
	apps: 1,
	targets: 2,
	repositories: ["/fixture/repo"],
	provisioning: true,
};

const gitStatusResult = {
	repositories: [
		{
			repository: "/fixture/repo",
			state: "dirty",
			branch: "main",
			head: "abcdef12",
			detached: false,
			ahead: 1,
			behind: 2,
			modified: 2,
			added: 1,
			deleted: 0,
			changed: 3,
			upstream: "origin/main",
		},
	],
};

const gitChangesResult = {
	repository: "/fixture/repo",
	changes: [
		{
			path: "src/app.ts",
			kind: "modified",
			staged: true,
			worktree: true,
			additions: 4,
			deletions: 2,
		},
		{ path: "README.md", kind: "untracked", staged: false, worktree: true },
	],
	truncated: false,
};

const gitDiffResult = {
	repository: "/fixture/repo",
	path: "src/app.ts",
	side: "all",
	diff: "diff --git a/src/app.ts b/src/app.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n",
	binary: false,
	truncated: false,
};

const gitBranchesResult = {
	repository: "/fixture/repo",
	branches: [
		{
			name: "main",
			current: true,
			upstream: "origin/main",
			ahead: 1,
			behind: 0,
		},
	],
	remoteBranches: [{ name: "origin/main", remote: "origin", branch: "main" }],
	current: "main",
};

const gitWorktreesResult = {
	repository: "/fixture/repo",
	worktrees: [
		{
			path: "/fixture/repo",
			head: "abcdef1234567890",
			branch: "main",
			detached: false,
			bare: false,
			main: true,
			current: true,
		},
	],
};

const gitRemotesResult = {
	repository: "/fixture/repo",
	remotes: [
		{
			name: "origin",
			fetchUrl: "git@example.invalid:org/repo.git",
			pushUrl: "git@example.invalid:org/repo.git",
		},
	],
};

const gitLogResult = {
	repository: "/fixture/repo",
	commits: [
		{
			sha: "a".repeat(40),
			shortSha: "aaaaaaaa",
			subject: "Add thing",
			author: "Dev",
			date: "2026-12-22T10:00:00Z",
			refs: ["HEAD", "main"],
			parents: ["b".repeat(40)],
		},
	],
};

const gitReflogResult = {
	repository: "/fixture/repo",
	entries: [
		{
			sha: "a".repeat(40),
			shortSha: "aaaaaaaa",
			subject: "Add thing",
			author: "Dev",
			date: "2026-12-22T10:00:00Z",
			selector: "HEAD@{0}",
		},
	],
};

const gitCommitResult = {
	repository: "/fixture/repo",
	sha: "a".repeat(40),
	shortSha: "aaaaaaaa",
	subject: "Add thing",
	author: "Dev",
	email: "dev@example.invalid",
	date: "2026-12-22T10:00:00Z",
	refs: ["HEAD", "main"],
	parents: ["b".repeat(40)],
	body: "Body",
	files: [{ path: "src/app.ts", additions: 4, deletions: 2 }],
	diff: "diff --git a/src/app.ts b/src/app.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n",
	truncated: false,
};

const gitOperationResult = {
	repository: "/fixture/repo",
	operation: "cherry-pick",
	current: "feature",
	source: "main",
	onto: "abc",
	commits: ["a".repeat(40)],
	conflicts: ["src/app.ts"],
	status: "UU src/app.ts",
	diff: "diff --git a/src/app.ts b/src/app.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n",
	truncated: false,
};

const gitCherryPlanResult = {
	repository: "/fixture/repo",
	target: "main",
	source: "feature",
	sourceCommits: [
		{
			sha: "a".repeat(40),
			shortSha: "aaaaaaaa",
			subject: "Add thing",
			author: "Dev",
			date: "2026-12-22T10:00:00Z",
		},
	],
	targetCommits: [
		{
			sha: "b".repeat(40),
			shortSha: "bbbbbbbb",
			subject: "Target thing",
			author: "Dev",
			date: "2026-12-22T09:00:00Z",
		},
	],
	missing: ["a".repeat(40)],
	present: [],
	merges: [],
	targetOnly: ["b".repeat(40)],
};

const gitTagsResult = {
	repository: "/fixture/repo",
	tags: [
		{
			name: "v1.0.0",
			sha: "a".repeat(40),
			annotated: true,
			date: "2026-12-22T10:00:00Z",
			subject: "Release 1",
		},
	],
};

const gitStashesResult = {
	repository: "/fixture/repo",
	stashes: [
		{
			index: 0,
			ref: "stash@{0}",
			branch: "main",
			message: "WIP on main",
			date: "2026-12-22T10:00:00Z",
		},
	],
};

const clustersResult = {
	clusters: [
		{
			id: "local-kind",
			context: "kind-local",
			repositories: ["/fixture/repo"],
		},
	],
};

const clusterResourcesResult = {
	cluster: "local-kind",
	namespace: "default",
	output: "NAME READY STATUS\napi-1 1/1 Running\n",
	truncated: false,
	items: [
		{
			kind: "pod",
			name: "api-1",
			status: "Running",
			ready: "1/1",
			restarts: 2,
			containers: ["api"],
			age: "5m",
			createdAt: "2026-12-22T09:55:00Z",
		},
		{
			kind: "deployment",
			name: "api",
			status: "Available",
			ready: "1/1",
			age: "1d",
		},
	],
};

const clusterNamespacesResult = {
	cluster: "local-kind",
	namespaces: ["default", "staging"],
};

const clusterEventsResult = {
	cluster: "local-kind",
	namespace: "default",
	output:
		"15m Warning BackOff pod/api-1 Back-off restarting failed container\n",
	truncated: false,
	events: [
		{
			type: "Warning",
			reason: "BackOff",
			object: "pod/api-1",
			message: "Back-off restarting failed container",
			count: 4,
			lastTimestamp: "2026-12-22T10:00:00Z",
		},
	],
};

const clusterDescribeResult = {
	cluster: "local-kind",
	namespace: "default",
	kind: "pod",
	name: "api-1",
	output: "Name: api-1\nNamespace: default\nStatus: Running\n",
	truncated: false,
};

const podLogsResult = {
	cluster: "local-kind",
	namespace: "default",
	pod: "api-1",
	container: "api",
	previous: false,
	output: "line one\nline two error\n",
	truncated: false,
};

const operationResult = {
	id: "00000000-0000-4000-8000-000000000004",
	scope: "00000000-0000-4000-8000-000000000002",
	kind: "launch",
	digest: "a".repeat(64),
	state: "completed",
	revision: 4,
	createdAt: 1760000000000,
	updatedAt: 1760000005000,
	inspectionRequired: false,
	subject: {
		app: "api",
		target: "start",
		action: "run",
		repository: "/fixture/repo",
	},
	historical: false,
	result: JSON.stringify({
		status: "completed",
		kind: "launch",
		steps: [
			{
				step: "prepare",
				status: "completed",
				durationMs: 1200,
				kind: "command",
				output: "prepared",
			},
			{
				step: "build",
				status: "completed",
				durationMs: 800,
				kind: "command",
				output: "built",
			},
			{
				step: "run",
				status: "completed",
				durationMs: 500,
				kind: "container-run",
			},
		],
		readiness: "ready",
		readinessSource: "endpoint",
		endpoints: [{ name: "web", status: "ready" }],
	}),
};

const envStatus: Capability = {
	name: "env_status",
	description: "Read scope state and owned resources.",
	inputSchema: z.strictObject({
		repository: z.string().optional(),
		workspace: z.string().optional(),
		appFamily: z.boolean().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Show scope status" },
	mcpApp: {
		resourceUri: ENVIRONMENT_STATUS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => statusResult,
};

const envHistory: Capability = {
	name: "env_history",
	description: "List durable operation summaries.",
	inputSchema: z.strictObject({
		offset: z.number().int().min(0).max(128).default(0),
		limit: z.number().int().min(1).max(20).default(20),
		repository: z.string().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Operation history" },
	mcpApp: {
		resourceUri: ENVIRONMENT_HISTORY_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => historyResult,
};

const envLogs: Capability = {
	name: "env_logs",
	description: "Read bounded owned logs.",
	inputSchema: z.strictObject({
		app: z.string(),
		tail: z.number().int().min(1).max(1000).default(200),
		grep: z.string().optional(),
		repository: z.string().optional(),
		worktree: z.string().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Show owned logs" },
	mcpApp: {
		resourceUri: ENVIRONMENT_LOGS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => logsResult,
};

const envWorkspaces: Capability = {
	name: "env_workspaces",
	description: "Browse repository workspaces and worktree app bindings.",
	inputSchema: z.strictObject({
		directory: z.string().optional(),
		repository: z.string().optional(),
		browsed: z.string().optional(),
		change: z.string().optional(),
		session: z.string().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Browse repository workspaces" },
	mcpApp: {
		resourceUri: ENVIRONMENT_WORKSPACES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => workspacesResult,
};

const envServices: Capability = {
	name: "env_services",
	description: "Inspect shared service bindings and state.",
	inputSchema: z.strictObject({}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Shared services" },
	mcpApp: {
		resourceUri: ENVIRONMENT_SERVICES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => servicesResult,
};

const envOperation: Capability = {
	name: "env_operation",
	description: "Read one operation receipt or live output.",
	inputSchema: z.strictObject({
		operationId: z.string(),
		progressOffset: z.number().int().min(0).optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Read operation receipt" },
	mcpApp: {
		resourceUri: ENVIRONMENT_OPERATION_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => operationResult,
};

const envContainerStats: Capability = {
	name: "env_container_stats",
	description: "Read bounded container stats.",
	inputSchema: z.strictObject({}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Show container stats" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CONTAINER_STATS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => containerStatsResult,
};

const envTelemetry: Capability = {
	name: "env_telemetry",
	description: "Read captured application telemetry.",
	inputSchema: z.strictObject({
		app: z.string(),
		traceId: z.string().optional(),
		repository: z.string().optional(),
		worktree: z.string().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Run telemetry" },
	mcpApp: {
		resourceUri: ENVIRONMENT_TELEMETRY_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => telemetryResult,
};

const envNotifications: Capability = {
	name: "env_notifications",
	description: "Read retained workspace notifications.",
	inputSchema: z.strictObject({ workspace: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Workspace notifications" },
	mcpApp: {
		resourceUri: ENVIRONMENT_NOTIFICATIONS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => notificationsResult,
};

const envWorkspaceRetirement: Capability = {
	name: "env_workspace_retirement",
	description: "Preflight workspace retirement.",
	inputSchema: z.strictObject({
		directory: z.string().optional(),
		repository: z.string().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Preflight workspace retirement" },
	mcpApp: {
		resourceUri: ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => workspaceRetirementResult,
};

const envConfigRevision: Capability = {
	name: "env_config_revision",
	description: "Read the configuration revision.",
	inputSchema: z.strictObject({}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Show configuration revision" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CONFIG_REVISION_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => configRevisionResult,
};

const env_gitCapability: Capability = {
	name: "env_git",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repositories: z.array(z.string()).optional() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Show repository git status" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitStatusResult,
};

const env_git_changesCapability: Capability = {
	name: "env_git_changes",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository changes" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_CHANGES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitChangesResult,
};

const env_git_diffCapability: Capability = {
	name: "env_git_diff",
	description: "Read repository git data.",
	inputSchema: z.strictObject({
		repository: z.string(),
		path: z.string(),
		side: z.enum(["all", "staged", "worktree"]).optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Read repository diff" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_DIFF_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitDiffResult,
};

const env_git_branchesCapability: Capability = {
	name: "env_git_branches",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository branches" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_BRANCHES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitBranchesResult,
};

const env_git_worktreesCapability: Capability = {
	name: "env_git_worktrees",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository worktrees" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_WORKTREES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitWorktreesResult,
};

const env_git_remotesCapability: Capability = {
	name: "env_git_remotes",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository remotes" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_REMOTES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitRemotesResult,
};

const env_git_logCapability: Capability = {
	name: "env_git_log",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository commits" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_LOG_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitLogResult,
};

const env_git_reflogCapability: Capability = {
	name: "env_git_reflog",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository reflog" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_REFLOG_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitReflogResult,
};

const env_git_commitCapability: Capability = {
	name: "env_git_commit",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string(), sha: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Read repository commit" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_COMMIT_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitCommitResult,
};

const env_git_operationCapability: Capability = {
	name: "env_git_operation",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Read in-progress git operation" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_OPERATION_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitOperationResult,
};

const env_git_cherry_planCapability: Capability = {
	name: "env_git_cherry_plan",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string(), source: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Plan a cherry-pick" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitCherryPlanResult,
};

const env_git_tagsCapability: Capability = {
	name: "env_git_tags",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository tags" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_TAGS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitTagsResult,
};

const env_git_stashesCapability: Capability = {
	name: "env_git_stashes",
	description: "Read repository git data.",
	inputSchema: z.strictObject({ repository: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List repository stashes" },
	mcpApp: {
		resourceUri: ENVIRONMENT_GIT_STASHES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => gitStashesResult,
};

const envClusters: Capability = {
	name: "env_clusters",
	description: "List Kubernetes clusters.",
	inputSchema: z.strictObject({}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List Kubernetes clusters" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CLUSTERS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => clustersResult,
};

const envClusterResources: Capability = {
	name: "env_cluster_resources",
	description: "Inspect a Kubernetes namespace.",
	inputSchema: z.strictObject({
		cluster: z.string(),
		namespace: z.string(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Inspect Kubernetes namespace" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CLUSTER_RESOURCES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => clusterResourcesResult,
};

const envClusterNamespaces: Capability = {
	name: "env_cluster_namespaces",
	description: "List Kubernetes namespaces.",
	inputSchema: z.strictObject({ cluster: z.string() }),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List Kubernetes namespaces" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => clusterNamespacesResult,
};

const envClusterEvents: Capability = {
	name: "env_cluster_events",
	description: "List Kubernetes namespace events.",
	inputSchema: z.strictObject({
		cluster: z.string(),
		namespace: z.string(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List Kubernetes namespace events" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CLUSTER_EVENTS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => clusterEventsResult,
};

const envClusterDescribe: Capability = {
	name: "env_cluster_describe",
	description: "Describe a Kubernetes resource.",
	inputSchema: z.strictObject({
		cluster: z.string(),
		namespace: z.string(),
		kind: z.string(),
		name: z.string(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Describe Kubernetes resource" },
	mcpApp: {
		resourceUri: ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => clusterDescribeResult,
};

const envPodLogs: Capability = {
	name: "env_pod_logs",
	description: "Read Kubernetes pod logs.",
	inputSchema: z.strictObject({
		cluster: z.string(),
		namespace: z.string(),
		pod: z.string(),
		container: z.string().optional(),
		tail: z.number().int().min(1).max(1000).optional(),
		previous: z.boolean().optional(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "Read Kubernetes pod logs" },
	mcpApp: {
		resourceUri: ENVIRONMENT_POD_LOGS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => podLogsResult,
};

const capabilities: EnvironmentCapabilities = {
	list: () => [
		envList,
		envLaunch,
		envStatus,
		envHistory,
		envLogs,
		envWorkspaces,
		envServices,
		envOperation,
		envContainerStats,
		envTelemetry,
		envNotifications,
		envWorkspaceRetirement,
		envConfigRevision,
		env_gitCapability,
		env_git_changesCapability,
		env_git_diffCapability,
		env_git_branchesCapability,
		env_git_worktreesCapability,
		env_git_remotesCapability,
		env_git_logCapability,
		env_git_reflogCapability,
		env_git_commitCapability,
		env_git_operationCapability,
		env_git_cherry_planCapability,
		env_git_tagsCapability,
		env_git_stashesCapability,
		envClusters,
		envClusterResources,
		envClusterNamespaces,
		envClusterEvents,
		envClusterDescribe,
		envPodLogs,
	],
	invoke: async (name) => {
		if (name === "env_launch")
			return {
				operation: {
					id: "00000000-0000-4000-8000-000000000001",
					state: "issued",
					subject: { app: "api", target: "start" },
				},
				receipt: null,
			};
		if (name === "env_status") return statusResult;
		if (name === "env_history") return historyResult;
		if (name === "env_logs") return logsResult;
		if (name === "env_workspaces") return workspacesResult;
		if (name === "env_services") return servicesResult;
		if (name === "env_operation") return operationResult;
		if (name === "env_container_stats") return containerStatsResult;
		if (name === "env_telemetry") return telemetryResult;
		if (name === "env_notifications") return notificationsResult;
		if (name === "env_workspace_retirement") return workspaceRetirementResult;
		if (name === "env_config_revision") return configRevisionResult;
		if (name === "env_git") return gitStatusResult;
		if (name === "env_git_changes") return gitChangesResult;
		if (name === "env_git_diff") return gitDiffResult;
		if (name === "env_git_branches") return gitBranchesResult;
		if (name === "env_git_worktrees") return gitWorktreesResult;
		if (name === "env_git_remotes") return gitRemotesResult;
		if (name === "env_git_log") return gitLogResult;
		if (name === "env_git_reflog") return gitReflogResult;
		if (name === "env_git_commit") return gitCommitResult;
		if (name === "env_git_operation") return gitOperationResult;
		if (name === "env_git_cherry_plan") return gitCherryPlanResult;
		if (name === "env_git_tags") return gitTagsResult;
		if (name === "env_git_stashes") return gitStashesResult;
		if (name === "env_clusters") return clustersResult;
		if (name === "env_cluster_resources") return clusterResourcesResult;
		if (name === "env_cluster_namespaces") return clusterNamespacesResult;
		if (name === "env_cluster_events") return clusterEventsResult;
		if (name === "env_cluster_describe") return clusterDescribeResult;
		if (name === "env_pod_logs") return podLogsResult;
		return applications;
	},
};

async function connect() {
	const server = createMcpServer(capabilities);
	const [clientTransport, serverTransport] =
		InMemoryTransport.createLinkedPair();
	const client = new Client({ name: "mcp-apps-fixture", version: "1.0.0" });
	await Promise.all([
		server.connect(serverTransport),
		client.connect(clientTransport),
	]);
	return { server, client };
}

test("env_list advertises its app view, serves the self-contained view resource, and keeps the text fallback", async () => {
	const { server, client } = await connect();
	try {
		const { tools } = await client.listTools();
		expect(tools.find((tool) => tool.name === "env_list")?._meta).toEqual({
			ui: {
				resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
				visibility: ["model", "app"],
			},
		});

		const { resources } = await client.listResources();
		expect(resources).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					uri: ENVIRONMENT_APPLICATIONS_APP_URI,
					name: "Available applications",
					title: "Available applications",
					mimeType: mcpAppMimeType,
				}),
			]),
		);

		const read = await client.readResource({
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
		});
		expect(read.contents).toHaveLength(1);
		const [view] = read.contents;
		if (!view || !("text" in view))
			throw new Error("Expected a text UI resource");
		expect(view).toMatchObject({
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
			mimeType: mcpAppMimeType,
			_meta: { ui: { csp: {} } },
		});
		expect(view.text).toContain("<title>Available applications</title>");
		expect(view.text).toContain("ui/initialize");
		expect(view.text).toContain("tools/call");
		expect(view.text).toContain("env_list");
		expect(view.text).toContain("Search applications");
		expect(view.text).toContain("detail-screen");
		expect(view.text).toContain("Back to applications");
		expect(view.text).toContain("is-collapsed");
		expect(view.text).toContain('aria-expanded="false"');
		expect(view.text).not.toMatch(/https?:\/\//);

		const result = await client.callTool({ name: "env_list", arguments: {} });
		expect(result.isError).not.toBe(true);
		expect(result.structuredContent).toEqual(applications);
		expect(result.content).toEqual([
			{ type: "text", text: JSON.stringify(applications) },
		]);
	} finally {
		await client.close();
		await server.close();
	}
});

test("read-only status, history, logs, workspace, services and operation views advertise, serve and keep text fallbacks", async () => {
	const { server, client } = await connect();
	try {
		const { tools } = await client.listTools();
		const { resources } = await client.listResources();
		const views = [
			{
				tool: "env_status",
				uri: ENVIRONMENT_STATUS_APP_URI,
				name: "Environment status",
				title: "Environment status",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Environment status</title>",
					"env_status",
					"Authorized scopes",
					"Owned resources",
					"containerDimensions",
					"is-collapsed",
				],
				result: statusResult,
			},
			{
				tool: "env_history",
				uri: ENVIRONMENT_HISTORY_APP_URI,
				name: "Operation history",
				title: "Operation history",
				arguments: { offset: 0, limit: 20 },
				snippets: [
					"<title>Operation history</title>",
					"env_history",
					"env_operation",
					"Previous",
					"Next",
					"containerDimensions",
					"is-collapsed",
				],
				result: historyResult,
			},
			{
				tool: "env_logs",
				uri: ENVIRONMENT_LOGS_APP_URI,
				name: "Owned logs",
				title: "Owned logs",
				arguments: { app: "api" },
				snippets: [
					"<title>Owned logs</title>",
					"env_logs",
					"Filter log lines",
					"tok-error",
					"containerDimensions",
					"is-collapsed",
				],
				result: logsResult,
			},
			{
				tool: "env_workspaces",
				uri: ENVIRONMENT_WORKSPACES_APP_URI,
				name: "Repository workspaces",
				title: "Repository workspaces",
				arguments: {
					directory: "/fixture/linked/apps/api",
					repository: "/fixture/repo",
					browsed: "/fixture/linked",
					change: "workspace-ui",
					session: "session-1",
				},
				snippets: [
					"<title>Repository workspaces</title>",
					"env_workspaces",
					"Filter worktrees",
					"Current",
					"Bound applications",
					"Browsing only; grants no execution authority.",
					"containerDimensions",
					"is-collapsed",
				],
				result: workspacesResult,
			},
			{
				tool: "env_services",
				uri: ENVIRONMENT_SERVICES_APP_URI,
				name: "Shared services",
				title: "Shared services",
				arguments: {},
				snippets: [
					"<title>Shared services</title>",
					"env_services",
					"Filter services",
					"Configured service bindings",
					"Dependent shared-service leases",
					"containerDimensions",
					"is-collapsed",
				],
				result: servicesResult,
			},
			{
				tool: "env_container_stats",
				uri: ENVIRONMENT_CONTAINER_STATS_APP_URI,
				name: "Container stats",
				title: "Container stats",
				arguments: {},
				snippets: [
					"<title>Container stats</title>",
					"env_container_stats",
					"Filter containers",
					"Observed containers",
					"Read-only container stats",
					"containerDimensions",
					"is-collapsed",
				],
				result: containerStatsResult,
			},
			{
				tool: "env_telemetry",
				uri: ENVIRONMENT_TELEMETRY_APP_URI,
				name: "Application telemetry",
				title: "Application telemetry",
				arguments: { app: "api" },
				snippets: [
					"<title>Application telemetry</title>",
					"env_telemetry",
					"Filter telemetry",
					"Captured",
					"containerDimensions",
					"is-collapsed",
				],
				result: telemetryResult,
			},
			{
				tool: "env_notifications",
				uri: ENVIRONMENT_NOTIFICATIONS_APP_URI,
				name: "Workspace notifications",
				title: "Workspace notifications",
				arguments: { workspace: "/fixture/repo" },
				snippets: [
					"<title>Workspace notifications</title>",
					"env_notifications",
					"Filter notifications",
					"Retained notices",
					"Read-only notice list",
					"containerDimensions",
					"is-collapsed",
				],
				result: notificationsResult,
			},
			{
				tool: "env_workspace_retirement",
				uri: ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
				name: "Workspace retirement preflight",
				title: "Workspace retirement preflight",
				arguments: { directory: "/fixture/repo" },
				snippets: [
					"<title>Workspace retirement preflight</title>",
					"env_workspace_retirement",
					"Filter preflight",
					"Blockers",
					"Read-only retirement preflight",
					"containerDimensions",
					"is-collapsed",
				],
				result: workspaceRetirementResult,
			},
			{
				tool: "env_config_revision",
				uri: ENVIRONMENT_CONFIG_REVISION_APP_URI,
				name: "Configuration revision",
				title: "Configuration revision",
				arguments: {},
				snippets: [
					"<title>Configuration revision</title>",
					"env_config_revision",
					"Filter repositories",
					"Current revision",
					"Read-only configuration revision",
					"containerDimensions",
					"is-collapsed",
				],
				result: configRevisionResult,
			},
			{
				tool: "env_git",
				uri: ENVIRONMENT_GIT_APP_URI,
				name: "Repository git status",
				title: "Repository git status",
				arguments: { repositories: ["/fixture/repo"] },
				snippets: [
					"<title>Repository git status</title>",
					"env_git",
					"Filter repositories",
					"Authorized repositories",
					"Read-only Git status",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitStatusResult,
			},
			{
				tool: "env_git_changes",
				uri: ENVIRONMENT_GIT_CHANGES_APP_URI,
				name: "Repository changes",
				title: "Repository changes",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository changes</title>",
					"env_git_changes",
					"Filter changed paths",
					"Changed paths",
					"Read-only change list",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitChangesResult,
			},
			{
				tool: "env_git_diff",
				uri: ENVIRONMENT_GIT_DIFF_APP_URI,
				name: "Repository diff",
				title: "Repository diff",
				arguments: {
					repository: "/fixture/repo",
					path: "src/app.ts",
					side: "all",
				},
				snippets: [
					"<title>Repository diff</title>",
					"env_git_diff",
					"Filter diff lines",
					"Unified diff",
					"Read-only unified diff",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitDiffResult,
			},
			{
				tool: "env_git_branches",
				uri: ENVIRONMENT_GIT_BRANCHES_APP_URI,
				name: "Repository branches",
				title: "Repository branches",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository branches</title>",
					"env_git_branches",
					"Filter branches",
					"Local branches",
					"Read-only branch list",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitBranchesResult,
			},
			{
				tool: "env_git_worktrees",
				uri: ENVIRONMENT_GIT_WORKTREES_APP_URI,
				name: "Repository worktrees",
				title: "Repository worktrees",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository worktrees</title>",
					"env_git_worktrees",
					"Filter worktrees",
					"Worktrees",
					"Read-only worktree overview",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitWorktreesResult,
			},
			{
				tool: "env_git_remotes",
				uri: ENVIRONMENT_GIT_REMOTES_APP_URI,
				name: "Repository remotes",
				title: "Repository remotes",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository remotes</title>",
					"env_git_remotes",
					"Filter remotes",
					"Configured remotes",
					"Read-only remote list",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitRemotesResult,
			},
			{
				tool: "env_git_log",
				uri: ENVIRONMENT_GIT_LOG_APP_URI,
				name: "Repository commit log",
				title: "Repository commit log",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository commit log</title>",
					"env_git_log",
					"Filter commits",
					"Commits",
					"Read-only commit log",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitLogResult,
			},
			{
				tool: "env_git_reflog",
				uri: ENVIRONMENT_GIT_REFLOG_APP_URI,
				name: "Repository reflog",
				title: "Repository reflog",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository reflog</title>",
					"env_git_reflog",
					"Filter reflog entries",
					"HEAD reflog",
					"Read-only reflog",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitReflogResult,
			},
			{
				tool: "env_git_commit",
				uri: ENVIRONMENT_GIT_COMMIT_APP_URI,
				name: "Repository commit",
				title: "Repository commit",
				arguments: {
					repository: "/fixture/repo",
					sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
				},
				snippets: [
					"<title>Repository commit</title>",
					"env_git_commit",
					"Filter files and diff",
					"Commit metadata",
					"Changed files",
					"Read-only commit detail",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitCommitResult,
			},
			{
				tool: "env_git_operation",
				uri: ENVIRONMENT_GIT_OPERATION_APP_URI,
				name: "In-progress Git operation",
				title: "In-progress Git operation",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>In-progress Git operation</title>",
					"env_git_operation",
					"Filter conflict diff",
					"Operation state",
					"Conflict diff",
					"Read-only operation state",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitOperationResult,
			},
			{
				tool: "env_git_cherry_plan",
				uri: ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI,
				name: "Cherry-pick plan",
				title: "Cherry-pick plan",
				arguments: { repository: "/fixture/repo", source: "feature" },
				snippets: [
					"<title>Cherry-pick plan</title>",
					"env_git_cherry_plan",
					"Filter commits",
					"Source commits",
					"Target commits",
					"Read-only cherry-pick plan",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitCherryPlanResult,
			},
			{
				tool: "env_git_tags",
				uri: ENVIRONMENT_GIT_TAGS_APP_URI,
				name: "Repository tags",
				title: "Repository tags",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository tags</title>",
					"env_git_tags",
					"Filter tags",
					"Tags",
					"Read-only tag list",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitTagsResult,
			},
			{
				tool: "env_git_stashes",
				uri: ENVIRONMENT_GIT_STASHES_APP_URI,
				name: "Repository stashes",
				title: "Repository stashes",
				arguments: { repository: "/fixture/repo" },
				snippets: [
					"<title>Repository stashes</title>",
					"env_git_stashes",
					"Filter stashes",
					"Stashes",
					"Read-only stash list",
					"containerDimensions",
					"is-collapsed",
				],
				result: gitStashesResult,
			},
			{
				tool: "env_clusters",
				uri: ENVIRONMENT_CLUSTERS_APP_URI,
				name: "Kubernetes clusters",
				title: "Kubernetes clusters",
				arguments: {},
				snippets: [
					"<title>Kubernetes clusters</title>",
					"env_clusters",
					"Filter clusters",
					"Authorized clusters",
					"Read-only cluster authorization list",
					"containerDimensions",
					"is-collapsed",
				],
				result: clustersResult,
			},
			{
				tool: "env_cluster_resources",
				uri: ENVIRONMENT_CLUSTER_RESOURCES_APP_URI,
				name: "Kubernetes resources",
				title: "Kubernetes resources",
				arguments: { cluster: "local-kind", namespace: "default" },
				snippets: [
					"<title>Kubernetes resources</title>",
					"env_cluster_resources",
					"Filter resources",
					"Namespace resources",
					"Read-only namespace resources",
					"containerDimensions",
					"is-collapsed",
				],
				result: clusterResourcesResult,
			},
			{
				tool: "env_cluster_namespaces",
				uri: ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI,
				name: "Kubernetes namespaces",
				title: "Kubernetes namespaces",
				arguments: { cluster: "local-kind" },
				snippets: [
					"<title>Kubernetes namespaces</title>",
					"env_cluster_namespaces",
					"Filter namespaces",
					"Non-system namespaces",
					"Read-only namespace list",
					"containerDimensions",
					"is-collapsed",
				],
				result: clusterNamespacesResult,
			},
			{
				tool: "env_cluster_events",
				uri: ENVIRONMENT_CLUSTER_EVENTS_APP_URI,
				name: "Kubernetes events",
				title: "Kubernetes events",
				arguments: { cluster: "local-kind", namespace: "default" },
				snippets: [
					"<title>Kubernetes events</title>",
					"env_cluster_events",
					"Filter events",
					"Recent events",
					"Read-only namespace events",
					"containerDimensions",
					"is-collapsed",
				],
				result: clusterEventsResult,
			},
			{
				tool: "env_cluster_describe",
				uri: ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI,
				name: "Kubernetes describe",
				title: "Kubernetes describe",
				arguments: {
					cluster: "local-kind",
					namespace: "default",
					kind: "pod",
					name: "api-1",
				},
				snippets: [
					"<title>Kubernetes describe</title>",
					"env_cluster_describe",
					"Filter describe output",
					"outputSection",
					"Read-only kubectl describe output",
					"containerDimensions",
					"is-collapsed",
				],
				result: clusterDescribeResult,
			},
			{
				tool: "env_pod_logs",
				uri: ENVIRONMENT_POD_LOGS_APP_URI,
				name: "Kubernetes pod logs",
				title: "Kubernetes pod logs",
				arguments: {
					cluster: "local-kind",
					namespace: "default",
					pod: "api-1",
					container: "api",
				},
				snippets: [
					"<title>Kubernetes pod logs</title>",
					"env_pod_logs",
					"Filter log lines",
					"Pod logs",
					"Read-only bounded pod logs",
					"containerDimensions",
					"is-collapsed",
				],
				result: podLogsResult,
			},
			{
				tool: "env_operation",
				uri: ENVIRONMENT_OPERATION_APP_URI,
				name: "Operation detail",
				title: "Operation detail",
				arguments: {
					operationId: operationResult.id,
					progressOffset: 0,
				},
				snippets: [
					"<title>Operation detail</title>",
					"env_operation",
					"progressOffset",
					"Live output",
					"Read-only operation receipt",
					"containerDimensions",
					"is-collapsed",
				],
				result: operationResult,
			},
		];
		for (const view of views) {
			expect(tools.find((tool) => tool.name === view.tool)?._meta).toEqual({
				ui: {
					resourceUri: view.uri,
					visibility: ["model", "app"],
				},
			});
			expect(resources).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						uri: view.uri,
						name: view.name,
						title: view.title,
						mimeType: mcpAppMimeType,
					}),
				]),
			);
			const read = await client.readResource({ uri: view.uri });
			const [content] = read.contents;
			if (!content || !("text" in content))
				throw new Error("Expected a text UI resource");
			expect(content).toMatchObject({
				uri: view.uri,
				mimeType: mcpAppMimeType,
				_meta: { ui: { csp: {} } },
			});
			expect(content.text).toContain("ui/initialize");
			for (const snippet of view.snippets) {
				expect(content.text).toContain(snippet);
			}
			expect(content.text).not.toMatch(/https?:\/\//);

			const result = await client.callTool({
				name: view.tool,
				arguments: view.arguments,
			});
			expect(result.isError).not.toBe(true);
			expect(result.structuredContent).toEqual(view.result);
			expect(result.content).toEqual([
				{ type: "text", text: JSON.stringify(view.result) },
			]);
		}
	} finally {
		await client.close();
		await server.close();
	}
});

test("env_launch advertises its launch console view and keeps its text fallback", async () => {
	const { server, client } = await connect();
	try {
		const { tools } = await client.listTools();
		expect(tools.find((tool) => tool.name === "env_launch")?._meta).toEqual({
			ui: {
				resourceUri: ENVIRONMENT_LAUNCH_APP_URI,
				visibility: ["model", "app"],
			},
		});
		const { resources } = await client.listResources();
		expect(resources).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					uri: ENVIRONMENT_LAUNCH_APP_URI,
					name: "Launch console",
					title: "Launch console",
					mimeType: mcpAppMimeType,
				}),
			]),
		);
		const read = await client.readResource({
			uri: ENVIRONMENT_LAUNCH_APP_URI,
		});
		const [view] = read.contents;
		if (!view || !("text" in view))
			throw new Error("Expected a text UI resource");
		expect(view).toMatchObject({
			uri: ENVIRONMENT_LAUNCH_APP_URI,
			mimeType: mcpAppMimeType,
			_meta: { ui: { csp: {} } },
		});
		expect(view.text).toContain("<title>Launch console</title>");
		expect(view.text).toContain("ui/initialize");
		expect(view.text).toContain("env_operation");
		expect(view.text).toContain("progressOffset");
		expect(view.text).toContain("containerDimensions");
		expect(view.text).toContain("is-collapsed");
		expect(view.text).toContain('aria-expanded="false"');
		expect(view.text).toContain("--log-height");
		expect(view.text).toContain("env_logs");
		expect(view.text).toContain("Launch output");
		expect(view.text).toContain("Startup logs");
		expect(view.text).toContain("Readiness");
		expect(view.text).not.toContain("Launch completed");
		expect(view.text).not.toMatch(/https?:\/\//);

		const result = await client.callTool({
			name: "env_launch",
			arguments: { app: "api", target: "start" },
		});
		expect(result.isError).not.toBe(true);
		expect(result.structuredContent).toEqual({
			operation: {
				id: "00000000-0000-4000-8000-000000000001",
				state: "issued",
				subject: { app: "api", target: "start" },
			},
			receipt: null,
		});
	} finally {
		await client.close();
		await server.close();
	}
});
