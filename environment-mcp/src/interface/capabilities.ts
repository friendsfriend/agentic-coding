import path from "node:path";
import * as z from "zod/v4";
import { AppRepositoryFamilyError } from "../configuration/app-repository-family.ts";
import {
	ConfigurationBusyRefusal,
	configurationExecutionBlockers,
} from "../domain/configuration-busy.ts";
import {
	type ConfigurationMutation,
	type ConfigurationMutationResult,
	configurationMutationApps,
} from "../domain/configuration-write.ts";
import type { ControllerSafetyInventory } from "../domain/controller-safety.ts";
import {
	executionIntentSchema,
	launchIntentSchema,
} from "../domain/execution.ts";
import type { GitActionPort } from "../domain/git-actions.ts";
import type { GitStatusPort } from "../domain/git-status.ts";
import type { KubernetesPort } from "../domain/kubernetes.ts";
import { OperationRefusal } from "../domain/operation.ts";
import type { ProviderPort } from "../domain/provider.ts";
import { providerRepositoryMatches } from "../domain/provider-repository.ts";
import {
	buildWorkspaceSnapshot,
	resolveWorkspaceDirectory,
	type WorkspaceAppRef,
} from "../domain/workspace.ts";
import type { createCatalogService } from "../services/catalog-service.ts";
import type { ConfigurationWriteService } from "../services/configuration-write-service.ts";
import type { ExecutionSession } from "../services/execution-service.ts";

export type CapabilityAnnotations = {
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	idempotentHint?: boolean;
	openWorldHint?: boolean;
};
export type CapabilityMcpApp = {
	resourceUri: string;
	visibility?: readonly ("model" | "app")[];
};
/** The MCP App view resource served alongside a tool call. This is presentation
 * metadata only; the capability handler stays independent of MCP. */
export const ENVIRONMENT_APPLICATIONS_APP_URI =
	"ui://environment-mcp/applications";
export const ENVIRONMENT_LAUNCH_APP_URI = "ui://environment-mcp/launch";
export const ENVIRONMENT_STATUS_APP_URI = "ui://environment-mcp/status";
export const ENVIRONMENT_HISTORY_APP_URI = "ui://environment-mcp/history";
export const ENVIRONMENT_LOGS_APP_URI = "ui://environment-mcp/logs";
export const ENVIRONMENT_WORKSPACES_APP_URI = "ui://environment-mcp/workspaces";
export const ENVIRONMENT_SERVICES_APP_URI = "ui://environment-mcp/services";
export const ENVIRONMENT_OPERATION_APP_URI = "ui://environment-mcp/operation";
export const ENVIRONMENT_CONTAINER_STATS_APP_URI =
	"ui://environment-mcp/container-stats";
export const ENVIRONMENT_TELEMETRY_APP_URI = "ui://environment-mcp/telemetry";
export const ENVIRONMENT_NOTIFICATIONS_APP_URI =
	"ui://environment-mcp/notifications";
export const ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI =
	"ui://environment-mcp/workspace-retirement";
export const ENVIRONMENT_CONFIG_REVISION_APP_URI =
	"ui://environment-mcp/config-revision";
export const ENVIRONMENT_GIT_APP_URI = "ui://environment-mcp/git";
export const ENVIRONMENT_GIT_CHANGES_APP_URI =
	"ui://environment-mcp/git-changes";
export const ENVIRONMENT_GIT_DIFF_APP_URI = "ui://environment-mcp/git-diff";
export const ENVIRONMENT_GIT_BRANCHES_APP_URI =
	"ui://environment-mcp/git-branches";
export const ENVIRONMENT_GIT_WORKTREES_APP_URI =
	"ui://environment-mcp/git-worktrees";
export const ENVIRONMENT_GIT_REMOTES_APP_URI =
	"ui://environment-mcp/git-remotes";
export const ENVIRONMENT_GIT_LOG_APP_URI = "ui://environment-mcp/git-log";
export const ENVIRONMENT_GIT_REFLOG_APP_URI = "ui://environment-mcp/git-reflog";
export const ENVIRONMENT_GIT_COMMIT_APP_URI = "ui://environment-mcp/git-commit";
export const ENVIRONMENT_GIT_OPERATION_APP_URI =
	"ui://environment-mcp/git-operation";
export const ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI =
	"ui://environment-mcp/git-cherry-plan";
export const ENVIRONMENT_GIT_TAGS_APP_URI = "ui://environment-mcp/git-tags";
export const ENVIRONMENT_GIT_STASHES_APP_URI =
	"ui://environment-mcp/git-stashes";
export const ENVIRONMENT_CLUSTERS_APP_URI = "ui://environment-mcp/clusters";
export const ENVIRONMENT_CLUSTER_RESOURCES_APP_URI =
	"ui://environment-mcp/cluster-resources";
export const ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI =
	"ui://environment-mcp/cluster-namespaces";
export const ENVIRONMENT_CLUSTER_EVENTS_APP_URI =
	"ui://environment-mcp/cluster-events";
export const ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI =
	"ui://environment-mcp/cluster-describe";
export const ENVIRONMENT_POD_LOGS_APP_URI = "ui://environment-mcp/pod-logs";
export const ENVIRONMENT_PROVIDERS_APP_URI = "ui://environment-mcp/providers";
export const ENVIRONMENT_PROVIDER_REPOS_APP_URI =
	"ui://environment-mcp/provider-repos";
export const ENVIRONMENT_PROVIDER_CHECKOUT_SOURCE_APP_URI =
	"ui://environment-mcp/provider-checkout-source";
export const ENVIRONMENT_PROVIDER_REPOSITORY_APP_URI =
	"ui://environment-mcp/provider-repository";
export const ENVIRONMENT_PROVIDER_CHANGES_APP_URI =
	"ui://environment-mcp/provider-changes";
export const ENVIRONMENT_PROVIDER_CHANGE_APP_URI =
	"ui://environment-mcp/provider-change";
export const ENVIRONMENT_PROVIDER_CHANGE_FILES_APP_URI =
	"ui://environment-mcp/provider-change-files";
export const ENVIRONMENT_PROVIDER_CHANGE_VERSIONS_APP_URI =
	"ui://environment-mcp/provider-change-versions";
export const ENVIRONMENT_PROVIDER_ISSUES_APP_URI =
	"ui://environment-mcp/provider-issues";
export const ENVIRONMENT_PROVIDER_ISSUE_APP_URI =
	"ui://environment-mcp/provider-issue";
export const ENVIRONMENT_PROVIDER_DISCUSSIONS_APP_URI =
	"ui://environment-mcp/provider-discussions";
export const ENVIRONMENT_PROVIDER_ISSUE_COMMENTS_APP_URI =
	"ui://environment-mcp/provider-issue-comments";
export const ENVIRONMENT_PROVIDER_PIPELINES_APP_URI =
	"ui://environment-mcp/provider-pipelines";
export const ENVIRONMENT_PROVIDER_JOBS_APP_URI =
	"ui://environment-mcp/provider-jobs";
export const ENVIRONMENT_PROVIDER_JOB_LOGS_APP_URI =
	"ui://environment-mcp/provider-job-logs";
export const ENVIRONMENT_PROVIDER_WRITES_APP_URI =
	"ui://environment-mcp/provider-writes";
export type Capability = {
	name: string;
	description: string;
	inputSchema: z.ZodType;
	outputSchema: z.ZodType;
	annotations: CapabilityAnnotations;
	/** Neutral label for the OpenTUI/plugin surface; carries no styling. */
	ui: { label: string };
	mcpApp?: CapabilityMcpApp;
	invoke(
		input: Record<string, unknown>,
		context: { signal: AbortSignal },
	): Promise<Record<string, unknown>>;
};
export type CapabilityContext = { signal: AbortSignal };
export type EnvironmentCapabilities = {
	list(): readonly Capability[];
	invoke(
		name: string,
		input: unknown,
		context: CapabilityContext,
	): Promise<Record<string, unknown>>;
};

const output = z.record(z.string(), z.unknown());
const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

function capability<I extends z.ZodType>(
	name: string,
	label: string,
	description: string,
	inputSchema: I,
	annotations: CapabilityAnnotations,
	invoke: (
		input: z.output<I>,
		context: CapabilityContext,
	) => Promise<Record<string, unknown>>,
	mcpApp?: CapabilityMcpApp,
): Capability {
	return {
		name,
		description,
		inputSchema,
		outputSchema: output,
		annotations,
		ui: { label },
		...(mcpApp ? { mcpApp } : {}),
		async invoke(raw, context) {
			const input = inputSchema.parse(raw);
			const result = await invoke(input, context);
			if (Buffer.byteLength(JSON.stringify(result)) > 128 * 1024)
				throw new Error("capability-result-limit");
			return result;
		},
	};
}

/** The single capability registry. MCP and OpenTUI both enumerate and invoke
 * this list; neither owns a separate action table or implementation. */
