import type {
	McpServer,
	ReadResourceResult,
} from "@modelcontextprotocol/server";
import {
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
} from "../interface/capabilities.ts";
import applicationsHtml from "./apps/available-applications.html.txt" with {
	type: "text",
};
import {
	gitBranchesViewHtml,
	gitChangesViewHtml,
	gitCherryPlanViewHtml,
	gitCommitViewHtml,
	gitDiffViewHtml,
	gitLogViewHtml,
	gitOperationViewHtml,
	gitReflogViewHtml,
	gitRemotesViewHtml,
	gitStashesViewHtml,
	gitStatusViewHtml,
	gitTagsViewHtml,
	gitWorktreesViewHtml,
} from "./apps/git-views.ts";
import historyViewHtml from "./apps/history-view.html.txt" with {
	type: "text",
};
import {
	clusterDescribeViewHtml,
	clusterEventsViewHtml,
	clusterNamespacesViewHtml,
	clusterResourcesViewHtml,
	clustersViewHtml,
	podLogsViewHtml,
} from "./apps/kubernetes-views.ts";
import launchConsoleHtml from "./apps/launch-console.html.txt" with {
	type: "text",
};
import logsViewHtml from "./apps/logs-view.html.txt" with { type: "text" };
import operationViewHtml from "./apps/operation-view.html.txt" with {
	type: "text",
};
import {
	configRevisionViewHtml,
	containerStatsViewHtml,
	notificationsViewHtml,
	telemetryViewHtml,
	workspaceRetirementViewHtml,
} from "./apps/runtime-views.ts";
import servicesViewHtml from "./apps/services-view.html.txt" with {
	type: "text",
};
import statusViewHtml from "./apps/status-view.html.txt" with { type: "text" };
import workspacesViewHtml from "./apps/workspaces-view.html.txt" with {
	type: "text",
};

export const mcpAppMimeType = "text/html;profile=mcp-app";

type McpAppResource = {
	uri: string;
	name: string;
	config: {
		title: string;
		description: string;
		mimeType: string;
		_meta: { ui: { csp: Record<string, unknown> } };
	};
	html: string;
};

const resources: ReadonlyMap<string, McpAppResource> = new Map([
	[
		ENVIRONMENT_APPLICATIONS_APP_URI,
		{
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
			name: "Available applications",
			config: {
				title: "Available applications",
				description:
					"Interactive view of configured environment applications and targets.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: applicationsHtml,
		},
	],
	[
		ENVIRONMENT_LAUNCH_APP_URI,
		{
			uri: ENVIRONMENT_LAUNCH_APP_URI,
			name: "Launch console",
			config: {
				title: "Launch console",
				description:
					"Live build output, launch receipt summary and startup logs.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: launchConsoleHtml,
		},
	],
	[
		ENVIRONMENT_STATUS_APP_URI,
		{
			uri: ENVIRONMENT_STATUS_APP_URI,
			name: "Environment status",
			config: {
				title: "Environment status",
				description:
					"Read-only scope state, owned resources and observed workspace workloads.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: statusViewHtml,
		},
	],
	[
		ENVIRONMENT_HISTORY_APP_URI,
		{
			uri: ENVIRONMENT_HISTORY_APP_URI,
			name: "Operation history",
			config: {
				title: "Operation history",
				description:
					"Paged durable operation summaries with read-only receipt detail.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: historyViewHtml,
		},
	],
	[
		ENVIRONMENT_LOGS_APP_URI,
		{
			uri: ENVIRONMENT_LOGS_APP_URI,
			name: "Owned logs",
			config: {
				title: "Owned logs",
				description:
					"Read-only current or retained logs for one owned application instance.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: logsViewHtml,
		},
	],
	[
		ENVIRONMENT_WORKSPACES_APP_URI,
		{
			uri: ENVIRONMENT_WORKSPACES_APP_URI,
			name: "Repository workspaces",
			config: {
				title: "Repository workspaces",
				description:
					"Read-only repository family overview with worktrees and configured app bindings.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: workspacesViewHtml,
		},
	],
	[
		ENVIRONMENT_SERVICES_APP_URI,
		{
			uri: ENVIRONMENT_SERVICES_APP_URI,
			name: "Shared services",
			config: {
				title: "Shared services",
				description:
					"Configured service bindings and controller-wide shared-service state.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: servicesViewHtml,
		},
	],
	[
		ENVIRONMENT_OPERATION_APP_URI,
		{
			uri: ENVIRONMENT_OPERATION_APP_URI,
			name: "Operation detail",
			config: {
				title: "Operation detail",
				description:
					"Read-only operation receipt, staged progress and bounded live output.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: operationViewHtml,
		},
	],
	[
		ENVIRONMENT_CONTAINER_STATS_APP_URI,
		{
			uri: ENVIRONMENT_CONTAINER_STATS_APP_URI,
			name: "Container stats",
			config: {
				title: "Container stats",
				description:
					"Read-only CPU, memory, network and PID stats for scoped and shared-service containers.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: containerStatsViewHtml,
		},
	],
	[
		ENVIRONMENT_TELEMETRY_APP_URI,
		{
			uri: ENVIRONMENT_TELEMETRY_APP_URI,
			name: "Application telemetry",
			config: {
				title: "Application telemetry",
				description:
					"Read-only in-memory OTLP logs and trace summaries with span-tree inspection.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: telemetryViewHtml,
		},
	],
	[
		ENVIRONMENT_NOTIFICATIONS_APP_URI,
		{
			uri: ENVIRONMENT_NOTIFICATIONS_APP_URI,
			name: "Workspace notifications",
			config: {
				title: "Workspace notifications",
				description:
					"Read-only retained workspace notifications with failure diagnosis and actionable state.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: notificationsViewHtml,
		},
	],
	[
		ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
		{
			uri: ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
			name: "Workspace retirement preflight",
			config: {
				title: "Workspace retirement preflight",
				description:
					"Read-only retirement blockers, owned resources, leases and commit-retention checks.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: workspaceRetirementViewHtml,
		},
	],
	[
		ENVIRONMENT_CONFIG_REVISION_APP_URI,
		{
			uri: ENVIRONMENT_CONFIG_REVISION_APP_URI,
			name: "Configuration revision",
			config: {
				title: "Configuration revision",
				description:
					"Read-only environments.json digest, counts and authorized repositories.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: configRevisionViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_APP_URI,
		{
			uri: ENVIRONMENT_GIT_APP_URI,
			name: "Repository git status",
			config: {
				title: "Repository git status",
				description:
					"Read-only branch, dirty-file, ahead/behind and detached-HEAD status across authorized repositories.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitStatusViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_CHANGES_APP_URI,
		{
			uri: ENVIRONMENT_GIT_CHANGES_APP_URI,
			name: "Repository changes",
			config: {
				title: "Repository changes",
				description:
					"Read-only changed paths with staged/worktree state and added/deleted line counts.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitChangesViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_DIFF_APP_URI,
		{
			uri: ENVIRONMENT_GIT_DIFF_APP_URI,
			name: "Repository diff",
			config: {
				title: "Repository diff",
				description: "Read-only bounded unified diff for one changed path.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitDiffViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_BRANCHES_APP_URI,
		{
			uri: ENVIRONMENT_GIT_BRANCHES_APP_URI,
			name: "Repository branches",
			config: {
				title: "Repository branches",
				description:
					"Read-only local and remote-tracking branches with upstream and ahead/behind state.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitBranchesViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_WORKTREES_APP_URI,
		{
			uri: ENVIRONMENT_GIT_WORKTREES_APP_URI,
			name: "Repository worktrees",
			config: {
				title: "Repository worktrees",
				description:
					"Read-only worktree list with branch, HEAD, main/current, locked and prunable state.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitWorktreesViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_REMOTES_APP_URI,
		{
			uri: ENVIRONMENT_GIT_REMOTES_APP_URI,
			name: "Repository remotes",
			config: {
				title: "Repository remotes",
				description:
					"Read-only configured remotes with sanitized fetch and push URLs.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitRemotesViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_LOG_APP_URI,
		{
			uri: ENVIRONMENT_GIT_LOG_APP_URI,
			name: "Repository commit log",
			config: {
				title: "Repository commit log",
				description:
					"Read-only commit history from current HEAD with SHA, subject, author, date and refs.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitLogViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_REFLOG_APP_URI,
		{
			uri: ENVIRONMENT_GIT_REFLOG_APP_URI,
			name: "Repository reflog",
			config: {
				title: "Repository reflog",
				description:
					"Read-only current-HEAD reflog entries with selector, SHA, subject, author and date.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitReflogViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_COMMIT_APP_URI,
		{
			uri: ENVIRONMENT_GIT_COMMIT_APP_URI,
			name: "Repository commit",
			config: {
				title: "Repository commit",
				description:
					"Read-only commit metadata, changed-file stats and bounded unified diff.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitCommitViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_OPERATION_APP_URI,
		{
			uri: ENVIRONMENT_GIT_OPERATION_APP_URI,
			name: "In-progress Git operation",
			config: {
				title: "In-progress Git operation",
				description:
					"Read-only cherry-pick, rebase, merge or revert state with conflicts and bounded diff.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitOperationViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI,
		{
			uri: ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI,
			name: "Cherry-pick plan",
			config: {
				title: "Cherry-pick plan",
				description:
					"Read-only source and target commit logs with patch-equivalent presence and merge markers.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitCherryPlanViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_TAGS_APP_URI,
		{
			uri: ENVIRONMENT_GIT_TAGS_APP_URI,
			name: "Repository tags",
			config: {
				title: "Repository tags",
				description:
					"Read-only tag list with object SHA, annotated state, date and subject.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitTagsViewHtml,
		},
	],
	[
		ENVIRONMENT_GIT_STASHES_APP_URI,
		{
			uri: ENVIRONMENT_GIT_STASHES_APP_URI,
			name: "Repository stashes",
			config: {
				title: "Repository stashes",
				description:
					"Read-only stash list with index, ref, branch, message and date.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: gitStashesViewHtml,
		},
	],
	[
		ENVIRONMENT_CLUSTERS_APP_URI,
		{
			uri: ENVIRONMENT_CLUSTERS_APP_URI,
			name: "Kubernetes clusters",
			config: {
				title: "Kubernetes clusters",
				description:
					"Authorized Kubernetes clusters with ID, context and repository scope.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: clustersViewHtml,
		},
	],
	[
		ENVIRONMENT_CLUSTER_RESOURCES_APP_URI,
		{
			uri: ENVIRONMENT_CLUSTER_RESOURCES_APP_URI,
			name: "Kubernetes resources",
			config: {
				title: "Kubernetes resources",
				description:
					"Bounded wide table of deployments, statefulsets, pods and services in one namespace.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: clusterResourcesViewHtml,
		},
	],
	[
		ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI,
		{
			uri: ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI,
			name: "Kubernetes namespaces",
			config: {
				title: "Kubernetes namespaces",
				description:
					"Non-system Kubernetes namespaces in one authorized cluster.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: clusterNamespacesViewHtml,
		},
	],
	[
		ENVIRONMENT_CLUSTER_EVENTS_APP_URI,
		{
			uri: ENVIRONMENT_CLUSTER_EVENTS_APP_URI,
			name: "Kubernetes events",
			config: {
				title: "Kubernetes events",
				description:
					"Recent bounded namespace events with type, reason, object and message.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: clusterEventsViewHtml,
		},
	],
	[
		ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI,
		{
			uri: ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI,
			name: "Kubernetes describe",
			config: {
				title: "Kubernetes describe",
				description:
					"Bounded kubectl describe output for one named resource kind.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: clusterDescribeViewHtml,
		},
	],
	[
		ENVIRONMENT_POD_LOGS_APP_URI,
		{
			uri: ENVIRONMENT_POD_LOGS_APP_URI,
			name: "Kubernetes pod logs",
			config: {
				title: "Kubernetes pod logs",
				description:
					"Bounded tail logs for one pod, optionally a container or previous instance.",
				mimeType: mcpAppMimeType,
				// The document is self-contained: no external origins are needed.
				_meta: { ui: { csp: {} } },
			},
			html: podLogsViewHtml,
		},
	],
]);

/** Resource documents referenced by capability registry `mcpApp` metadata.
 * Each view is registered once and its static HTML/asset bundle is embedded in
 * the built server, like the bundled Agent Skill. */
export function mcpAppResources(capabilities: EnvironmentCapabilities) {
	const uris = new Set<string>();
	for (const capability of capabilities.list()) {
		if (!capability.mcpApp) continue;
		uris.add(capability.mcpApp.resourceUri);
	}
	return [...uris].map((uri) => {
		const resource = resources.get(uri);
		if (!resource) throw new Error(`Unsupported MCP App resource: ${uri}`);
		return resource;
	});
}

/** Attach the UI resources alongside the MCP tool surface derived from the
 * same capability registry. Non-app hosts simply ignore the resource metadata. */
export function attachMcpAppResources(
	server: McpServer,
	capabilities: EnvironmentCapabilities,
) {
	for (const resource of mcpAppResources(capabilities)) {
		server.registerResource(
			resource.name,
			resource.uri,
			resource.config,
			async (): Promise<ReadResourceResult> => ({
				contents: [
					{
						uri: resource.uri,
						mimeType: resource.config.mimeType,
						text: resource.html,
						_meta: resource.config._meta,
					},
				],
			}),
		);
	}
}