export function createCapabilities(deps: {
	notifications?: import("../services/workspace-notifications.ts").WorkspaceNotificationAccess;
	catalog: ReturnType<typeof createCatalogService>;
	repositories: readonly string[];
	git: GitStatusPort;
	gitActions: GitActionPort;
	providers?: ProviderPort;
	kubernetes?: KubernetesPort;
	config?: Pick<ConfigurationWriteService, "revision" | "preview" | "apply">;
	provisioning?: ReturnType<
		typeof import("../services/provider-provisioning.ts").createProviderProvisioning
	>;
	protectedRepository?: (
		repository: string,
	) => { repository: string; valid: boolean } | undefined;
	execution?: ExecutionSession;
	refresh?: () => Record<string, unknown>;
	/** Controller-wide read-only safety facts across authenticated scopes. */
	safety?: ControllerSafetyInventory;
	/** Configured app identities for workspace association only. Never grants
	 * execution authority to a discovered directory. */
	workspaceApps?: () => readonly WorkspaceAppRef[];
}): EnvironmentCapabilities {
	const providers = deps.providers;
	const provisioning = deps.provisioning;
	const repositoryVisible = (directory: string) => {
		const protectedRoot = deps.protectedRepository?.(directory);
		return (
			!protectedRoot ||
			(protectedRoot.valid &&
				deps.repositories.includes(protectedRoot.repository))
		);
	};
	const authorizeWorkspacePath = (directory: string) => {
		if (!repositoryVisible(directory))
			throw new OperationRefusal("repository-unauthorized");
		return directory;
	};
	const authorizedWorkspaceDirectory = (
		input: Parameters<typeof resolveWorkspaceDirectory>[0] & {
			browsed?: string;
		},
	) => {
		const directory = authorizeWorkspacePath(resolveWorkspaceDirectory(input));
		if (input.browsed !== undefined)
			authorizeWorkspacePath(path.resolve(input.browsed));
		return directory;
	};
	const localRepository = z
		.string()
		.min(1)
		.max(4096)
		.describe("Absolute local directory path to the Git repository.");
	const sessionFlag = z
		.boolean()
		.default(false)
		.describe(
			"Set true to target the current working-directory repository outside the configured allowlist.",
		);
	const providerName = z
		.string()
		.regex(/^[a-z][a-z0-9-]{0,63}$/)
		.describe("Configured provider name from env_providers.");
	const providerRepository = z
		.string()
		.min(1)
		.max(256)
		.describe(
			"Provider repository slug (e.g. 'owner/repo' or 'group/project'), not a local path.",
		);
	const providerState = z
		.enum(["open", "closed", "all"])
		.default("open")
		.describe("Filter by state: open (default), closed, or all.");
	const providerNumber = z
		.number()
		.int()
		.min(1)
		.max(Number.MAX_SAFE_INTEGER)
		.describe("Pull/merge request or issue number on the provider.");
	const providerPipelineId = z
		.number()
		.int()
		.min(1)
		.max(Number.MAX_SAFE_INTEGER)
		.describe("CI pipeline or workflow run ID on the provider.");
	const providerJobId = z
		.number()
		.int()
		.min(1)
		.max(Number.MAX_SAFE_INTEGER)
		.describe("CI job ID on the provider.");
	const providerHeadSha = z
		.string()
		.regex(/^[a-f0-9]{40}$/)
		.describe(
			"Exact 40-char hex head commit SHA; re-read and verified before writing.",
		);
	const providerRequestId = z
		.string()
		.regex(/^[A-Za-z0-9_-]{1,128}$/)
		.describe(
			"Caller-chosen idempotency key (1-128 ASCII letters, digits, '_' or '-').",
		);
	const providerConfirm = z
		.string()
		.regex(/^[a-f0-9]{64}$/)
		.optional()
		.describe(
			"64-char hex intent digest from a preview response; omit on the first call to preview.",
		);
	const gitPassphrase = z
		.string()
		.min(1)
		.max(1024)
		.refine((value) => !/[\0\r\n]/.test(value))
		.describe(
			"Optional one-time SSH key passphrase; excluded from the digest and never stored.",
		);
	const providerScope = z
		.enum(["change", "issue"])
		.describe("Target item kind: 'change' (PR/MR) or 'issue'.");
	const providerDiscussionId = z
		.string()
		.regex(/^[A-Za-z0-9_-]{1,128}$/)
		.describe(
			"Discussion or comment thread ID from env_provider_discussions (1-128 ASCII letters, digits, '_' or '-').",
		);
	const providerLabels = z
		.array(
			z
				.string()
				.trim()
				.min(1)
				.max(100)
				.refine((value) => !value.includes(",")),
		)
		.min(1)
		.max(50)
		.describe("One or more label names to append (no commas).");
	const providerAssignees = z
		.array(z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/))
		.min(1)
		.max(10)
		.describe("Usernames to set as assignees (replaces existing assignees).");
	const providerCapabilities: Capability[] = providers
		? [
				capability(
					"env_providers",
					"List providers",
					"List configured GitHub/GitLab providers with type, base URL, username and whether a token reference resolves.",
					z.strictObject({}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async () => ({ providers: providers.list() }),
					{
						resourceUri: ENVIRONMENT_PROVIDERS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_repos",
					"Search provider repositories",
					"Search at most 20 repositories on one configured provider by name or namespace.",
					z.strictObject({
						provider: providerName,
						query: z
							.string()
							.trim()
							.min(1)
							.max(256)
							.describe("Repository name or namespace search query."),
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, query }, { signal }) => ({
						provider,
						query,
						repositories: await providers.repositories(provider, query, signal),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_REPOS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_checkout_source",
					"Inspect provider checkout source",
					"Inspect a configured provider repository by namespaced name or Git remote URL and list branch choices. Search bare names with env_provider_repos and select a namespaced result explicitly.",
					z.strictObject({
						provider: providerName,
						repository: z.string().trim().min(1).max(4096),
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository }, { signal }) =>
						providers.checkoutSource(provider, repository, signal),
					{
						resourceUri: ENVIRONMENT_PROVIDER_CHECKOUT_SOURCE_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_repository",
					"Resolve provider repository",
					"Resolve one local repository's git remotes to configured GitHub/GitLab provider repository slugs without a network call.",
					z.strictObject({
						repository: localRepository,
						session: sessionFlag,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async ({ repository, session }, { signal }) => {
						if (!session && !deps.repositories.includes(repository))
							throw new OperationRefusal("repository-unauthorized");
						const remotes = await deps.gitActions.remotes(repository, signal);
						const matches = remotes.remotes
							.flatMap((remote) =>
								providerRepositoryMatches(providers.list(), remote.fetchUrl),
							)
							.filter(
								(match, index, all) =>
									all.findIndex(
										(candidate) =>
											candidate.provider === match.provider &&
											candidate.reference === match.reference,
									) === index,
							);
						return { repository, matches };
					},
					{
						resourceUri: ENVIRONMENT_PROVIDER_REPOSITORY_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_changes",
					"List provider changes",
					"List at most 50 pull requests or merge requests for one provider repository slug.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						state: providerState,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, state }, { signal }) => ({
						provider,
						repository,
						state,
						changes: await providers.changes(
							provider,
							repository,
							state,
							signal,
						),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_CHANGES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_change",
					"Show provider change",
					"Read one pull request or merge request with title, state, branches, author, body and bounded counts.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, number }, { signal }) => ({
						provider,
						repository,
						number,
						change: await providers.change(
							provider,
							repository,
							number,
							signal,
						),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_CHANGE_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_change_files",
					"List provider change files",
					"List at most 100 changed files for one pull request or merge request with status, counts and up to 48 KiB of aggregate patch text.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, number }, { signal }) => ({
						provider,
						repository,
						number,
						...(await providers.changeFiles(
							provider,
							repository,
							number,
							signal,
						)),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_CHANGE_FILES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_change_versions",
					"List provider change versions",
					"List at most 100 commits or versions for one pull request or merge request with SHA, message and author/date when available.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, number }, { signal }) => ({
						provider,
						repository,
						number,
						versions: await providers.changeVersions(
							provider,
							repository,
							number,
							signal,
						),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_CHANGE_VERSIONS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_issues",
					"List provider issues",
					"List at most 50 issues for one provider repository slug. GitHub pull-request entries are excluded.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						state: providerState,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, state }, { signal }) => ({
						provider,
						repository,
						state,
						issues: await providers.issues(provider, repository, state, signal),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_ISSUES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_issue",
					"Show provider issue",
					"Read one issue with title, state, author, labels, body and timestamps.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, number }, { signal }) => ({
						provider,
						repository,
						number,
						issue: await providers.issue(provider, repository, number, signal),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_ISSUE_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_discussions",
					"List provider discussions",
					"List at most 50 review comments or merge-request discussion notes for one change with author, body, timestamp and resolution when available.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, number }, { signal }) => ({
						provider,
						repository,
						number,
						discussions: await providers.discussions(
							provider,
							repository,
							number,
							signal,
						),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_DISCUSSIONS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_issue_comments",
					"List provider issue comments",
					"List at most 50 issue comments or notes for one issue with author, body, timestamp and resolution when available.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, number }, { signal }) => ({
						provider,
						repository,
						number,
						comments: await providers.issueComments(
							provider,
							repository,
							number,
							signal,
						),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_ISSUE_COMMENTS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_pipelines",
					"List provider pipelines",
					"List at most 30 recent CI pipelines or workflow runs for one provider repository slug, optionally filtered by branch ref.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						ref: z
							.string()
							.min(1)
							.max(255)
							.optional()
							.describe("Optional branch or ref name to filter pipelines."),
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, ref }, { signal }) => ({
						provider,
						repository,
						...(ref ? { ref } : {}),
						pipelines: await providers.pipelines(
							provider,
							repository,
							signal,
							ref,
						),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_PIPELINES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_jobs",
					"List provider pipeline jobs",
					"List at most 30 jobs for one CI pipeline or workflow run on a configured provider. Use env_provider_job_logs for bounded logs or env_provider_retry_job to retry a job.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						pipeline: providerPipelineId,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, pipeline }, { signal }) => ({
						provider,
						repository,
						pipeline,
						jobs: await providers.jobs(provider, repository, pipeline, signal),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_JOBS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_comment_change",
					"Comment on provider change",
					"Preview or post one comment on a pull request or merge request.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						body: z
							.string()
							.trim()
							.min(1)
							.max(16000)
							.describe("Comment body text."),
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, body, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "comment-change",
								provider,
								repository,
								number,
								body,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_comment_issue",
					"Comment on provider issue",
					"Preview or post one comment on an issue.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						body: z
							.string()
							.trim()
							.min(1)
							.max(16000)
							.describe("Comment body text."),
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, body, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "comment-issue",
								provider,
								repository,
								number,
								body,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_approve_change",
					"Approve exact provider change",
					"Preview or approve one pull request or merge request at an exact 40-character head SHA.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						sha: providerHeadSha,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, sha, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "approve-change",
								provider,
								repository,
								number,
								sha,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_merge_change",
					"Merge provider change",
					"Preview or merge one pull request or merge request at an exact 40-character head SHA. mergeMethod applies to GitHub.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						sha: providerHeadSha,
						mergeMethod: z
							.enum(["merge", "squash", "rebase"])
							.default("merge")
							.describe("GitHub merge strategy: merge, squash, or rebase."),
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{
							provider,
							repository,
							number,
							sha,
							mergeMethod,
							requestId,
							confirm,
						},
						{ signal },
					) =>
						providers.write(
							{
								action: "merge-change",
								provider,
								repository,
								number,
								sha,
								mergeMethod,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_set_issue_state",
					"Set provider issue state",
					"Preview or open/close one issue.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						state: z
							.enum(["open", "closed"])
							.describe("Target issue state: open or closed."),
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, state, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "set-issue-state",
								provider,
								repository,
								number,
								state,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_rebase_change",
					"Rebase provider change",
					"Preview or request a GitLab merge-request rebase. GitHub changes refuse.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "rebase-change",
								provider,
								repository,
								number,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_unapprove_change",
					"Unapprove provider change",
					"Preview or withdraw approval from one change at an exact 40-character head SHA. GitHub dismisses the configured account's latest approval; GitLab calls unapprove.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						sha: providerHeadSha,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, sha, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "unapprove-change",
								provider,
								repository,
								number,
								sha,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_reply_discussion",
					"Reply to provider discussion",
					"Preview or post a reply to one change discussion or issue comment thread. Change replies use GitHub review-comment threads and GitLab discussions; issue replies add an issue comment.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						scope: providerScope,
						discussionId: providerDiscussionId,
						body: z
							.string()
							.trim()
							.min(1)
							.max(16_000)
							.describe("Reply body text."),
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{
							provider,
							repository,
							number,
							scope,
							discussionId,
							body,
							requestId,
							confirm,
						},
						{ signal },
					) =>
						providers.write(
							{
								action: "reply-discussion",
								provider,
								repository,
								number,
								scope,
								discussionId,
								body,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_set_discussion_resolved",
					"Resolve provider discussion",
					"Preview or resolve/unresolve one discussion. GitLab toggles the merge-request discussion; GitHub resolves or unresolves the review thread containing the selected comment.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						discussionId: providerDiscussionId,
						resolved: z
							.boolean()
							.describe("Set true to resolve or false to unresolve."),
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{
							provider,
							repository,
							number,
							discussionId,
							resolved,
							requestId,
							confirm,
						},
						{ signal },
					) =>
						providers.write(
							{
								action: "set-discussion-resolved",
								provider,
								repository,
								number,
								discussionId,
								resolved,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_add_labels",
					"Add provider labels",
					"Preview or append one or more labels to a change or issue (existing labels are preserved).",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						scope: providerScope,
						labels: providerLabels,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, number, scope, labels, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "add-labels",
								provider,
								repository,
								number,
								scope,
								labels,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_set_assignees",
					"Set provider assignees",
					"Preview or replace the assignees of a change or issue. GitHub usernames are sent directly; GitLab usernames are resolved to user IDs first.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						number: providerNumber,
						scope: providerScope,
						assignees: providerAssignees,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{
							provider,
							repository,
							number,
							scope,
							assignees,
							requestId,
							confirm,
						},
						{ signal },
					) =>
						providers.write(
							{
								action: "set-assignees",
								provider,
								repository,
								number,
								scope,
								assignees,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_retry_job",
					"Retry provider job",
					"Preview or retry one CI job (GitHub reruns the workflow job; GitLab retries the job).",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						job: providerJobId,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, job, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "retry-job",
								provider,
								repository,
								job,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_retry_pipeline",
					"Retry provider pipeline",
					"Preview or retry one CI pipeline or workflow run (GitHub reruns the run; GitLab retries failed pipeline jobs).",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						pipeline: providerPipelineId,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, pipeline, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "retry-pipeline",
								provider,
								repository,
								pipeline,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_cancel_pipeline",
					"Cancel provider pipeline",
					"Preview or cancel one CI pipeline or workflow run.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						pipeline: providerPipelineId,
						requestId: providerRequestId,
						confirm: providerConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: true,
					},
					async (
						{ provider, repository, pipeline, requestId, confirm },
						{ signal },
					) =>
						providers.write(
							{
								action: "cancel-pipeline",
								provider,
								repository,
								pipeline,
								requestId,
								...(confirm ? { confirm } : {}),
							},
							signal,
						),
				),
				capability(
					"env_provider_writes",
					"List provider write receipts",
					"List up to 50 recent provider write receipts for one provider or all providers, including intent digest, target, state and bounded result or error code.",
					z.strictObject({
						provider: providerName.optional(),
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async ({ provider }) => ({
						writes: providers.writes(provider),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_WRITES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_provider_job_logs",
					"Read provider job log",
					"Read at most 64 KiB of redacted, possibly truncated log output for one CI job.",
					z.strictObject({
						provider: providerName,
						repository: providerRepository,
						job: providerJobId,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: true },
					async ({ provider, repository, job }, { signal }) => ({
						provider,
						repository,
						job,
						...(await providers.jobLogs(provider, repository, job, signal)),
					}),
					{
						resourceUri: ENVIRONMENT_PROVIDER_JOB_LOGS_APP_URI,
						visibility: ["model", "app"],
					},
				),
			]
		: [];
	const kubernetes = deps.kubernetes;
	const k8sCluster = z
		.string()
		.regex(/^[a-z][a-z0-9-]{0,63}$/)
		.describe("Authorized Kubernetes cluster identifier from env_clusters.");
	const k8sNamespace = z
		.string()
		.regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/)
		.max(63)
		.describe("Explicit non-system Kubernetes namespace name.");
	const k8sResourceName = z
		.string()
		.regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/)
		.max(253);
	const kubernetesCapabilities: Capability[] = kubernetes
		? [
				capability(
					"env_clusters",
					"List Kubernetes clusters",
					"List Kubernetes clusters explicitly authorized for this client's repositories, with cluster ID, context and repository scope.",
					z.strictObject({}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async () => ({
						clusters: kubernetes.list(
							deps.repositories.filter(repositoryVisible),
						),
					}),
					{
						resourceUri: ENVIRONMENT_CLUSTERS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_cluster_resources",
					"Inspect Kubernetes namespace",
					"Read a bounded wide table of deployments, statefulsets, pods and services in one explicit non-system namespace of an authorized cluster.",
					z.strictObject({
						cluster: k8sCluster,
						namespace: k8sNamespace,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async ({ cluster, namespace }, { signal }) => ({
						...(await kubernetes.resources(
							deps.repositories,
							cluster,
							namespace,
							signal,
						)),
					}),
					{
						resourceUri: ENVIRONMENT_CLUSTER_RESOURCES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_cluster_namespaces",
					"List Kubernetes namespaces",
					"List at most 200 non-system namespace names in an authorized cluster.",
					z.strictObject({
						cluster: k8sCluster,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async ({ cluster }, { signal }) => ({
						...(await kubernetes.namespaces(
							deps.repositories,
							cluster,
							signal,
						)),
					}),
					{
						resourceUri: ENVIRONMENT_CLUSTER_NAMESPACES_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_cluster_events",
					"List Kubernetes namespace events",
					"Read at most 100 recent events in one explicit non-system namespace of an authorized cluster, sorted by last timestamp.",
					z.strictObject({
						cluster: k8sCluster,
						namespace: k8sNamespace,
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async ({ cluster, namespace }, { signal }) => ({
						...(await kubernetes.events(
							deps.repositories,
							cluster,
							namespace,
							signal,
						)),
					}),
					{
						resourceUri: ENVIRONMENT_CLUSTER_EVENTS_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_cluster_describe",
					"Describe Kubernetes resource",
					"Read a bounded kubectl describe for one named namespaced resource in an authorized cluster.",
					z.strictObject({
						cluster: k8sCluster,
						namespace: k8sNamespace,
						kind: z
							.enum([
								"deployment",
								"statefulset",
								"pod",
								"service",
								"daemonset",
								"replicaset",
								"job",
								"cronjob",
							])
							.describe("Kubernetes resource kind."),
						name: k8sResourceName.describe(
							"Resource name within the namespace.",
						),
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async ({ cluster, namespace, kind, name }, { signal }) => ({
						...(await kubernetes.describe(
							deps.repositories,
							cluster,
							namespace,
							kind,
							name,
							signal,
						)),
					}),
					{
						resourceUri: ENVIRONMENT_CLUSTER_DESCRIBE_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_pod_logs",
					"Read Kubernetes pod logs",
					"Read bounded tail logs for one pod in an explicit non-system namespace of an authorized cluster.",
					z.strictObject({
						cluster: k8sCluster,
						namespace: k8sNamespace,
						pod: k8sResourceName.describe("Pod name within the namespace."),
						container: z
							.string()
							.regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/)
							.max(63)
							.optional()
							.describe("Optional container name for multi-container pods."),
						tail: z
							.number()
							.int()
							.min(1)
							.max(1000)
							.default(200)
							.describe("Number of trailing log lines to return (1-1000)."),
						previous: z
							.boolean()
							.default(false)
							.describe(
								"Set true to read logs from the prior container instance.",
							),
					}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async (
						{ cluster, namespace, pod, container, tail, previous },
						{ signal },
					) => ({
						...(await kubernetes.podLogs(
							deps.repositories,
							cluster,
							namespace,
							pod,
							container,
							tail,
							previous,
							signal,
						)),
					}),
					{
						resourceUri: ENVIRONMENT_POD_LOGS_APP_URI,
						visibility: ["model", "app"],
					},
				),
			]
		: [];
	const config = deps.config;
	const configDigest = z.string().regex(/^[a-f0-9]{64}$/);
	const configExpectedDigest = configDigest
		.optional()
		.describe(
			"64-char hex environments.json digest from preview or env_config_revision; checked on apply, ignored on preview.",
		);
	const configConfirm = configDigest
		.optional()
		.describe(
			"64-char hex confirmation digest from preview; omit on the first call to preview.",
		);
	const configDefaults = z
		.strictObject({
			build: identifier.optional().describe("Default build target ID."),
			test: identifier.optional().describe("Default test target ID."),
			run: identifier.optional().describe("Default run target ID."),
		})
		.describe("Default target IDs per action.");
	const configProfile = z
		.string()
		.trim()
		.min(1)
		.max(64)
		.describe("Free-form target profile label.");
	const configText = z.string().min(1).max(65536);
	const configStrings = z.record(z.string(), z.string().max(16000));
	const guardConfigWrite = (mutation: ConfigurationMutation) => {
		const execution = deps.execution;
		if (!execution) return;
		const apps = configurationMutationApps(mutation);
		if (!apps.length) return;
		const blockers = configurationExecutionBlockers([
			["active-work", () => apps.some((app) => execution.isBusy({ app }))],
			[
				"owned-workloads",
				() =>
					execution
						.status()
						.owned.some((workload) => apps.includes(workload.app)),
			],
		]);
		if (blockers.length) throw new ConfigurationBusyRefusal(blockers);
	};
	const configMutation = async (
		mutation: ConfigurationMutation,
		expectedDigest: string | undefined,
		confirm: string | undefined,
		signal: AbortSignal,
	): Promise<Record<string, unknown>> => {
		signal.throwIfAborted();
		if (!config) throw new OperationRefusal("config-write-unavailable");
		try {
			const affected =
				"app" in mutation && typeof mutation.app === "string"
					? [
							mutation.app,
							...("sourceApp" in mutation && mutation.sourceApp
								? [mutation.sourceApp]
								: []),
						]
					: configurationMutationApps(mutation);
			const requested =
				mutation.operation === "app-create"
					? mutation.app.repository
					: mutation.operation === "app-update"
						? mutation.repository
						: undefined;
			const repositories = (deps.workspaceApps?.() ?? [])
				.filter((app) => affected.includes(app.id))
				.map((app) => app.repository);
			if (requested) repositories.push(requested);
			if (repositories.some((repository) => !repositoryVisible(repository)))
				throw new OperationRefusal("repository-unauthorized");
			if (!expectedDigest || !confirm) return config.preview(mutation);
			guardConfigWrite(mutation);
			const result: ConfigurationMutationResult = await config.apply(
				mutation,
				expectedDigest,
				confirm,
			);
			return result;
		} catch (error) {
			if (error instanceof AppRepositoryFamilyError)
				throw error.refusal(deps.repositories);
			throw error;
		}
	};
	const configCapabilities: Capability[] = config
		? [
				capability(
					"env_config_revision",
					"Show configuration revision",
					"Read the current environments.json digest and application/target counts. Configuration write previews return expectedDigest directly; apply checks expectedDigest against the current revision.",
					z.strictObject({}),
					{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
					async () => {
						const revision = config.revision();
						return {
							...revision,
							repositories: revision.repositories.filter(repositoryVisible),
							...(provisioning ? { provisioning: true } : {}),
						};
					},
					{
						resourceUri: ENVIRONMENT_CONFIG_REVISION_APP_URI,
						visibility: ["model", "app"],
					},
				),
				capability(
					"env_app_create",
					"Create application",
					"Preview or create an application in environments.json. The repository must already be authorized; profiles are target labels, not separate entities.",
					z.strictObject({
						id: identifier.describe("New application identifier."),
						kind: z
							.enum(["app", "library", "infrastructure"])
							.default("app")
							.describe("Application kind: app, library, or infrastructure."),
						repository: localRepository.describe(
							"Absolute local path to an already authorized repository.",
						),
						defaults: configDefaults.optional(),
						expectedDigest: configExpectedDigest,
						confirm: configConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: false,
					},
					async (
						{ id, kind, repository, defaults, expectedDigest, confirm },
						{ signal },
					) =>
						configMutation(
							{
								operation: "app-create",
								app: {
									id,
									kind,
									repository,
									...(defaults ? { defaults } : {}),
								},
							},
							expectedDigest,
							confirm,
							signal,
						),
				),
				capability(
					"env_app_update",
					"Update application",
					"Preview or update an application's kind, repository or defaults. Repository changes are refused while the application has targets.",
					z.strictObject({
						id: identifier.describe("Existing application identifier."),
						kind: z
							.enum(["app", "library", "infrastructure"])
							.optional()
							.describe("Updated application kind."),
						repository: localRepository.optional(),
						defaults: configDefaults.optional(),
						expectedDigest: configExpectedDigest,
						confirm: configConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: false,
					},
					async (
						{ id, kind, repository, defaults, expectedDigest, confirm },
						{ signal },
					) =>
						configMutation(
							{
								operation: "app-update",
								id,
								...(kind ? { kind } : {}),
								...(repository ? { repository } : {}),
								...(defaults ? { defaults } : {}),
							},
							expectedDigest,
							confirm,
							signal,
						),
				),
				capability(
					"env_app_delete",
					"Delete application",
					"Preview or delete an application. Refuses while targets exist unless deleteTargets is true; external prerequisite references are always refused.",
					z.strictObject({
						id: identifier.describe("Application identifier to delete."),
						deleteTargets: z
							.boolean()
							.default(false)
							.describe(
								"Set true to cascade-delete the application's targets.",
							),
						expectedDigest: configExpectedDigest,
						confirm: configConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: false,
					},
					async ({ id, deleteTargets, expectedDigest, confirm }, { signal }) =>
						configMutation(
							{ operation: "app-delete", id, deleteTargets },
							expectedDigest,
							confirm,
							signal,
						),
				),
				capability(
					"env_target_create",
					"Create target",
					"Preview or create a target. Duplicate mode clones an existing target with a new identity/profile (omitting operator-only launch reuse); shell mode creates a shell build/test/run target.",
					z.discriminatedUnion("mode", [
						z.strictObject({
							mode: z.literal("duplicate"),
							app: identifier.describe("Destination application identifier."),
							sourceApp: identifier.describe("Source application identifier."),
							sourceTarget: identifier.describe("Source target identifier."),
							id: identifier.describe("New target identifier."),
							profile: configProfile.optional(),
							expectedDigest: configExpectedDigest,
							confirm: configConfirm,
						}),
						z.strictObject({
							mode: z.literal("shell"),
							app: identifier.describe("Application identifier."),
							id: identifier.describe("New target identifier."),
							action: z
								.enum(["build", "test", "run"])
								.describe("Target action: build, test, or run."),
							profile: configProfile.optional(),
							command: configText.describe("Shell command string to execute."),
							timeoutSec: z
								.number()
								.int()
								.min(1)
								.max(7200)
								.optional()
								.describe("Timeout in seconds (1-7200)."),
							environment: configStrings
								.optional()
								.describe("Literal environment variable key/value map."),
							secretRefs: configStrings
								.optional()
								.describe("Map of target env var name to declared secret key."),
							readyText: z
								.string()
								.min(1)
								.max(4096)
								.optional()
								.describe("Stdout substring signaling run-target readiness."),
							expectedDigest: configExpectedDigest,
							confirm: configConfirm,
						}),
					]),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: false,
					},
					async (input, { signal }) => {
						const { expectedDigest, confirm, ...mutation } = input;
						return configMutation(
							{
								operation: "target-create",
								...mutation,
							} as ConfigurationMutation,
							expectedDigest,
							confirm,
							signal,
						);
					},
				),
				capability(
					"env_target_update",
					"Update target",
					"Preview or update target metadata (profile, action, shell command, timeout, environment/secretRefs, readyText, dependsOn, prerequisites, endpoints, endpointServices). Unsupported runtime-specific descriptor changes remain file/skill edits.",
					z.strictObject({
						app: identifier.describe("Application identifier."),
						id: identifier.describe("Target identifier to update."),
						profile: configProfile
							.nullable()
							.optional()
							.describe("Profile label, or null to clear."),
						action: z
							.enum(["build", "test", "run"])
							.optional()
							.describe("Target action: build, test, or run."),
						command: configText
							.optional()
							.describe("Updated shell command string."),
						timeoutSec: z
							.number()
							.int()
							.min(1)
							.max(7200)
							.optional()
							.describe("Timeout in seconds (1-7200)."),
						environment: configStrings
							.optional()
							.describe("Literal environment variable key/value map."),
						secretRefs: configStrings
							.optional()
							.describe("Map of target env var name to declared secret key."),
						readyText: z
							.string()
							.min(1)
							.max(4096)
							.nullable()
							.optional()
							.describe("Stdout readiness substring, or null to clear."),
						dependsOn: z
							.array(
								z.strictObject({
									service: identifier.describe(
										"Configured service identifier (e.g. 'postgres').",
									),
									lifecycle: z
										.enum(["shared", "external", "owned"])
										.optional()
										.describe(
											"Dependency lifecycle: shared (default), external, or owned.",
										),
								}),
							)
							.max(16)
							.optional()
							.describe(
								"Service dependencies, each with 'service' and optional 'lifecycle' ('shared', 'external', or 'owned').",
							),
						prerequisites: z
							.array(
								z.strictObject({
									app: identifier.describe("Prerequisite app identifier."),
									target: identifier.describe(
										"Prerequisite target identifier.",
									),
								}),
							)
							.max(16)
							.optional()
							.describe("Run prerequisites as { app, target } pairs."),
						endpoints: z
							.record(z.string(), z.string().max(4096))
							.optional()
							.describe("Loopback endpoint name -> URL map."),
						endpointServices: z
							.record(z.string(), identifier)
							.optional()
							.describe("Endpoint name -> Compose service selector map."),
						expectedDigest: configExpectedDigest,
						confirm: configConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: false,
						idempotentHint: true,
						openWorldHint: false,
					},
					async ({ expectedDigest, confirm, ...mutation }, { signal }) =>
						configMutation(
							{
								operation: "target-update",
								...mutation,
							} as ConfigurationMutation,
							expectedDigest,
							confirm,
							signal,
						),
				),
				capability(
					"env_target_delete",
					"Delete target",
					"Preview or delete a target. Refuses a default target or one referenced by another target's prerequisites.",
					z.strictObject({
						app: identifier.describe("Application identifier."),
						id: identifier.describe("Target identifier to delete."),
						expectedDigest: configExpectedDigest,
						confirm: configConfirm,
					}),
					{
						readOnlyHint: false,
						destructiveHint: true,
						idempotentHint: true,
						openWorldHint: false,
					},
					async ({ app, id, expectedDigest, confirm }, { signal }) =>
						configMutation(
							{ operation: "target-delete", app, id },
							expectedDigest,
							confirm,
							signal,
						),
				),
			]
		: [];
	const retirementPreflight = async (
		directory: string,
		signal: AbortSignal,
	) => {
		const uncertainty = new Set<string>();
		const requestedFamily = await deps.gitActions
			.family(directory, signal)
			.catch(() => {
				uncertainty.add("workspace-family-unavailable");
				return undefined;
			});
		const canonicalRoot =
			requestedFamily && !requestedFamily.note
				? path.resolve(requestedFamily.root)
				: path.resolve(directory);
		const workspaceApps =
			requestedFamily && !requestedFamily.note
				? (deps.workspaceApps?.() ?? [])
				: [];
		const [changes, branches, appFamilies] = await Promise.all([
			deps.git.changes(canonicalRoot, signal).catch(() => {
				uncertainty.add("changes-unavailable");
				return {
					repository: canonicalRoot,
					changes: [] as { path: string; staged: boolean; kind: string }[],
					note: "unavailable" as const,
				};
			}),
			deps.gitActions.branches(canonicalRoot, signal).catch(() => {
				uncertainty.add("branches-unavailable");
				return undefined;
			}),
			Promise.all(
				workspaceApps.map((app) =>
					deps.gitActions.family(app.repository, signal).catch(() => undefined),
				),
			),
		]);
		if ("note" in changes && changes.note)
			uncertainty.add("changes-unavailable");
		if (branches?.note) uncertainty.add("branches-unavailable");
		const instanceDirectories = new Set<string>([path.resolve(directory)]);
		if (requestedFamily && !requestedFamily.note) {
			instanceDirectories.add(path.resolve(requestedFamily.root));
			instanceDirectories.add(path.resolve(requestedFamily.directory));
			for (const appFamily of appFamilies) {
				if (!appFamily || appFamily.note) {
					uncertainty.add("workspace-app-unresolved");
					continue;
				}
				if (appFamily.commonDirectory !== requestedFamily.commonDirectory)
					continue;
				instanceDirectories.add(
					path.resolve(requestedFamily.root, appFamily.prefix),
				);
			}
		} else if (requestedFamily?.note) {
			uncertainty.add("workspace-family-unavailable");
		}
		const status = deps.execution
			? (() => {
					try {
						return deps.execution?.status();
					} catch {
						uncertainty.add("execution-status-unavailable");
						return undefined;
					}
				})()
			: undefined;
		const callerScopeIds = new Set<string>();
		if (status?.scope) callerScopeIds.add(status.scope.id);
		const statusScopes =
			(status as { scopes?: readonly { id?: string }[] } | undefined)?.scopes ??
			[];
		for (const scope of statusScopes)
			if (scope.id) callerScopeIds.add(scope.id);
		const owned = (status?.owned ?? []).filter(
			(item) => item.workspace && instanceDirectories.has(item.workspace),
		);
		let leases: {
			app: string;
			target: string;
			workspace?: string;
		}[] = [];
		let foreignLeases: typeof leases = [];
		if (deps.execution)
			try {
				const matching = (deps.execution.sharedServices?.() ?? [])
					.flatMap((service) => service.leases)
					.filter(
						(lease) =>
							lease.workspace !== undefined &&
							instanceDirectories.has(lease.workspace),
					)
					.map((lease) => ({ ...lease }));
				leases = matching
					.filter((lease) => callerScopeIds.has(lease.scope))
					.map((lease) => ({
						app: lease.app,
						target: lease.target,
						...(lease.workspace ? { workspace: lease.workspace } : {}),
					}));
				foreignLeases = matching
					.filter((lease) => !callerScopeIds.has(lease.scope))
					.map((lease) => ({
						app: lease.app,
						target: lease.target,
						...(lease.workspace ? { workspace: lease.workspace } : {}),
					}));
			} catch {
				uncertainty.add("execution-leases-unavailable");
			}
		const safetyOwned = (() => {
			if (!deps.execution) return [];
			if (!deps.safety) {
				uncertainty.add("foreign-safety-unavailable");
				return [];
			}
			try {
				return deps.safety
					.owned()
					.filter(
						(item) =>
							item.workspace !== undefined &&
							instanceDirectories.has(item.workspace),
					);
			} catch {
				uncertainty.add("foreign-safety-unavailable");
				return [];
			}
		})();
		const foreignOwned = safetyOwned.filter(
			(item) => !callerScopeIds.has(item.scope),
		);
		const pending = (() => {
			if (!deps.execution || !deps.safety) return [];
			try {
				const values = deps.safety.pending();
				if (values.some((value) => value.workspace === undefined))
					uncertainty.add("pending-instance-unidentified");
				return values.filter(
					(value) =>
						value.workspace !== undefined &&
						instanceDirectories.has(value.workspace),
				);
			} catch {
				uncertainty.add("foreign-safety-unavailable");
				return [];
			}
		})();
		let activeOperations = 0;
		let unresolvedOperations = 0;
		const operations = (() => {
			if (!deps.execution) return [];
			if (deps.safety)
				try {
					return deps.safety.operations();
				} catch {
					uncertainty.add("foreign-safety-unavailable");
				}
			let offset = 0;
			let nextOffset: number | null = 0;
			const collected: ReturnType<
				NonNullable<typeof deps.safety>["operations"]
			>[number][] = [];
			try {
				for (let page = 0; page < 512 && nextOffset !== null; page++) {
					const history = deps.execution.history(offset, 20);
					collected.push(...(history.operations as typeof collected));
					nextOffset = history.nextOffset;
					if (nextOffset === null) break;
					offset = nextOffset;
				}
				if (nextOffset !== null) uncertainty.add("execution-history-truncated");
			} catch {
				uncertainty.add("execution-history-unavailable");
			}
			return collected;
		})();
		for (const operation of operations) {
			const subject = operation.subject;
			const relevant =
				(subject?.worktree !== undefined &&
					instanceDirectories.has(subject.worktree)) ||
				(subject?.repository !== undefined &&
					instanceDirectories.has(subject.repository));
			if (!relevant) continue;
			if (operation.inspectionRequired) unresolvedOperations++;
			else if (operation.state === "approved" || operation.state === "issued")
				activeOperations++;
		}
		const current = branches?.branches.find((branch) => branch.current);
		const commitRetention = branches?.note
			? "unknown"
			: !current
				? "unknown"
				: current.upstream
					? current.ahead > 0
						? "unpushed"
						: "upstream-recorded"
					: "no-upstream";
		const blockers: string[] = [...uncertainty];
		const changed =
			"changes" in changes ? (changes.changes as readonly unknown[]).length : 0;
		if (changed > 0) blockers.push("dirty-or-untracked-files");
		if (owned.length > 0) blockers.push("owned-resources");
		if (foreignOwned.length > 0) blockers.push("foreign-owned-resources");
		if (pending.length > 0) blockers.push("pending-admission");
		if (leases.length > 0) blockers.push("shared-service-leases");
		if (foreignLeases.length > 0)
			blockers.push("foreign-shared-service-leases");
		if (activeOperations > 0) blockers.push("active-execution");
		if (unresolvedOperations > 0) blockers.push("unresolved-inspection");
		if (
			commitRetention === "unknown" ||
			commitRetention === "no-upstream" ||
			commitRetention === "unpushed"
		)
			blockers.push("commit-retention-uncertain");
		return {
			directory,
			dirtyFiles: changed,
			instanceDirectories: [...instanceDirectories],
			leases: leases.map((lease) => ({
				app: lease.app,
				target: lease.target,
				...(lease.workspace ? { workspace: lease.workspace } : {}),
			})),
			foreignLeases,
			pending: pending.map((item) => ({
				...(item.workspace ? { workspace: item.workspace } : {}),
				...(item.scope ? { scope: item.scope } : {}),
			})),
			foreignOwned: foreignOwned.map((item) => ({
				scope: item.scope,
				app: item.app,
				kind: item.kind,
				runtimeId: item.runtimeId,
				...(item.workspace ? { workspace: item.workspace } : {}),
			})),
			owned: owned.map((item) => ({
				app: item.app,
				kind: item.kind,
				runtimeId: item.runtimeId,
				...(item.workspace ? { workspace: item.workspace } : {}),
			})),
			activeOperations,
			unresolvedOperations,
			commitRetention,
			...(current ? { branch: current.name } : {}),
			uncertainty: [...uncertainty],
			blockers,
			removalAllowed: blockers.length === 0,
			removalAuthority: "host-native-worktree-remove",
			branchDeletion: "separate-explicit-action",
			sessionDeparture: "host-adapter-leave-workspace-before-native-removal",
			guidance:
				"Stop exact owned resources through env_stop with this worktree, then leave the workspace in the host and run native worktree removal. This capability never removes a worktree, deletes a branch, commits or pushes.",
		};
	};
	const gitActionBase = {
		repository: localRepository,
		session: sessionFlag,
	};
	const gitWriteBase = {
		repository: localRepository,
		session: sessionFlag,
		requestId: providerRequestId,
		confirm: providerConfirm,
	};
	const executionRequestId = z
		.string()
		.trim()
		.min(1)
		.max(256)
		.describe(
			"Caller-chosen idempotency key (1-256 non-empty characters); replaying the same requestId and intent returns the same operation.",
		);
	const capabilities: Capability[] = [
		...providerCapabilities,
		...kubernetesCapabilities,
		...configCapabilities,
		...(provisioning
			? [
					capability(
						"env_app_provision",
						"Create application from a provider repository",
						"Preview or confirm app or library creation from a configured provider checkout. Use env_provider_repos to discover names, and env_provider_checkout_source for branch options. Confirmation may clone and grants only this client the exact checkout; it does not run repository code.",
						z.strictObject({
							id: identifier,
							kind: z.enum(["app", "library"]).default("app"),
							provider: providerName,
							repository: z.string().trim().min(1).max(4096),
							branch: z.string().min(1).max(256).optional(),
							expectedDigest: configDigest.optional(),
							confirm: configDigest.optional(),
						}),
						{
							readOnlyHint: false,
							destructiveHint: false,
							idempotentHint: false,
							openWorldHint: true,
						},
						async (input, { signal }) => provisioning(input, signal),
					),
				]
			: []),
		capability(
			"env_workspaces",
			"Browse repository workspaces",
			"Resolve a directory to its canonical Git repository family and list the primary checkout plus linked/unregistered worktrees. Creates no workspace record, never moves a session and grants no execution authority.",
			z.strictObject({
				directory: z
					.string()
					.min(1)
					.max(4096)
					.optional()
					.describe(
						"Absolute path inside a Git repository; omit to use the host-supplied directory or process cwd.",
					),
				repository: localRepository
					.optional()
					.describe(
						"Optional authorized local repository path to scope workspace association.",
					),
				browsed: z
					.string()
					.min(1)
					.max(4096)
					.optional()
					.describe(
						"Optional absolute path of the currently browsed worktree to highlight.",
					),
				change: z
					.string()
					.min(1)
					.max(256)
					.optional()
					.describe("Optional active change or branch label for UI context."),
				session: z
					.string()
					.min(1)
					.max(256)
					.optional()
					.describe("Optional host session identifier for UI context."),
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async (input, { signal }) => {
				const directory = authorizedWorkspaceDirectory(input);
				const boundRepository =
					input.directory &&
					input.repository &&
					deps.repositories.includes(input.repository)
						? input.repository
						: undefined;
				const family = await deps.gitActions.family(directory, signal);
				const apps = await Promise.all(
					(deps.workspaceApps?.() ?? [])
						.filter(
							(app) =>
								deps.repositories.includes(app.repository) &&
								repositoryVisible(app.repository),
						)
						.map(async (app) => {
							const appFamily = await deps.gitActions
								.family(app.repository, signal)
								.catch(() => undefined);
							const containsApp = (root: string) =>
								app.repository === root ||
								app.repository.startsWith(`${root}${path.sep}`);
							if (
								!boundRepository &&
								(!appFamily || appFamily.note) &&
								!family.note &&
								(containsApp(family.root) ||
									family.worktrees.some(
										(row) => row.main && containsApp(row.path),
									))
							)
								throw new OperationRefusal("operation-unavailable");
							return {
								...app,
								unresolved: !appFamily || !!appFamily.note,
								...(appFamily && !appFamily.note
									? {
											commonDirectory: appFamily.commonDirectory,
											primarySource: appFamily.primarySource,
										}
									: {}),
							};
						}),
				);
				const browsedFamily =
					input.browsed &&
					apps.some(
						(app) =>
							(!boundRepository || app.repository === boundRepository) &&
							app.commonDirectory === family.commonDirectory,
					)
						? await deps.gitActions.family(
								authorizeWorkspacePath(path.resolve(input.browsed)),
								signal,
							)
						: undefined;
				if (browsedFamily?.note)
					throw new OperationRefusal("operation-unavailable");
				const snapshot = buildWorkspaceSnapshot({
					family,
					apps,
					browsedFamily,
					...(input.browsed ? { browsed: input.browsed } : {}),
					...(input.change ? { change: input.change } : {}),
					...(input.session ? { session: input.session } : {}),
				});
				// A separate Git directory need not share a path prefix with its
				// primary source. An unresolved authorized app is not proof of absence.
				const unresolved =
					apps.some(
						(app) =>
							app.unresolved &&
							(!boundRepository || app.repository === boundRepository),
					) &&
					(boundRepository ||
						!snapshot.workspaces.some((row) => row.authorized));
				return (unresolved
					? { ...snapshot, note: "unavailable" }
					: snapshot) as unknown as Record<string, unknown>;
			},
			{
				resourceUri: ENVIRONMENT_WORKSPACES_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_workspace_retirement",
			"Preflight workspace retirement",
			"Read dirty/untracked files, active operations, exact owned resources and commit-retention uncertainty for one workspace. Never removes a worktree, deletes a branch, commits, pushes or stops resources; the host adapter owns session departure and native removal.",
			z.strictObject({
				directory: z
					.string()
					.min(1)
					.max(4096)
					.optional()
					.describe(
						"Absolute path inside the target worktree; defaults to host/process cwd.",
					),
				repository: localRepository.optional(),
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async (input, { signal }) =>
				retirementPreflight(authorizedWorkspaceDirectory(input), signal),
			{
				resourceUri: ENVIRONMENT_WORKSPACE_RETIREMENT_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_workspace_retire",
			"Release workspace-owned resources",
			"Release exact resources and shared-service leases owned by one execution workspace instance, then report whether host-native worktree removal is safe. Never removes the worktree, deletes a branch, commits, pushes or stops borrowed/external resources. Failed cleanup remains a blocker.",
			z.strictObject({
				directory: z
					.string()
					.min(1)
					.max(4096)
					.optional()
					.describe(
						"Absolute path inside the target worktree; defaults to host/process cwd.",
					),
				repository: localRepository.optional(),
			}),
			{
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: false,
				openWorldHint: true,
			},
			async (input, { signal }) => {
				const directory = authorizedWorkspaceDirectory(input);
				const before = await retirementPreflight(directory, signal);
				const stopped: unknown[] = [];
				let cleanupError: string | undefined;
				if (deps.execution) {
					if (before.uncertainty.includes("execution-status-unavailable"))
						cleanupError = "execution-status-unavailable";
					const targets = new Map<
						string,
						{ app: string; workspace?: string }
					>();
					for (const item of before.owned)
						if (item.workspace)
							targets.set(`${item.app}\0${item.workspace}`, {
								app: item.app,
								workspace: item.workspace,
							});
					for (const lease of before.leases)
						if (lease.workspace)
							targets.set(`${lease.app}\0${lease.workspace}`, {
								app: lease.app,
								workspace: lease.workspace,
							});
					const repository =
						deps.repositories.length === 1 ? deps.repositories[0] : undefined;
					for (const target of targets.values())
						try {
							stopped.push(
								await deps.execution.stop(
									target.app,
									signal,
									repository,
									target.workspace,
								),
							);
						} catch {
							cleanupError = "cleanup-failed";
						}
				}
				const after = await retirementPreflight(directory, signal);
				return {
					cleanup: {
						stopped,
						...(cleanupError ? { error: cleanupError } : {}),
					},
					before,
					after,
				};
			},
		),
		capability(
			"env_list",
			"List environments",
			"Inspect configured applications, targets and dependency declarations (metadata only). Follow nextOffset for all applications.",
			z.strictObject({
				repository: localRepository
					.optional()
					.describe("Optional local repository path to filter applications."),
				offset: z
					.number()
					.int()
					.min(0)
					.max(64)
					.default(0)
					.describe("Pagination offset (0-64)."),
				limit: z
					.number()
					.int()
					.min(1)
					.max(10)
					.default(10)
					.describe("Maximum applications per page (1-10)."),
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async (input) => ({
				...deps.catalog.list(input, repositoryVisible),
				executionAvailable: Boolean(deps.execution),
			}),
			{
				resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_changes",
			"List repository changes",
			"List bounded changed paths with staged/worktree status and added/deleted line counts for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.git.changes(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_CHANGES_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_diff",
			"Read repository diff",
			"Read one bounded unified diff for a path reported by env_git_changes. Untracked regular files are diffed against /dev/null; binaries and symlinks are refused.",
			z.strictObject({
				repository: localRepository,
				path: z
					.string()
					.min(1)
					.max(4096)
					.describe("Repository-relative file path from env_git_changes."),
				side: z
					.enum(["all", "staged", "worktree"])
					.default("all")
					.describe(
						"Diff scope: all (HEAD vs working tree), staged (HEAD vs index), or worktree (index vs working tree).",
					),
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, path, side, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.git.diff(repository, path, signal, side);
			},
			{
				resourceUri: ENVIRONMENT_GIT_DIFF_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git",
			"Read repository git status",
			"Read bounded branch, dirty-file, ahead/behind and detached-HEAD status for authorized local repositories.",
			z.strictObject({
				repositories: z
					.array(localRepository)
					.min(1)
					.max(64)
					.optional()
					.describe(
						"Optional subset of authorized local repository paths; omit for all.",
					),
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repositories }, { signal }) => {
				const requested = repositories
					? [...new Set(repositories)]
					: [...deps.repositories];
				if (
					requested.some(
						(repository) =>
							!deps.repositories.includes(repository) ||
							!repositoryVisible(repository),
					)
				)
					throw new OperationRefusal("repository-unauthorized");
				return {
					repositories: await deps.git.status(requested, signal),
				};
			},
			{
				resourceUri: ENVIRONMENT_GIT_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_branches",
			"List repository branches",
			"List bounded local branches (current marker, upstream, ahead/behind) and remote-tracking branches for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.branches(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_BRANCHES_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_worktrees",
			"List repository worktrees",
			"List bounded linked worktrees with branch, HEAD and main/current/locked/prunable state, latest commit time and merged-into-primary state for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.worktrees(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_WORKTREES_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_remotes",
			"List repository remotes",
			"List bounded configured remotes with sanitized fetch/push URLs for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.remotes(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_REMOTES_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_log",
			"List repository commits",
			"List at most 50 commits from the current HEAD history with SHA, subject, author, date and ref names for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.log(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_LOG_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_reflog",
			"List repository reflog",
			"List at most 50 current-HEAD reflog entries with selector, SHA, subject, author and date for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.reflog(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_REFLOG_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_commit",
			"Read repository commit",
			"Read one commit by full SHA or stash ref (stash@{N}) with metadata, parents, up to 200 changed-file stats and a bounded 48 KiB unified diff.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
				sha: z
					.string()
					.regex(/^([a-f0-9]{40,64}|stash@\{\d{1,3}\})$/)
					.describe(
						"Full 40- or 64-char hex commit SHA, or stash ref such as stash@{0}.",
					),
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session, sha }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.commit(repository, sha, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_COMMIT_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_operation",
			"Read in-progress git operation",
			"Read any in-progress cherry-pick, rebase or merge for one local repository: operation, branch, remaining commits, unmerged paths, status and bounded conflict diff.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return (await deps.gitActions.operation(repository, signal)) ?? {};
			},
			{
				resourceUri: ENVIRONMENT_GIT_OPERATION_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_cherry_plan",
			"Plan a cherry-pick",
			"Read current and source branch logs plus patch-equivalent presence and merge-commit markers for cherry-pick planning.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
				source: z
					.string()
					.min(1)
					.max(255)
					.describe(
						"Source branch name to inspect for cherry-pickable commits.",
					),
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session, source }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.cherryPlan(repository, source, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_CHERRY_PLAN_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_tags",
			"List repository tags",
			"List at most 200 tags with name, object SHA, annotated state, date and subject for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.tags(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_TAGS_APP_URI,
				visibility: ["model", "app"],
			},
		),
		capability(
			"env_git_stashes",
			"List repository stashes",
			"List at most 100 stashes with index, ref, branch, message and date for one local repository.",
			z.strictObject({
				repository: localRepository,
				session: sessionFlag,
			}),
			{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
			async ({ repository, session }, { signal }) => {
				if (!session && !deps.repositories.includes(repository))
					throw new OperationRefusal("repository-unauthorized");
				return deps.gitActions.stashes(repository, signal);
			},
			{
				resourceUri: ENVIRONMENT_GIT_STASHES_APP_URI,
				visibility: ["model", "app"],
			},
		),
	];
	if (deps.execution)
		capabilities.push(
			capability(
				"env_git_action",
				"Run repository git action",
				"Run one direct bounded git action: fetch, fast-forward-only pull, checkout, checkout-remote, safe branch-delete, worktree-add/remove, remote-add/remove, stage/unstage, cherry-pick, or conflict-abort. Mutating actions refuse a dirty worktree, the current worktree, branches in use, existing paths and paths inside the repository.",
				z.discriminatedUnion("action", [
					z.strictObject({
						...gitActionBase,
						action: z.literal("fetch"),
						passphrase: gitPassphrase.optional(),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("pull"),
						passphrase: gitPassphrase.optional(),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("checkout"),
						branch: z.string().min(1).max(255).describe("Local branch name."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("checkout-remote"),
						branch: z
							.string()
							.min(1)
							.max(512)
							.describe("Remote-tracking branch (e.g. 'origin/feature')."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("branch-delete"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Merged local branch to delete."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("remote-add"),
						name: z.string().min(1).max(255).describe("New remote name."),
						url: z.string().min(1).max(4096).describe("Remote fetch/push URL."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("remote-remove"),
						name: z
							.string()
							.min(1)
							.max(255)
							.describe("Existing remote name to remove."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("stage"),
						path: z
							.string()
							.min(1)
							.max(4096)
							.describe("Repository-relative path to stage."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("unstage"),
						path: z
							.string()
							.min(1)
							.max(4096)
							.describe("Repository-relative path to unstage."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("stage-all"),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("unstage-all"),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("worktree-add"),
						path: z
							.string()
							.min(1)
							.max(4096)
							.describe("Absolute destination path outside the repository."),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Branch name to check out or create."),
						create: z
							.boolean()
							.default(false)
							.describe("Set true to create a new branch at the worktree."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("worktree-remove"),
						path: z
							.string()
							.min(1)
							.max(4096)
							.describe("Absolute path of the linked worktree to remove."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("cherry-pick"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Source branch owning the selected commits."),
						commits: z
							.array(z.string().regex(/^[a-f0-9]{40,64}$/))
							.min(1)
							.max(50)
							.describe("Full commit SHAs to cherry-pick (non-merge commits)."),
					}),
					z.strictObject({
						...gitActionBase,
						action: z.literal("conflict-abort"),
					}),
				]),
				{
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: false,
					openWorldHint: true,
				},
				async (input, { signal }) => {
					if (!input.session && !deps.repositories.includes(input.repository))
						throw new OperationRefusal("repository-unauthorized");
					if (
						input.action !== "fetch" &&
						deps.execution?.isBusy({ repository: input.repository })
					)
						return {
							repository: input.repository,
							action: input.action,
							status: "refused",
							output: "",
							truncated: false,
							reason: "operation-in-progress",
						};
					const { repository, session: _session, ...request } = input;
					return deps.gitActions.run(repository, request, signal);
				},
			),
			capability(
				"env_git_write",
				"Run guarded git write",
				"Preview and confirm one guarded Git write: push, force-push with lease, branch-create/rename, tag/tag-delete/push-tag, remote-set-url, commit/commit-all/commit-paths/commit-amend/commit-amend-paths, stash/stash-pop/apply/drop, merge, rebase, or rebase-abort. Force push requires an upstream and local tracking ref; merge/rebase require a clean worktree. Replayed confirmations are cached per process.",
				z.discriminatedUnion("action", [
					z.strictObject({
						...gitWriteBase,
						action: z.literal("push"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Local branch to push."),
						remote: z.string().min(1).max(255).describe("Target remote name."),
						setUpstream: z
							.boolean()
							.default(false)
							.describe("Set upstream tracking ref (-u)."),
						passphrase: gitPassphrase.optional(),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("push-force"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Local branch to force-push with lease."),
						remote: z.string().min(1).max(255).describe("Target remote name."),
						passphrase: gitPassphrase.optional(),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("branch-create"),
						name: z.string().min(1).max(255).describe("New branch name."),
						from: z
							.string()
							.regex(/^[a-f0-9]{40,64}$/)
							.optional()
							.describe("Optional start commit SHA."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("push-tag"),
						name: z.string().min(1).max(255).describe("Tag name to push."),
						remote: z.string().min(1).max(255).describe("Target remote name."),
						passphrase: gitPassphrase.optional(),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("tag"),
						name: z.string().min(1).max(255).describe("New tag name."),
						message: z
							.string()
							.trim()
							.max(5000)
							.optional()
							.describe("Optional annotation message (creates annotated tag)."),
						from: z
							.string()
							.regex(/^[a-f0-9]{40,64}$/)
							.optional()
							.describe("Optional target commit SHA."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("tag-delete"),
						name: z.string().min(1).max(255).describe("Local tag to delete."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("stash-pop"),
						index: z
							.number()
							.int()
							.min(0)
							.max(999)
							.describe("Zero-based stash index."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("stash-apply"),
						index: z
							.number()
							.int()
							.min(0)
							.max(999)
							.describe("Zero-based stash index."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("stash-drop"),
						index: z
							.number()
							.int()
							.min(0)
							.max(999)
							.describe("Zero-based stash index."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("branch-rename"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Existing local branch name."),
						name: z.string().min(1).max(255).describe("New branch name."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("remote-set-url"),
						name: z.string().min(1).max(255).describe("Existing remote name."),
						url: z.string().min(1).max(4096).describe("New remote URL."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("commit"),
						message: z
							.string()
							.trim()
							.min(1)
							.max(5000)
							.describe("Commit message."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("commit-all"),
						message: z
							.string()
							.trim()
							.min(1)
							.max(5000)
							.describe("Commit message."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("commit-paths"),
						paths: z
							.array(z.string().min(1).max(4096))
							.min(1)
							.max(256)
							.describe("Repository-relative paths to commit."),
						message: z
							.string()
							.trim()
							.min(1)
							.max(5000)
							.describe("Commit message."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("commit-amend"),
						message: z
							.string()
							.trim()
							.min(1)
							.max(5000)
							.describe("Amended commit message."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("commit-amend-paths"),
						paths: z
							.array(z.string().min(1).max(4096))
							.min(1)
							.max(256)
							.describe("Repository-relative paths to include in the amend."),
						message: z
							.string()
							.trim()
							.min(1)
							.max(5000)
							.describe("Amended commit message."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("stash"),
						message: z
							.string()
							.trim()
							.max(500)
							.optional()
							.describe("Optional stash message."),
						paths: z
							.array(z.string().min(1).max(4096))
							.min(1)
							.max(256)
							.optional()
							.describe(
								"Optional repository-relative paths to stash instead of the full working tree.",
							),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("discard-paths"),
						paths: z
							.array(z.string().min(1).max(4096))
							.min(1)
							.max(256)
							.describe(
								"Repository-relative paths whose uncommitted changes will be permanently discarded.",
							),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("merge"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Branch name to merge into HEAD."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("rebase"),
						branch: z
							.string()
							.min(1)
							.max(255)
							.describe("Upstream branch to rebase HEAD onto."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("rebase-abort"),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("reword"),
						message: z
							.string()
							.trim()
							.min(1)
							.max(5000)
							.describe("New commit message for HEAD."),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("rebase-interactive"),
						onto: z
							.union([
								z.literal("--root"),
								z.string().regex(/^[a-f0-9]{40,64}$/),
							])
							.describe("Exclusive base commit SHA or --root."),
						entries: z
							.array(
								z.strictObject({
									action: z.enum(["pick", "reword", "squash", "fixup", "drop"]),
									sha: z.string().regex(/^[a-f0-9]{40,64}$/),
									message: z.string().trim().max(5000).optional(),
								}),
							)
							.min(1)
							.max(50)
							.describe(
								"Ordered interactive rebase todo entries (oldest to newest).",
							),
					}),
					z.strictObject({
						...gitWriteBase,
						action: z.literal("revert"),
						sha: z
							.string()
							.regex(/^[a-f0-9]{40,64}$/)
							.describe("Commit SHA to revert."),
					}),
				]),
				{
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: false,
					openWorldHint: true,
				},
				async (input, { signal }) => {
					if (!input.session && !deps.repositories.includes(input.repository))
						throw new OperationRefusal("repository-unauthorized");
					if (deps.execution?.isBusy({ repository: input.repository }))
						throw new OperationRefusal("operation-in-progress");
					const {
						repository,
						session: _session,
						requestId,
						confirm,
						...request
					} = input;
					return deps.gitActions.write(
						repository,
						request,
						requestId,
						confirm,
						signal,
					);
				},
			),
		);
	const refresh = deps.refresh;
	if (refresh)
		capabilities.push(
			capability(
				"env_refresh",
				"Refresh configuration",
				"Reload validated environment definitions for future execution without restarting the server. Refuses while any client has in-flight work or open operations. Repository authorization, client credentials and secret values are not reloaded; changing them requires a restart.",
				z.strictObject({}),
				{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
				async () => refresh(),
			),
		);
	const history = deps.execution?.history;
	if (history) {
		capabilities.push(
			capability(
				"env_history",
				"Operation history",
				"List recent durable receipt summaries owned by this scope. Use env_operation for one full receipt.",
				z.strictObject({
					offset: z
						.number()
						.int()
						.min(0)
						.max(128)
						.default(0)
						.describe("Pagination offset (0-128)."),
					limit: z
						.number()
						.int()
						.min(1)
						.max(20)
						.default(20)
						.describe("Maximum receipts per page (1-20)."),
					repository: localRepository
						.optional()
						.describe("Optional local repository path to filter receipts."),
				}),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async ({ offset, limit, repository }) =>
					history(offset, limit, repository),
				{
					resourceUri: ENVIRONMENT_HISTORY_APP_URI,
					visibility: ["model", "app"],
				},
			),
		);
	}
	const sharedSession = deps.execution;
	const notifications = deps.notifications;
	if (notifications) {
		const workspace = z
			.string()
			.min(1)
			.max(4096)
			.describe("Absolute path to an authorized canonical Git worktree.");
		capabilities.push(
			capability(
				"env_notifications",
				"Workspace notifications",
				"Read retained Environment errors for an authorized canonical worktree. Foreign-scope notices are read-only.",
				z.strictObject({ workspace }),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async (input) => notifications.list(input.workspace),
				{
					resourceUri: ENVIRONMENT_NOTIFICATIONS_APP_URI,
					visibility: ["model", "app"],
				},
			),
			capability(
				"env_acknowledge_notification",
				"Acknowledge workspace notification",
				"Dismiss one retained error as its original authenticated client in the exact authorized worktree and repository.",
				z.strictObject({
					workspace,
					id: z
						.string()
						.regex(/^[0-9a-f]{64}$/)
						.describe("64-char hex notification ID from env_notifications."),
				}),
				{ readOnlyHint: false, destructiveHint: false, openWorldHint: false },
				async (input) => notifications.acknowledge(input.workspace, input.id),
			),
		);
	}
	if (sharedSession) {
		capabilities.push(
			capability(
				"env_services",
				"Shared services",
				"Inspect configured service bindings, their optional start app/target and controller-wide start/lease state. Start through env_execute on the declared target; borrowed services never grant cleanup authority.",
				z.strictObject({}),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async () => {
					const listed = deps.catalog.list({ offset: 0, limit: 1 });
					return {
						services: listed.services.map((service) => ({
							...service,
							shared: sharedSession.sharedService(service.id) ?? null,
						})),
					};
				},
				{
					resourceUri: ENVIRONMENT_SERVICES_APP_URI,
					visibility: ["model", "app"],
				},
			),
		);
	}
	if (deps.execution) {
		const execution = deps.execution;
		capabilities.push(
			capability(
				"env_operation",
				"Read operation receipt",
				"Read one durable receipt owned by this scope, or live output of an issued operation. Pass progressOffset to receive only output written after that offset.",
				z.strictObject({
					operationId: z
						.uuid()
						.describe("Operation UUID from env_execute or env_launch."),
					progressOffset: z
						.number()
						.int()
						.min(0)
						.max(2147483647)
						.optional()
						.describe("Byte offset for incremental live output streaming."),
				}),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async ({ operationId, progressOffset }) =>
					execution.read(operationId, progressOffset),
				{
					resourceUri: ENVIRONMENT_OPERATION_APP_URI,
					visibility: ["model", "app"],
				},
			),
			capability(
				"env_inspection_resolve",
				"Resolve inspection hold",
				"Preview or resolve one interrupted operation's inspection hold. Clears inspection only when no owned resource and no unreleased shared service remains; preserves history without restoring execution authority.",
				z.strictObject({
					operationId: z
						.uuid()
						.describe("UUID of the inspection-required operation."),
					confirm: providerConfirm,
				}),
				{
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
				async ({ operationId, confirm }) =>
					confirm
						? execution.resolveInspection(operationId, confirm)
						: execution.inspectInspection(operationId),
			),
			capability(
				"env_execute",
				"Execute target",
				"Execute one configured build, test or run target asynchronously. Admission and dispatch are one step; missing declared secret references refuse before dispatch, and nonzero exits fail. Borrowed dependencies are revalidated and never enter cleanup. Targets with declared image/service bindings require env_launch instead.",
				executionIntentSchema.extend({
					requestId: executionRequestId,
				}),
				{
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: true,
				},
				async ({ requestId, ...intent }, { signal }) =>
					execution.executeIntent(requestId, intent, signal),
			),
			capability(
				"env_launch",
				"Launch configured environment",
				"Run one configured prepare/build/run launch relationship asynchronously. Only recorded build image IDs feed declared Compose services or container-run images; a failed or unverifiable build prevents the run.",
				launchIntentSchema.extend({
					requestId: executionRequestId,
				}),
				{
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: true,
				},
				async ({ requestId, ...intent }, { signal }) =>
					execution.launch(requestId, intent, signal),
				{
					resourceUri: ENVIRONMENT_LAUNCH_APP_URI,
					visibility: ["model", "app"],
				},
			),
			capability(
				"env_status",
				"Show scope status",
				"Read client scope state, owned resource identities and current revision. Select either repository (for one authorized scope) or workspace (to observe bounded owned workloads in a Git worktree; set appFamily to include all worktrees in that Git family). Running is not application health.",
				z
					.strictObject({
						repository: localRepository
							.optional()
							.describe(
								"Authorized local repository path; mutually exclusive with workspace.",
							),
						workspace: z
							.string()
							.min(1)
							.max(4096)
							.optional()
							.describe(
								"Absolute directory inside a Git worktree; mutually exclusive with repository.",
							),
						appFamily: z
							.boolean()
							.optional()
							.describe(
								"Requires workspace; include all recorded launch worktrees in that Git family.",
							),
					})
					.refine(
						(value) => !value.appFamily || value.workspace,
						"appFamily requires workspace",
					)
					.refine(
						(value) => !(value.repository && value.workspace),
						"Select repository or workspace, not both",
					),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async ({ repository, workspace, appFamily }, { signal }) => {
					if (!workspace) return execution.status(repository);
					const family = await deps.gitActions.family(workspace, signal);
					if (family.note)
						return {
							workloads: [],
							truncated: false,
							note: "workspace-not-managed",
						};
					try {
						return await execution.workloads(family.root, signal, appFamily);
					} catch (error) {
						if (
							error instanceof OperationRefusal &&
							(error.code === "repository-unauthorized" ||
								error.code === "worktree-unsupported")
						)
							return {
								workloads: [],
								truncated: false,
								note: "workspace-not-managed",
							};
						throw error;
					}
				},
				{
					resourceUri: ENVIRONMENT_STATUS_APP_URI,
					visibility: ["model", "app"],
				},
			),
			capability(
				"env_container_stats",
				"Show container stats",
				"Read bounded CPU, memory, network and PID stats for containers owned by this scope or registered shared services. Other host containers are never enumerated.",
				z.strictObject({}),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async (_input, { signal }) => execution.containerStats(signal),
				{
					resourceUri: ENVIRONMENT_CONTAINER_STATS_APP_URI,
					visibility: ["model", "app"],
				},
			),
			capability(
				"env_stop",
				"Stop owned resources",
				"Stop only containers, shell processes or Helm releases this scope created for one app instance. Omit worktree only when a single instance exists; borrowed services and volumes are never stopped.",
				z.strictObject({
					app: identifier.describe("Configured application identifier."),
					repository: localRepository
						.optional()
						.describe(
							"Absolute local repository path when app ID is ambiguous across repositories.",
						),
					worktree: z
						.string()
						.min(1)
						.max(4096)
						.optional()
						.describe(
							"Absolute worktree path when multiple instances of the app exist.",
						),
				}),
				{
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: false,
					openWorldHint: true,
				},
				async ({ app, repository, worktree }, { signal }) =>
					execution.stop(app, signal, repository, worktree),
			),
			capability(
				"env_telemetry",
				"Run telemetry",
				"Read bounded in-memory OTLP/HTTP JSON logs and trace summaries captured for one owned shell, Compose collector or container run. Pass traceId for its spans and parent/child tree.",
				z.strictObject({
					app: identifier.describe("Configured application identifier."),
					traceId: z
						.string()
						.regex(/^[a-f0-9]{32}$/)
						.optional()
						.describe("Optional 32-char hex trace ID to inspect spans."),
					repository: localRepository.optional(),
					worktree: z
						.string()
						.min(1)
						.max(4096)
						.optional()
						.describe("Optional worktree path for the app instance."),
				}),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async ({ app, traceId, repository, worktree }) =>
					execution.telemetry(app, traceId, repository, worktree),
				{
					resourceUri: ENVIRONMENT_TELEMETRY_APP_URI,
					visibility: ["model", "app"],
				},
			),
			capability(
				"env_logs",
				"Show owned logs",
				"Read bounded recent logs from containers or shell processes this scope created for one app. Native Helm logs are unavailable; after a clean stop, returns the last retained window with historical=true.",
				z.strictObject({
					app: identifier.describe("Configured application identifier."),
					tail: z
						.number()
						.int()
						.min(1)
						.max(1000)
						.default(200)
						.describe("Number of trailing log lines to return (1-1000)."),
					grep: z
						.string()
						.min(1)
						.max(256)
						.optional()
						.describe("Optional literal substring filter applied after tail."),
					repository: localRepository.optional(),
					worktree: z
						.string()
						.min(1)
						.max(4096)
						.optional()
						.describe("Optional worktree path for the app instance."),
				}),
				{ readOnlyHint: true, idempotentHint: true, openWorldHint: false },
				async ({ app, tail, grep, repository, worktree }, { signal }) =>
					execution.logs(app, tail, signal, grep, repository, worktree),
				{
					resourceUri: ENVIRONMENT_LOGS_APP_URI,
					visibility: ["model", "app"],
				},
			),
		);
	}
	return {
		list: () => capabilities,
		invoke(name, input, context) {
			const action = capabilities.find((candidate) => candidate.name === name);
			if (!action) throw new Error("unknown-capability");
			const raw = (input ?? {}) as Record<string, unknown>;
			for (const directory of [
				raw.repository,
				raw.directory,
				raw.worktree,
				raw.workspace,
			]) {
				if (
					typeof directory === "string" &&
					path.isAbsolute(directory) &&
					!repositoryVisible(directory)
				)
					throw new OperationRefusal("repository-unauthorized");
			}
			return action.invoke(raw, context);
		},
	};
}
