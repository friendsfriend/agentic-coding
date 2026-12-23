import { basename, dirname, join } from "node:path";
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { type EnvironmentStreamEvent, errorMessage } from "../client.ts";
import type { EnvironmentMcpClient } from "./client.ts";
import {
	buildCommitTree,
	buildGitTree,
	commitFilePatch,
	filterCommitFiles,
	filterGitChanges,
	filterGitCommits,
	pathsForGitRow,
} from "./git-tree.ts";
import {
	appsForTab,
	type ConfigurationMutationResult,
	type ConfigurationPreview,
	type ContainerStatsResult,
	defaultTarget,
	type EnvironmentApp,
	type EnvironmentService,
	type EnvironmentStatus,
	type EnvironmentTab,
	type EnvironmentTarget,
	type EnvironmentView,
	type ExecutionReceipt,
	filterApps,
	filterBranches,
	type GitActionOutcome,
	type GitActionRequest,
	type GitBranches,
	type GitChange,
	type GitChanges,
	type GitCherryPlan,
	type GitCommitDetail,
	type GitDiff,
	type GitDiffSide,
	type GitLog,
	type GitOperationState,
	type GitReflog,
	type GitRemote,
	type GitRemotes,
	type GitStashes,
	type GitStatus,
	type GitTags,
	type GitWorktrees,
	type GitWriteOutcome,
	type GitWriteRequest,
	gitWriteNeedsConfirmation,
	type KubernetesClusterInfo,
	type KubernetesDescribe,
	type KubernetesEvents,
	type KubernetesNamespaces,
	type KubernetesPodLogs,
	type KubernetesResource,
	type KubernetesResources,
	type LogsSnapshot,
	nextGitTab,
	type OperationDetail,
	type OperationSubject,
	type OperationSummary,
	type OwnedResource,
	ownedFor,
	type ProviderChange,
	type ProviderChangeDetail,
	type ProviderDiscussion,
	type ProviderFile,
	type ProviderFiles,
	type ProviderIssue,
	type ProviderIssueDetail,
	type ProviderJob,
	type ProviderJobLogs,
	type ProviderPipeline,
	type ProviderRepository,
	type ProviderRepositoryMatch,
	type ProviderSummary,
	type ProviderVersion,
	type ProviderWriteAction,
	type ProviderWriteReceipt,
	scopeLabel,
	shortId,
	statsFor,
	TAB_ORDER,
	type TelemetrySnapshot,
	type TelemetryTrace,
	tabCounts,
	targetsFor,
	type Workspace,
	type WorkspaceSnapshot,
	workspaceInstanceDirectory,
	workspaceSelection,
} from "./model.ts";
import { emitPushCompleted } from "./push-events.ts";
import { clearGitHandoffs, gitHandoff } from "./session.ts";
import {
	appendContainerSample,
	type ContainerSample,
	sampleContainer,
} from "./stats.ts";

export function createEnvironmentStore(client: EnvironmentMcpClient) {
	const [apps, setApps] = createSignal<readonly EnvironmentApp[]>([]);
	const [services, setServices] = createSignal<readonly EnvironmentService[]>(
		[],
	);
	const [repositories, setRepositories] = createSignal<readonly string[]>([]);
	const [status, setStatus] = createSignal<EnvironmentStatus>({});
	const [git, setGit] = createSignal<ReadonlyMap<string, GitStatus>>(new Map());
	const [branches, setBranches] = createSignal<GitBranches>();
	const [branchTab, setBranchTabValue] = createSignal<
		"local" | "remote" | "tags"
	>("local");
	const [branchIndex, setBranchIndex] = createSignal(0);
	const [remoteBranchIndex, setRemoteBranchIndex] = createSignal(0);
	const [branchQuery, setBranchQueryValue] = createSignal("");
	const [fileQuery, setFileQueryValue] = createSignal("");
	const [gitFilterFocused, setGitFilterFocused] = createSignal(false);
	const [worktrees, setWorktrees] = createSignal<GitWorktrees>();
	const [worktreeIndex, setWorktreeIndex] = createSignal(0);
	const [workspaces, setWorkspaces] = createSignal<WorkspaceSnapshot>();
	const [workspaceIndex, setWorkspaceIndex] = createSignal(0);
	const [workspaceHighlight, setWorkspaceHighlight] = createSignal(0);
	const [browsedWorkspace, setBrowsedWorkspace] = createSignal<string>();
	const [workspaceFamilyRoot, setWorkspaceFamilyRoot] = createSignal<string>();
	const [gitTab, setGitTabValue] = createSignal<"changes" | "workspaces">(
		"changes",
	);
	const [worktreePath, setWorktreePath] = createSignal("");
	const [worktreeBranch, setWorktreeBranch] = createSignal("");
	const [worktreeField, setWorktreeField] = createSignal(0);
	const [remotes, setRemotes] = createSignal<GitRemotes>();
	const [remoteIndex, setRemoteIndex] = createSignal(0);
	const [remoteName, setRemoteName] = createSignal("");
	const [remoteUrl, setRemoteUrl] = createSignal("");
	const [remoteField, setRemoteField] = createSignal(0);
	const [gitOutcome, setGitOutcome] = createSignal<GitActionOutcome>();
	const [gitFocus, setGitFocus] = createSignal<"files" | "branches" | "log">(
		"files",
	);
	const [gitFileIndex, setGitFileIndex] = createSignal(0);
	const [logQuery, setLogQueryValue] = createSignal("");
	const [gitCollapsed, setGitCollapsed] = createSignal<ReadonlySet<string>>(
		new Set(),
	);
	const [gitMarked, setGitMarked] = createSignal<ReadonlySet<string>>(
		new Set(),
	);
	const [diffOrigin, setDiffOrigin] = createSignal<"changes" | "git">(
		"changes",
	);
	const [gitWriteRequest, setGitWriteRequest] = createSignal<GitWriteRequest>();
	const [gitWriteBody, setGitWriteBody] = createSignal("");
	const [gitWriteRequestId, setGitWriteRequestId] = createSignal("");
	const [gitWriteDigest, setGitWriteDigest] = createSignal<string>();
	const [gitWriteTarget, setGitWriteTarget] = createSignal<string>();
	const [gitWriteStage, setGitWriteStage] = createSignal<
		"edit" | "confirm" | "completed"
	>("confirm");
	const [gitWriteOutcome, setGitWriteOutcome] = createSignal<GitWriteOutcome>();
	const [gitPassphraseRequired, setGitPassphraseRequired] = createSignal(false);
	const [gitForcePushOffer, setGitForcePushOffer] = createSignal(false);
	let pushStartedAt = 0;
	const [gitWriteOrigin, setGitWriteOrigin] =
		createSignal<EnvironmentView>("git");
	const [gitLog, setGitLog] = createSignal<GitLog>();
	const [gitReflog, setGitReflog] = createSignal<GitReflog>();
	const [gitPushKind, setGitPushKind] = createSignal<"branch" | "tag">(
		"branch",
	);
	const [gitPushName, setGitPushName] = createSignal("");
	const [gitPushRemotes, setGitPushRemotes] = createSignal<
		readonly GitRemote[]
	>([]);
	const [gitPushIndex, setGitPushIndex] = createSignal(0);
	const [gitPushOrigin, setGitPushOrigin] =
		createSignal<EnvironmentView>("git");
	const [gitCommitDetail, setGitCommitDetail] = createSignal<GitCommitDetail>();
	const [gitLogIndex, setGitLogIndex] = createSignal(0);
	const [reflogIndex, setReflogIndex] = createSignal(0);
	const [logTab, setLogTabValue] = createSignal<"log" | "reflog">("log");
	const [commitOrigin, setCommitOrigin] = createSignal<"git" | "log">("log");
	const [commitFileIndex, setCommitFileIndex] = createSignal(0);
	const [commitQuery, setCommitQueryValue] = createSignal("");
	const [commitFilterFocused, setCommitFilterFocused] = createSignal(false);
	const [commitCollapsed, setCommitCollapsed] = createSignal<
		ReadonlySet<string>
	>(new Set());
	const [commitFile, setCommitFile] = createSignal<{
		path: string;
		patch: string;
	}>();
	const [cherryPlan, setCherryPlan] = createSignal<GitCherryPlan>();
	const [cherryMarked, setCherryMarked] = createSignal<ReadonlySet<string>>(
		new Set(),
	);
	const [cherryFocus, setCherryFocus] = createSignal<"target" | "source">(
		"source",
	);
	const [cherryTargetIndex, setCherryTargetIndex] = createSignal(0);
	const [cherrySourceIndex, setCherrySourceIndex] = createSignal(0);
	const [cherryDetailPane, setCherryDetailPane] = createSignal<
		"target" | "source"
	>();
	const [cherryDetail, setCherryDetail] = createSignal<GitCommitDetail>();
	const [cherryTreeIndex, setCherryTreeIndex] = createSignal(0);
	const [cherryCollapsed, setCherryCollapsed] = createSignal<
		ReadonlySet<string>
	>(new Set());
	const [cherryFile, setCherryFile] = createSignal<{
		path: string;
		patch: string;
	}>();
	const [gitOperation, setGitOperation] = createSignal<GitOperationState>();
	const [conflictHandoff, setConflictHandoff] = createSignal<string>();
	const [tags, setTags] = createSignal<GitTags>();
	const [tagIndex, setTagIndex] = createSignal(0);
	const [stashes, setStashes] = createSignal<GitStashes>();
	const [stashIndex, setStashIndex] = createSignal(0);
	const [tagName, setTagName] = createSignal("");
	const [tagMessage, setTagMessage] = createSignal("");
	const [tagField, setTagField] = createSignal(0);
	const [tagOrigin, setTagOrigin] = createSignal<EnvironmentView>("git");
	const [containerStats, setContainerStats] =
		createSignal<ContainerStatsResult>();
	const [containerHistory, setContainerHistory] = createSignal<
		ReadonlyMap<string, readonly ContainerSample[]>
	>(new Map());
	const [clusters, setClusters] = createSignal<
		readonly KubernetesClusterInfo[]
	>([]);
	const [clusterIndex, setClusterIndex] = createSignal(0);
	const [clusterNamespace, setClusterNamespaceValue] = createSignal("default");
	const [clusterNamespaceFocused, setClusterNamespaceFocused] =
		createSignal(false);
	const [clusterResources, setClusterResources] =
		createSignal<KubernetesResources>();
	const [clusterResourceIndex, setClusterResourceIndex] = createSignal(0);
	const [clusterResourceQuery, setClusterResourceQueryValue] = createSignal("");
	const [clusterResourceFilterFocused, setClusterResourceFilterFocused] =
		createSignal(false);
	const [clusterNamespaces, setClusterNamespaces] =
		createSignal<KubernetesNamespaces>();
	const [clusterNamespaceIndex, setClusterNamespaceIndex] = createSignal(0);
	const [clusterEvents, setClusterEvents] = createSignal<KubernetesEvents>();
	const [clusterDescribe, setClusterDescribe] =
		createSignal<KubernetesDescribe>();
	const [clusterPodLogs, setClusterPodLogs] = createSignal<KubernetesPodLogs>();
	const [clusterContainerIndex, setClusterContainerIndex] = createSignal(0);
	const [podLogPrevious, setPodLogPrevious] = createSignal(false);
	const [clusterLogOrigin, setClusterLogOrigin] = createSignal<
		"resources" | "containers"
	>("resources");
	const [clusterEventQuery, setClusterEventQueryValue] = createSignal("");
	const [clusterEventFilterFocused, setClusterEventFilterFocused] =
		createSignal(false);
	const [configAction, setConfigAction] = createSignal<
		| "app-create"
		| "app-edit"
		| "app-delete"
		| "target-duplicate"
		| "target-shell"
		| "target-edit"
		| "target-delete"
	>();
	const [configStage, setConfigStage] = createSignal<
		"edit" | "confirm" | "completed"
	>("edit");
	const [configOrigin, setConfigOrigin] =
		createSignal<EnvironmentView>("table");
	const [configField, setConfigField] = createSignal(0);
	const [configId, setConfigId] = createSignal("");
	const [configKind, setConfigKind] = createSignal("app");
	const [configRepository, setConfigRepository] = createSignal("");
	const [configCanProvision, setConfigCanProvision] = createSignal(false);
	const [configProviderMode, setConfigProviderMode] = createSignal(false);
	const [configProvider, setConfigProvider] = createSignal("");
	const [configProviderOptions, setConfigProviderOptions] = createSignal<
		readonly string[]
	>([]);
	const [configRemote, setConfigRemote] = createSignal("");
	const [configBranch, setConfigBranch] = createSignal("");
	const [configMatches, setConfigMatches] = createSignal<readonly string[]>([]);
	const [configBranches, setConfigBranches] = createSignal<readonly string[]>(
		[],
	);
	const [configSelection, setConfigSelection] = createSignal(0);
	let configDiscovery = 0;
	const [configProfile, setConfigProfile] = createSignal("");
	const [configTargetAction, setConfigTargetAction] = createSignal("build");
	const [configCommand, setConfigCommand] = createSignal("");
	const [configTimeout, setConfigTimeout] = createSignal("");
	const [configDefaultsBuild, setConfigDefaultsBuild] = createSignal("");
	const [configDefaultsTest, setConfigDefaultsTest] = createSignal("");
	const [configDefaultsRun, setConfigDefaultsRun] = createSignal("");
	const [configEnvironment, setConfigEnvironment] = createSignal("");
	const [configSecretRefs, setConfigSecretRefs] = createSignal("");
	const [configReadyText, setConfigReadyText] = createSignal("");
	const [configEndpoints, setConfigEndpoints] = createSignal("");
	const [configEndpointServices, setConfigEndpointServices] = createSignal("");
	const [configPrerequisites, setConfigPrerequisites] = createSignal("");
	const [configEndpointsExposed, setConfigEndpointsExposed] =
		createSignal(false);
	const [configEndpointServicesExposed, setConfigEndpointServicesExposed] =
		createSignal(false);
	const [configDeleteTargets, setConfigDeleteTargets] = createSignal(false);
	const [configSource, setConfigSource] = createSignal<{
		app: string;
		target: string;
		runtime: string;
	}>();
	const [configPreview, setConfigPreview] =
		createSignal<ConfigurationPreview>();
	const [configResult, setConfigResult] =
		createSignal<ConfigurationMutationResult>();
	const [providers, setProviders] = createSignal<readonly ProviderSummary[]>(
		[],
	);
	const [providerIndex, setProviderIndex] = createSignal(0);
	const [providerFilter, setProviderFilterValue] = createSignal("");
	const [providerFilterFocused, setProviderFilterFocused] = createSignal(false);
	const [providerRepos, setProviderRepos] = createSignal<
		readonly ProviderRepository[]
	>([]);
	const [providerRepoIndex, setProviderRepoIndex] = createSignal(0);
	const [providerRepoQuery, setProviderRepoQueryValue] = createSignal("");
	const [providerRepoSearchFocused, setProviderRepoSearchFocused] =
		createSignal(false);
	const [providerRepo, setProviderRepo] = createSignal<ProviderRepository>();
	const [providerDirect, setProviderDirect] = createSignal(false);
	const [providerState, setProviderState] = createSignal<
		"open" | "closed" | "all"
	>("open");
	const [providerChanges, setProviderChanges] = createSignal<
		readonly ProviderChange[]
	>([]);
	const [providerIssues, setProviderIssues] = createSignal<
		readonly ProviderIssue[]
	>([]);
	const [providerPipelines, setProviderPipelines] = createSignal<
		readonly ProviderPipeline[]
	>([]);
	const [providerJobs, setProviderJobs] = createSignal<readonly ProviderJob[]>(
		[],
	);
	const [providerPipeline, setProviderPipeline] =
		createSignal<ProviderPipeline>();
	const [providerChangeDetail, setProviderChangeDetail] =
		createSignal<ProviderChangeDetail>();
	const [providerFiles, setProviderFiles] = createSignal<ProviderFiles>();
	const [providerDiscussions, setProviderDiscussions] = createSignal<
		readonly ProviderDiscussion[]
	>([]);
	const [providerIssueDetail, setProviderIssueDetail] =
		createSignal<ProviderIssueDetail>();
	const [providerJobLogs, setProviderJobLogs] = createSignal<ProviderJobLogs>();
	const [providerIssueComments, setProviderIssueComments] = createSignal<
		readonly ProviderDiscussion[]
	>([]);
	const [providerVersions, setProviderVersions] = createSignal<
		readonly ProviderVersion[]
	>([]);
	const [providerFile, setProviderFile] = createSignal<ProviderFile>();
	const [providerLogJob, setProviderLogJob] = createSignal<number>();
	const [providerWrites, setProviderWrites] = createSignal<
		readonly ProviderWriteReceipt[]
	>([]);
	const [providerWriteAction, setProviderWriteAction] =
		createSignal<ProviderWriteAction>();
	const [providerWriteBody, setProviderWriteBody] = createSignal("");
	const [providerWriteRequestId, setProviderWriteRequestId] = createSignal("");
	const [providerWriteDigest, setProviderWriteDigest] = createSignal<string>();
	const [providerWriteTarget, setProviderWriteTarget] = createSignal<string>();
	const [providerMergeMethod, setProviderMergeMethod] = createSignal<
		"merge" | "squash" | "rebase"
	>("merge");
	const [providerMergeIndex, setProviderMergeIndex] = createSignal(0);
	const [providerWriteStage, setProviderWriteStage] = createSignal<
		"edit" | "confirm" | "completed"
	>("edit");
	const [providerWriteReceipt, setProviderWriteReceipt] =
		createSignal<ProviderWriteReceipt>();
	const [providerWriteOrigin, setProviderWriteOrigin] =
		createSignal<EnvironmentView>("provider-change");
	const [providerItemIndex, setProviderItemIndex] = createSignal(0);
	const [sessionApp, setSessionApp] = createSignal<EnvironmentApp>();
	const [sessionMode, setSessionMode] = createSignal(false);
	const [sessionBindingAppId, setSessionBindingAppId] = createSignal<string>();
	const [sessionBindingRepository, setSessionBindingRepository] =
		createSignal<string>();
	const [sessionBindingFresh, setSessionBindingFresh] = createSignal(false);
	const [executionWorktree, setExecutionWorktree] = createSignal<{
		appId: string;
		path: string;
	}>();
	let inferredExecutionWorktree: ReturnType<typeof executionWorktree>;
	let inferredExecutionRepository: string | undefined;
	const [executionInstance, setExecutionInstance] = createSignal<{
		appId: string;
		directory: string;
	}>();
	const [changes, setChanges] = createSignal<GitChanges>();
	const [changeIndex, setChangeIndex] = createSignal(0);
	const [diff, setDiff] = createSignal<GitDiff>();
	const [diffSide, setDiffSide] = createSignal<GitDiffSide>("all");
	const [operations, setOperations] = createSignal<readonly OperationSummary[]>(
		[],
	);
	const [operationTotal, setOperationTotal] = createSignal(0);
	const [operation, setOperation] = createSignal<OperationDetail>();
	const [progress, setProgress] = createSignal("");
	const [receipt, setReceipt] = createSignal<ExecutionReceipt | null>(null);
	const [logs, setLogs] = createSignal<LogsSnapshot>();
	const [telemetry, setTelemetry] = createSignal<TelemetrySnapshot>();
	const [traceId, setTraceId] = createSignal<string>();
	const [tab, setTab] = createSignal<EnvironmentTab>("applications");
	const [view, setView] = createSignal<EnvironmentView>("table");
	const [selectedIndex, setSelectedIndex] = createSignal(0);
	const [selectedAppId, setSelectedAppId] = createSignal<string>();
	const [targetAction, setTargetAction] = createSignal("run");
	const [targetIndex, setTargetIndex] = createSignal(0);
	const [historyIndex, setHistoryIndex] = createSignal(0);
	const [traceIndex, setTraceIndex] = createSignal(0);
	const [query, setQuery] = createSignal("");
	const [searchFocused, setSearchFocused] = createSignal(false);
	const [message, setMessage] = createSignal<string>();
	const [error, setError] = createSignal<string>();
	const [stale, setStale] = createSignal(false);
	const [busy, setBusy] = createSignal(false);
	const [operationOrigin, setOperationOrigin] = createSignal<
		"detail" | "history"
	>("detail");
	const subjects = new Map<string, OperationSubject>();

	const providerErrors: Record<string, string> = {
		"provider-not-configured": "Provider is not configured.",
		"provider-token-unavailable": "Provider token reference is unavailable.",
		"provider-unauthorized": "Provider rejected the credential.",
		"provider-forbidden": "Provider denied access.",
		"provider-not-found": "Provider resource was not found.",
		"provider-rate-limited": "Provider rate limit was reached.",
		"provider-unavailable": "Provider is unavailable.",
		"provider-invalid": "Provider request or response was invalid.",
		"provider-response-too-large": "Provider response exceeded the size limit.",
		"provider-write-unavailable": "Provider writes are unavailable.",
		"provider-write-in-progress": "This provider write is already in progress.",
		"provider-head-changed":
			"The provider head changed; re-read before approving.",
		"request-conflict":
			"This request ID was already used for a different action.",
		"operation-in-progress": "An operation is in progress.",
		"git-write-in-progress": "This git write is already in progress.",
		"repository-unauthorized": "Repository is not authorized.",
		"invalid-response": "The service returned an invalid response.",
	};
	const fail = (reason: unknown) => {
		const raw = errorMessage(reason);
		const text =
			raw === "worktree-unsupported"
				? "This target cannot run from a worktree; Compose files and Helm charts must be repository-local and network-only targets refuse."
				: (providerErrors[raw] ?? raw);
		setError(text);
		setMessage(text);
	};
	const clearMessage = () => {
		setError(undefined);
		setMessage(undefined);
	};

	const counts = createMemo(() => tabCounts(apps()));
	const tabApps = () => appsForTab(apps(), tab());
	const filteredApps = () => filterApps(tabApps(), query());
	const boundSessionApp = () =>
		apps().find(
			(app) =>
				app.id === sessionBindingAppId() &&
				app.repository === sessionBindingRepository(),
		);
	const selectedApp = () => {
		const session = sessionApp();
		if (session) {
			const configured =
				session.kind === "session" ? undefined : boundSessionApp();
			return configured
				? { ...configured, repository: session.repository }
				: session;
		}
		const id = view() === "table" ? undefined : selectedAppId();
		return (
			(id ? filteredApps().find((app) => app.id === id) : undefined) ??
			filteredApps()[selectedIndex()] ??
			tabApps()[0]
		);
	};
	const executionRepository = (app: EnvironmentApp) =>
		app.kind === "session"
			? undefined
			: sessionMode()
				? boundSessionApp()?.repository
				: (apps().find((candidate) => candidate.id === app.id)?.repository ??
					app.repository);
	const configuredSelection = () => {
		if (sessionMode() && !sessionBindingFresh()) return undefined;
		const selected = selectedApp();
		return selected?.kind === "session"
			? undefined
			: sessionMode()
				? boundSessionApp()
				: apps().find((app) => app.id === selected?.id);
	};
	const targetList = createMemo(() =>
		targetsFor(selectedApp(), targetAction()),
	);
	const selectedTarget = createMemo(
		() => targetList()[targetIndex()] ?? targetList()[0],
	);
	const owned = createMemo(() => status().owned ?? []);
	const selectedOperation = createMemo(
		() => operations()[historyIndex()] ?? operations()[0],
	);
	const selectedChange = createMemo(
		() => changes()?.changes[changeIndex()] ?? changes()?.changes[0],
	);
	const filteredChanges = createMemo(() =>
		filterGitChanges(changes()?.changes ?? [], fileQuery()),
	);
	const gitTreeRows = createMemo(() =>
		buildGitTree(filteredChanges(), gitCollapsed()),
	);
	const selectedGitRow = createMemo(
		() => gitTreeRows()[gitFileIndex()] ?? gitTreeRows()[0],
	);
	const gitMarkedPaths = createMemo(() => {
		const changed = new Set(
			(changes()?.changes ?? []).map((change) => change.path),
		);
		return [...gitMarked()].filter((path) => changed.has(path)).sort();
	});
	const filteredBranches = createMemo(() =>
		filterBranches(branches()?.branches ?? [], branchQuery()),
	);
	const selectedBranch = createMemo(
		() => filteredBranches()[branchIndex()] ?? filteredBranches()[0],
	);
	const filteredRemoteBranches = createMemo(() => {
		const needle = branchQuery().trim().toLowerCase();
		const list = branches()?.remoteBranches ?? [];
		if (!needle) return list;
		return list.filter(
			(branch) =>
				branch.name.toLowerCase().includes(needle) ||
				branch.remote.toLowerCase().includes(needle) ||
				branch.branch.toLowerCase().includes(needle),
		);
	});
	const selectedRemoteBranch = createMemo(
		() =>
			filteredRemoteBranches()[remoteBranchIndex()] ??
			filteredRemoteBranches()[0],
	);
	const filteredCommits = createMemo(() =>
		filterGitCommits(gitLog()?.commits ?? [], logQuery()),
	);
	const selectedLogCommit = createMemo(
		() => filteredCommits()[gitLogIndex()] ?? filteredCommits()[0],
	);
	const filteredReflog = createMemo(() => {
		const needle = logQuery().trim().toLowerCase();
		const list = gitReflog()?.entries ?? [];
		if (!needle) return list;
		return list.filter(
			(entry) =>
				entry.selector.toLowerCase().includes(needle) ||
				entry.shortSha.toLowerCase().includes(needle) ||
				entry.sha.toLowerCase().includes(needle) ||
				entry.subject.toLowerCase().includes(needle) ||
				entry.author.toLowerCase().includes(needle),
		);
	});
	const selectedReflog = createMemo(
		() => filteredReflog()[reflogIndex()] ?? filteredReflog()[0],
	);
	const filteredCommitFiles = createMemo(() =>
		filterCommitFiles(gitCommitDetail()?.files ?? [], commitQuery()),
	);
	const commitTreeRows = createMemo(() =>
		buildCommitTree(filteredCommitFiles(), commitCollapsed()),
	);
	const selectedCommitRow = createMemo(
		() => commitTreeRows()[commitFileIndex()] ?? commitTreeRows()[0],
	);
	const cherryTargetCommits = createMemo(
		() => cherryPlan()?.targetCommits ?? [],
	);
	const cherrySourceCommits = createMemo(
		() => cherryPlan()?.sourceCommits ?? [],
	);
	const cherryMissing = createMemo(() => new Set(cherryPlan()?.missing ?? []));
	const cherryMerges = createMemo(() => new Set(cherryPlan()?.merges ?? []));
	const cherryTargetSelected = createMemo(
		() =>
			cherryTargetCommits()[cherryTargetIndex()] ?? cherryTargetCommits()[0],
	);
	const cherrySourceSelected = createMemo(
		() =>
			cherrySourceCommits()[cherrySourceIndex()] ?? cherrySourceCommits()[0],
	);
	const cherrySelectedCommit = createMemo(() =>
		cherryFocus() === "source"
			? cherrySourceSelected()
			: cherryTargetSelected(),
	);
	const cherryTreeRows = createMemo(() =>
		buildCommitTree(cherryDetail()?.files ?? [], cherryCollapsed()),
	);
	const selectedCherryRow = createMemo(
		() => cherryTreeRows()[cherryTreeIndex()] ?? cherryTreeRows()[0],
	);
	const markedCherryCommits = createMemo(() => {
		const marked = cherryMarked();
		return [...cherrySourceCommits()]
			.reverse()
			.filter((commit) => marked.has(commit.sha));
	});
	const canMarkCherry = (commit: { sha: string }) =>
		cherryMissing().has(commit.sha) && !cherryMerges().has(commit.sha);
	const selectedWorktree = () =>
		worktrees()?.worktrees[worktreeIndex()] ?? worktrees()?.worktrees[0];
	const inWorktree = createMemo(() => {
		const current = worktrees()?.worktrees.find((entry) => entry.current);
		return Boolean(current && !current.main);
	});
	const selectedWorkspace = (): Workspace | undefined =>
		workspaces()?.workspaces[workspaceIndex()] ?? workspaces()?.workspaces[0];
	const currentWorkspace = createMemo(() =>
		workspaces()?.workspaces.find((workspace) => workspace.current),
	);
	const selectedInstanceDirectory = () => {
		const app = selectedApp();
		const committed = executionInstance();
		return app && committed?.appId === app.id ? committed.directory : undefined;
	};
	const selectedOwned = () => {
		const app = selectedApp();
		return app
			? ownedFor(status(), app.id, selectedInstanceDirectory())
			: ([] as readonly OwnedResource[]);
	};
	const selectedContainerStats = () =>
		statsFor(containerStats(), selectedApp()?.id, selectedInstanceDirectory());
	const selectedRemote = createMemo(
		() => remotes()?.remotes[remoteIndex()] ?? remotes()?.remotes[0],
	);
	const matches = (query: string, values: readonly string[]) => {
		const needle = query.trim().toLowerCase();
		return (
			!needle || values.some((value) => value.toLowerCase().includes(needle))
		);
	};
	const visibleProviders = createMemo(() =>
		providers().filter((provider) =>
			matches(providerFilter(), [
				provider.name,
				provider.type,
				provider.baseUrl,
				provider.username,
			]),
		),
	);
	const selectedCluster = createMemo(
		() => clusters()[clusterIndex()] ?? clusters()[0],
	);
	const visibleClusterResources = createMemo(() =>
		(clusterResources()?.items ?? []).filter((resource) =>
			matches(clusterResourceQuery(), [
				resource.kind,
				resource.name,
				resource.status,
				resource.ready ?? "",
				resource.age ?? "",
			]),
		),
	);
	const setClusterResourceQuery = (value: string) => {
		setClusterResourceQueryValue(value);
		setClusterResourceIndex(0);
	};
	const selectedClusterResource = createMemo(() => {
		const items = visibleClusterResources();
		return items[clusterResourceIndex()] ?? items[0];
	});
	const selectedProvider = createMemo(
		() =>
			visibleProviders()[providerIndex()] ?? visibleProviders()[0] ?? undefined,
	);
	const selectedProviderRepository = createMemo(
		() => providerRepos()[providerRepoIndex()] ?? providerRepos()[0],
	);
	const visibleProviderChanges = createMemo(() =>
		providerChanges().filter((change) =>
			matches(providerFilter(), [
				String(change.number),
				change.title,
				change.author,
				change.sourceBranch,
				change.targetBranch,
				change.state,
			]),
		),
	);
	const visibleProviderIssues = createMemo(() =>
		providerIssues().filter((issue) =>
			matches(providerFilter(), [
				String(issue.number),
				issue.title,
				issue.author,
				issue.state,
				...issue.labels,
			]),
		),
	);
	const visibleProviderPipelines = createMemo(() =>
		providerPipelines().filter((pipeline) =>
			matches(providerFilter(), [
				String(pipeline.id),
				pipeline.name,
				pipeline.status,
				pipeline.conclusion ?? "",
				pipeline.ref ?? "",
			]),
		),
	);
	const visibleProviderJobs = createMemo(() =>
		providerJobs().filter((job) =>
			matches(providerFilter(), [
				String(job.id),
				job.name,
				job.status,
				job.conclusion ?? "",
				job.stage ?? "",
			]),
		),
	);
	const selectedProviderChange = createMemo(
		() =>
			visibleProviderChanges()[providerItemIndex()] ??
			visibleProviderChanges()[0],
	);
	const selectedProviderIssue = createMemo(
		() =>
			visibleProviderIssues()[providerItemIndex()] ??
			visibleProviderIssues()[0],
	);
	const selectedProviderPipeline = createMemo(
		() =>
			visibleProviderPipelines()[providerItemIndex()] ??
			visibleProviderPipelines()[0],
	);
	const selectedProviderJob = createMemo(
		() =>
			visibleProviderJobs()[providerItemIndex()] ?? visibleProviderJobs()[0],
	);
	const selectedProviderFile = createMemo(
		() =>
			providerFiles()?.files[providerItemIndex()] ?? providerFiles()?.files[0],
	);
	const filteredTags = createMemo(() => {
		const needle = branchQuery().trim().toLowerCase();
		const list = tags()?.tags ?? [];
		if (!needle) return list;
		return list.filter(
			(tag) =>
				tag.name.toLowerCase().includes(needle) ||
				(tag.subject ?? "").toLowerCase().includes(needle),
		);
	});
	const selectedTag = createMemo(
		() => filteredTags()[tagIndex()] ?? filteredTags()[0],
	);
	const selectedStash = createMemo(
		() => stashes()?.stashes[stashIndex()] ?? stashes()?.stashes[0],
	);
	const selectedPodContainer = createMemo(() => {
		const containers = selectedClusterResource()?.containers ?? [];
		return containers[clusterContainerIndex()] ?? containers[0];
	});
	const visibleClusterEvents = createMemo(() =>
		(clusterEvents()?.events ?? []).filter((event) =>
			matches(clusterEventQuery(), [
				event.type,
				event.reason,
				event.object,
				event.message,
			]),
		),
	);
	const setClusterEventQuery = (value: string) => {
		setClusterEventQueryValue(value);
	};
	const selectedProviderDiscussion = createMemo(() => {
		const issueComments =
			view() === "provider-issue-comments" ||
			providerWriteOrigin() === "provider-issue-comments";
		const list = issueComments
			? providerIssueComments()
			: providerDiscussions();
		return list[providerItemIndex()] ?? list[0];
	});
	createEffect(() => {
		const count = filteredBranches().length;
		setBranchIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	createEffect(() => {
		const count = filteredRemoteBranches().length;
		setRemoteBranchIndex((current) =>
			Math.min(current, Math.max(0, count - 1)),
		);
	});
	createEffect(() => {
		const count = filteredTags().length;
		setTagIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	createEffect(() => {
		const count = gitTreeRows().length;
		setGitFileIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	createEffect(() => {
		const changed = new Set(
			(changes()?.changes ?? []).map((change) => change.path),
		);
		setGitMarked((current) => {
			const next = new Set([...current].filter((path) => changed.has(path)));
			return next.size === current.size ? current : next;
		});
	});
	createEffect(() => {
		const count = filteredCommits().length;
		setGitLogIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	createEffect(() => {
		const count = filteredReflog().length;
		setReflogIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	createEffect(() => {
		const count = commitTreeRows().length;
		setCommitFileIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	createEffect(() => {
		const count = cherryTargetCommits().length;
		setCherryTargetIndex((current) =>
			Math.min(current, Math.max(0, count - 1)),
		);
	});
	createEffect(() => {
		const count = cherrySourceCommits().length;
		setCherrySourceIndex((current) =>
			Math.min(current, Math.max(0, count - 1)),
		);
	});
	createEffect(() => {
		const count = cherryTreeRows().length;
		setCherryTreeIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});
	const activeApps = createMemo(() => {
		const map = new Map<string, { action?: string }>();
		const current = operation();
		const candidates = current ? [current, ...operations()] : operations();
		for (const candidate of candidates) {
			const app = candidate.subject?.app;
			if (!app || candidate.state !== "issued" || map.has(app)) continue;
			map.set(app, { action: candidate.subject?.action });
		}
		return map;
	});
	const selectedTrace = createMemo<TelemetryTrace | undefined>(
		() => telemetry()?.traces[traceIndex()] ?? telemetry()?.traces[0],
	);
	const scope = createMemo(() => scopeLabel(status()));
	const appTotal = createMemo(() => apps().length);

	createEffect(() => {
		const count = filteredApps().length;
		setSelectedIndex((current) => Math.min(current, Math.max(0, count - 1)));
	});

	const loadStatus = async () => {
		setStatus(await client.status());
	};
	const loadGit = async (repositories?: readonly string[]) => {
		try {
			const statuses = await client.git(repositories);
			if (repositories?.length) {
				const next = new Map(git());
				for (const entry of statuses) next.set(entry.repository, entry);
				setGit(next);
			} else {
				setGit(new Map(statuses.map((entry) => [entry.repository, entry])));
			}
			setStale(false);
		} catch {
			// Keep the last observation; the explicit refresh reports errors.
			setStale(true);
		}
	};
	const applyHistory = (result: Awaited<ReturnType<typeof client.history>>) => {
		setOperations(result.operations);
		setOperationTotal(result.total);
		setHistoryIndex((current) =>
			Math.min(current, Math.max(0, result.operations.length - 1)),
		);
	};
	const loadHistory = async () => {
		applyHistory(await client.history(0, 20));
	};
	const maxLiveOutput = 8 * 1024 * 1024;
	let pollTimer: ReturnType<typeof setTimeout> | undefined;
	let pollToken: object | undefined;
	let pollingId: string | undefined;
	const stopPolling = () => {
		if (pollTimer) clearTimeout(pollTimer);
		pollTimer = undefined;
		pollToken = undefined;
		pollingId = undefined;
	};
	const pollOperation = (id: string) => {
		stopPolling();
		const token = {};
		pollToken = token;
		pollingId = id;
		let offset = 0;
		let buffered = "";
		const tick = async () => {
			if (pollToken !== token) return;
			try {
				const detail = await client.operation(id, offset);
				if (pollToken !== token) return;
				setError(undefined);
				setOperation(detail);
				if (detail.progress) {
					buffered = detail.progress.reset
						? detail.progress.text
						: buffered + detail.progress.text;
					if (buffered.length > maxLiveOutput)
						buffered = buffered.slice(buffered.length - maxLiveOutput);
					offset = detail.progress.offset;
					setProgress(buffered);
				}
				if (detail.state !== "issued") {
					stopPolling();
					setMessage(
						detail.state === "completed"
							? "Operation completed"
							: `Operation ${detail.state}`,
					);
					await loadHistory();
					await loadStatus();
					await loadGit();
					return;
				}
			} catch (reason) {
				if (pollToken !== token) return;
				fail(reason);
				stopPolling();
				return;
			}
			pollTimer = setTimeout(() => void tick(), 1000);
		};
		pollTimer = setTimeout(() => void tick(), 250);
	};
	const liveStatusRefreshMs = 15_000;
	const liveGitRefreshMs = 30_000;
	let liveStatusTimer: ReturnType<typeof setInterval> | undefined;
	let liveGitTimer: ReturnType<typeof setInterval> | undefined;
	let liveToken: object | undefined;
	let stateRequest = 0;
	let stateGeneration = 0;
	let workspaceDiscoveryGeneration = 0;
	let sessionGitGeneration = 0;
	const refreshState = async () => {
		const request = ++stateRequest;
		try {
			const [nextStatus, history] = await Promise.all([
				client.status(),
				client.history(0, 20),
			]);
			if (request !== stateRequest) return;
			setStatus(nextStatus);
			applyHistory(history);
			setStale(false);
		} catch {
			// Keep the last observation; manual refresh reports errors.
			if (request === stateRequest) setStale(true);
		}
	};
	const stopLiveRefresh = () => {
		if (liveStatusTimer) clearInterval(liveStatusTimer);
		if (liveGitTimer) clearInterval(liveGitTimer);
		liveStatusTimer = undefined;
		liveGitTimer = undefined;
		liveToken = undefined;
	};
	const startLiveRefresh = () => {
		if (liveToken) return;
		const token = {};
		liveToken = token;
		if (loadedOnce) {
			void refreshState();
			void loadGit();
		}
		liveStatusTimer = setInterval(
			() => void refreshState(),
			liveStatusRefreshMs,
		);
		liveGitTimer = setInterval(() => void loadGit(), liveGitRefreshMs);
	};
	let snapshotCount = 0;
	const handleEvent = (event: EnvironmentStreamEvent) => {
		if (
			event.type === "status" ||
			event.type === "operation" ||
			event.type === "git"
		)
			stateGeneration += 1;
		if (event.type === "status" || event.type === "operation") {
			if (view() === "table" || view() === "detail") void refreshState();
			return;
		}
		if (event.type === "git") {
			void loadGit(event.repository ? [event.repository] : undefined);
			return;
		}
		if (event.type === "services") {
			void client
				.services()
				.then(setServices)
				.catch(() => {});
			return;
		}
		if (event.type === "snapshot") {
			snapshotCount += 1;
			if (snapshotCount === 1) return;
			if (loadedOnce && !busy()) void load();
		}
	};
	onCleanup(() => {
		stopPolling();
		stopLiveRefresh();
	});

	let loadedOnce = false;
	const load = async () => {
		setBusy(true);
		setError(undefined);
		const generation = stateGeneration;
		try {
			const [list, nextStatus, history] = await Promise.all([
				client.list(),
				client.status(),
				client.history(0, 20),
			]);
			setApps(list.apps);
			if (
				inferredExecutionWorktree &&
				executionWorktree() === inferredExecutionWorktree &&
				!list.apps.some(
					(app) =>
						app.id === inferredExecutionWorktree?.appId &&
						app.repository === inferredExecutionRepository,
				)
			) {
				setExecutionWorktree(undefined);
				setExecutionInstance(undefined);
				inferredExecutionWorktree = undefined;
				inferredExecutionRepository = undefined;
			}
			if (sessionMode()) {
				if (sessionBindingAppId() && !boundSessionApp()) clearSessionBinding();
				await loadWorkspaces();
			}
			setServices(list.services);
			setRepositories(list.repositories);
			setStatus(nextStatus);
			setOperations(history.operations);
			setOperationTotal(history.total);
			setStale(false);
			void loadGit();
			if (!selectedAppId() && list.apps[0]) setSelectedAppId(list.apps[0].id);
			setSelectedIndex((current) =>
				Math.min(current, Math.max(0, filteredApps().length - 1)),
			);
			if (stateGeneration !== generation) {
				await refreshState();
				await loadGit();
			}
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
			loadedOnce = true;
		}
	};

	const selectTab = (next: EnvironmentTab) => {
		endSessionGit();
		setTab(next);
		setQuery("");
		setSelectedIndex(0);
		setSearchFocused(false);
		clearMessage();
		if (next === "history") {
			setView("history");
			void loadHistory().catch(fail);
			return;
		}
		if (next === "services") {
			setView("services");
			void client.services().then(setServices).catch(fail);
			return;
		}
		setView("table");
	};

	const cycleTab = (delta: number) => {
		const index = TAB_ORDER.indexOf(tab());
		const next =
			TAB_ORDER[(index + delta + TAB_ORDER.length) % TAB_ORDER.length];
		if (next) selectTab(next);
	};

	const move = (delta: number) => {
		if (view() === "table") {
			const count = filteredApps().length;
			if (!count) return;
			setSelectedIndex((current) => (current + delta + count) % count);
			return;
		}
		if (view() === "targets") {
			const count = targetList().length;
			if (!count) return;
			setTargetIndex((current) => (current + delta + count) % count);
			return;
		}
		if (view() === "history") {
			const count = operations().length;
			if (!count) return;
			setHistoryIndex((current) => (current + delta + count) % count);
			return;
		}
		if (view() === "telemetry") {
			const count = telemetry()?.traces.length ?? 0;
			if (!count) return;
			setTraceIndex((current) => (current + delta + count) % count);
		}
	};

	const openApp = (app: EnvironmentApp) => {
		endSessionGit();
		if (executionWorktree()?.appId !== app.id) {
			setExecutionWorktree(undefined);
			setExecutionInstance(undefined);
		}
		setSelectedAppId(app.id);
		setBranches(undefined);
		setWorktrees(undefined);
		setGitOutcome(undefined);
		setGitPassphraseRequired(false);
		setGitForcePushOffer(false);
		setChanges(undefined);
		setDiff(undefined);
		setChangeIndex(0);
		setView("detail");
		clearMessage();
	};

	const executeTarget = async (action: string, target: EnvironmentTarget) => {
		const app = selectedApp();
		if (
			!app ||
			app.kind === "session" ||
			(sessionMode() && !configuredSelection())
		)
			return;
		setBusy(true);
		setError(undefined);
		try {
			const worktree = executionWorktree();
			const result = await client.execute(
				app.id,
				target.id,
				worktree?.appId === app.id ? worktree.path : undefined,
				executionRepository(app),
			);
			const next = result.operation;
			if (!next) throw new Error("invalid-operation-response");
			subjects.set(next.id, {
				app: app.id,
				target: target.id,
				action,
				repository: app.repository,
			});
			setOperation(next);
			setReceipt(result.receipt);
			setProgress("");
			setOperationOrigin("detail");
			setView("operation");
			setMessage(`Executing ${app.id} · ${action} · ${target.id}`);
			if (next.state === "issued") {
				setMessage(`Running ${app.id} · ${action}…`);
				pollOperation(next.id);
			} else if (result.receipt) {
				setMessage(`Completed: ${String(result.receipt.status ?? "done")}`);
			}
			await loadHistory();
			await loadStatus();
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const launchSelectedTarget = async () => {
		const app = selectedApp();
		const target = selectedTarget();
		if (!app || !target || (sessionMode() && !configuredSelection())) return;
		if (!target.launch) {
			setMessage(`Target ${target.id} declares no launch relationship`);
			return;
		}
		setBusy(true);
		setError(undefined);
		try {
			const worktree =
				executionWorktree()?.appId === app.id
					? executionWorktree()?.path
					: undefined;
			const result = await client.launch(
				app.id,
				target.id,
				worktree,
				false,
				executionRepository(app),
			);
			const next = result.operation;
			if (!next) throw new Error("invalid-operation-response");
			subjects.set(next.id, {
				app: app.id,
				target: target.id,
				action: "launch",
				repository: app.repository,
				...(worktree ? { worktree } : {}),
			});
			setOperation(next);
			setReceipt(result.receipt);
			setProgress("");
			setOperationOrigin("detail");
			setView("operation");
			setMessage(`Launching ${app.id} · ${target.id}`);
			if (next.state === "issued") {
				setMessage(`Launching ${app.id} · ${target.id}…`);
				pollOperation(next.id);
			}
			await loadHistory();
			await loadStatus();
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const loadBranches = async (
		app?: EnvironmentApp,
		session = sessionMode(),
	) => {
		const target = app ?? selectedApp();
		if (!target) return;
		const next = await client.gitBranches(target.repository, session);
		setBranches(next);
		setBranchIndex((current) =>
			Math.min(current, Math.max(0, next.branches.length - 1)),
		);
	};
	const loadWorktrees = async (
		app?: EnvironmentApp,
		session = sessionMode(),
	) => {
		const target = app ?? selectedApp();
		if (!target) return;
		const next = await client.gitWorktrees(target.repository, session);
		setWorktrees(next);
		setWorktreeIndex((current) =>
			Math.min(current, Math.max(0, next.worktrees.length - 1)),
		);
	};
	const clearSessionBinding = () => {
		setSessionBindingFresh(false);
		const id = sessionBindingAppId();
		setSessionBindingAppId(undefined);
		setSessionBindingRepository(undefined);
		if (id && selectedAppId() === id) setSelectedAppId(undefined);
		if (id && executionWorktree()?.appId === id)
			setExecutionWorktree(undefined);
		if (id && executionInstance()?.appId === id)
			setExecutionInstance(undefined);
		inferredExecutionWorktree = undefined;
		inferredExecutionRepository = undefined;
		if (view() === "config-write" && configAction() !== "app-create") {
			setConfigPreview(undefined);
			setView("git");
		}
		const session = sessionApp();
		if (session)
			setSessionApp({
				id: basename(session.repository) || session.repository,
				repository: session.repository,
				kind: "session",
				defaults: {},
				targets: [],
			});
	};
	const snapshotRepository = (
		snapshot: WorkspaceSnapshot | undefined,
		id: string,
	) =>
		snapshot?.workspaces
			.find((row) => row.path === snapshot.primary && row.authorized)
			?.apps.find((app) => app.id === id)?.directory;
	const bindDiscoveredSession = (
		snapshot: WorkspaceSnapshot | undefined,
		previous?: WorkspaceSnapshot,
	) => {
		if (!snapshot || snapshot.note === "unavailable") return;
		const session = sessionApp();
		const id = sessionBindingAppId();
		if (session && id) {
			const selectedRow = snapshot?.workspaces.find(
				(row) =>
					row.authorized && (browsedWorkspace() ? row.browsed : row.current),
			);
			if (
				(previous && previous.repositoryFamily !== snapshot.repositoryFamily) ||
				snapshotRepository(snapshot, id) !== sessionBindingRepository() ||
				!selectedRow?.apps.some((app) => app.id === id)
			)
				clearSessionBinding();
			else setSessionBindingFresh(true);
			return;
		}
		if (session?.kind !== "session") return;
		const index = snapshot.workspaces.findIndex(
			(workspace) =>
				(browsedWorkspace() ? workspace.browsed : workspace.current) &&
				workspace.authorized,
		);
		const binding = index < 0 ? undefined : workspaceSelection(snapshot, index);
		const configured = binding?.app
			? apps().find(
					(app) =>
						app.id === binding.app &&
						app.repository === snapshotRepository(snapshot, app.id),
				)
			: undefined;
		if (!configured || !binding) return;
		setSessionBindingAppId(configured.id);
		setSessionBindingRepository(configured.repository);
		setSessionBindingFresh(true);
		setSelectedAppId(configured.id);
		setSessionApp({ ...configured, repository: session.repository });
		inferredExecutionWorktree = {
			appId: configured.id,
			path: binding.worktree,
		};
		inferredExecutionRepository = configured.repository;
		setExecutionWorktree(inferredExecutionWorktree);
		setExecutionInstance({
			appId: configured.id,
			directory: binding.appDirectory ?? binding.browseDirectory,
		});
	};
	const loadWorkspaces = async (directory?: string) => {
		const generation = ++workspaceDiscoveryGeneration;
		setSessionBindingFresh(false);
		const target =
			workspaceFamilyRoot() ??
			directory ??
			sessionApp()?.repository ??
			selectedApp()?.repository ??
			process.cwd();
		try {
			const next = await client.workspaces(
				target,
				browsedWorkspace(),
				sessionBindingRepository(),
			);
			if (generation !== workspaceDiscoveryGeneration) return;
			if (next.note === "unavailable" && sessionBindingAppId()) return;
			const previous = workspaces();
			setWorkspaces(next);
			bindDiscoveredSession(next, previous);
			setWorkspaceIndex((current) => {
				const browsed = next.workspaces.findIndex(
					(workspace) => workspace.browsed,
				);
				const currentWorkspace = next.workspaces.findIndex(
					(workspace) => workspace.current,
				);
				const preferred = browsed >= 0 ? browsed : currentWorkspace;
				const selected = Math.min(
					Math.max(0, next.workspaces.length - 1),
					Math.max(current, preferred, 0),
				);
				setWorkspaceHighlight(selected);
				return selected;
			});
		} catch {
			// Unknown is not a mismatch: keep the last projection and editor,
			// but leave session actions suspended until a successful refresh.
		}
	};
	const loadRemotes = async (app?: EnvironmentApp, session = sessionMode()) => {
		const target = app ?? selectedApp();
		if (!target) return;
		const next = await client.gitRemotes(target.repository, session);
		setRemotes(next);
		setRemoteIndex((current) =>
			Math.min(current, Math.max(0, next.remotes.length - 1)),
		);
	};
	const gitReason = (reason: string | undefined, status: string) => {
		if (status === "completed") return "completed";
		const text: Record<string, string> = {
			"dirty-worktree": "Working tree has changes",
			"branch-not-found": "Branch not found",
			"branch-in-use": "Branch is checked out in another worktree",
			"branch-exists": "Branch already exists",
			"branch-invalid": "Invalid branch name",
			"path-exists": "Path already exists",
			"path-invalid": "Invalid worktree path",
			"worktree-not-found": "Worktree not found",
			"current-worktree": "Cannot remove the current worktree",
			"worktree-locked": "Worktree is locked",
			"operation-in-progress": "An operation is in progress",
			busy: "Another git action is in progress",
			"nothing-to-commit": "There are no changes to commit",
			"nothing-to-amend": "There is no commit to amend",
			"nothing-to-stash": "There are no changes to stash",
			"nothing-staged": "There are no staged changes to commit",
			"path-not-found": "Changed path was not found",
			"commit-selection-invalid": "Invalid commit selection",
			"not-staged": "Path is not staged",
			"tag-invalid": "Invalid tag name",
			"tag-exists": "Tag already exists",
			"tag-not-found": "Tag not found",
			"stash-not-found": "Stash not found",
			"detached-head": "The repository is on a detached HEAD",
			"merge-conflict": "Merge stopped on conflicts",
			"rebase-conflict": "Rebase stopped on conflicts",
			"push-rejected": "Push was rejected; fetch and reconcile first",
			"force-lease-missing":
				"Force push requires an upstream and a fetched remote-tracking ref",
			"force-lease-stale": "The remote moved since the last fetch; fetch first",
			"no-rebase": "No rebase is in progress",
			"passphrase-required": "SSH key passphrase required",
			"authentication-required": "The remote requires credentials",
			"remote-unavailable": "The remote is unavailable",
			"identity-missing": "Configure git user.name and user.email first",
			"git-failed": "Git command failed",
			"remote-not-found": "Remote not found",
			timeout: "Git action timed out",
			unavailable: "Git action unavailable",
		};
		return text[reason ?? ""] ?? reason ?? status;
	};
	const runAction = async (
		request: GitActionRequest,
	): Promise<GitActionOutcome | undefined> => {
		const app = selectedApp();
		if (!app) return undefined;
		setBusy(true);
		setError(undefined);
		setGitOutcome(undefined);
		setGitPassphraseRequired(false);
		setGitForcePushOffer(false);
		try {
			const outcome = await client.gitAction(
				app.repository,
				request,
				sessionMode(),
			);
			setGitOutcome(outcome);
			if (outcome.status === "completed") {
				setMessage(
					request.action === "checkout" || request.action === "checkout-remote"
						? `checked out ${outcome.branch ?? request.branch}`
						: `${request.action} completed`,
				);
			} else {
				const text = gitReason(outcome.reason, outcome.status);
				setMessage(text);
				setError(text);
			}
			await Promise.all([
				loadBranches(app),
				loadWorktrees(app),
				loadRemotes(app),
				...(sessionMode() ? [] : [loadGit([app.repository])]),
			]);
			if (
				request.action === "checkout" ||
				request.action === "checkout-remote"
			) {
				setChanges(await client.gitChanges(app.repository, sessionMode()));
				setChangeIndex(0);
				setGitFileIndex(0);
				setBranchQueryValue("");
				if (request.action === "checkout-remote") {
					setBranchTabValue("local");
					const local = outcome.branch;
					if (local) {
						const index = filteredBranches().findIndex(
							(branch) => branch.name === local,
						);
						if (index >= 0) setBranchIndex(index);
					}
				}
			}
			return outcome;
		} catch (reason) {
			fail(reason);
			return undefined;
		} finally {
			setBusy(false);
		}
	};
	const currentGitOperation = async () => {
		const app = selectedApp();
		if (!app) return undefined;
		try {
			return await client.gitOperation(app.repository, sessionMode());
		} catch {
			return undefined;
		}
	};
	const loadGitView = async (app: EnvironmentApp) => {
		setSessionApp(undefined);
		setSessionMode(false);
		setBranchQueryValue("");
		setFileQueryValue("");
		setLogQueryValue("");
		setGitFilterFocused(false);
		setBusy(true);
		setError(undefined);
		setGitOutcome(undefined);
		setGitPassphraseRequired(false);
		setGitForcePushOffer(false);
		try {
			const [nextChanges, nextLog, nextTags, nextReflog] = await Promise.all([
				client.gitChanges(app.repository, sessionMode()),
				client.gitLog(app.repository, sessionMode()),
				client.gitTags(app.repository, sessionMode()),
				client.gitReflog(app.repository, sessionMode()),
				loadBranches(app),
				loadWorktrees(app),
				loadRemotes(app),
			]);
			setChanges(nextChanges);
			setGitLog(nextLog);
			setTags(nextTags);
			setGitReflog(nextReflog);
			await loadGit([app.repository]);
			const operation = await currentGitOperation();
			setGitOperation(operation);
			applyGitHandoff(operation);
			setBranchTabValue("local");
			setBranchIndex(0);
			setRemoteBranchIndex(0);
			setTagIndex(0);
			setWorktreeIndex(0);
			setChangeIndex(0);
			setGitFileIndex(0);
			setGitLogIndex(0);
			setReflogIndex(0);
			setLogTabValue("log");
			setGitCollapsed(new Set<string>());
			setGitMarked(new Set<string>());
			setGitFocus("files");
			setGitTabValue("changes");
			setDiffOrigin("git");
			setView(operation ? "git-conflict" : "git");
			setWorkspaceFamilyRoot(app.repository);
			setBrowsedWorkspace(undefined);
			void loadWorkspaces(app.repository);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const loadSessionGit = async (
		directory: string,
		selected?: EnvironmentApp,
		fresh = false,
	) => {
		const generation = ++sessionGitGeneration;
		const discovery = ++workspaceDiscoveryGeneration;
		setSessionBindingFresh(false);
		if (fresh) {
			setSessionBindingFresh(false);
			setSessionBindingAppId(undefined);
			setSessionBindingRepository(undefined);
			setWorkspaceFamilyRoot(undefined);
			setBrowsedWorkspace(undefined);
			setExecutionWorktree(undefined);
			setExecutionInstance(undefined);
			setWorkspaces(undefined);
		}
		if (!selected && !fresh && sessionBindingAppId()) {
			const currentFamily = workspaces()?.repositoryFamily;
			if (currentFamily) {
				const next = await client
					.workspaces(directory, undefined, sessionBindingRepository())
					.catch(() => undefined);
				if (
					generation !== sessionGitGeneration ||
					discovery !== workspaceDiscoveryGeneration
				)
					return;
				if (!next || next.note === "unavailable") {
					setSessionBindingFresh(false);
					return;
				}
				if (next.repositoryFamily !== currentFamily) {
					clearSessionBinding();
					setWorkspaceFamilyRoot(undefined);
					setBrowsedWorkspace(undefined);
					setExecutionWorktree(undefined);
					setExecutionInstance(undefined);
					setWorkspaces(undefined);
				}
			}
		}
		if (selected) {
			setSessionBindingAppId(selected.id);
			setSessionBindingRepository(selected.repository);
		}
		const preserved = selected ?? boundSessionApp();
		const app: EnvironmentApp = preserved
			? { ...preserved, repository: directory }
			: {
					id: basename(directory) || directory,
					repository: directory,
					kind: "session",
					defaults: {},
					targets: [],
				};
		if (!workspaceFamilyRoot()) setWorkspaceFamilyRoot(directory);
		setSessionApp(app);
		setSessionMode(true);
		setBranchQueryValue("");
		setFileQueryValue("");
		setLogQueryValue("");
		setGitFilterFocused(false);
		setBranches(undefined);
		setWorktrees(undefined);
		setGitOutcome(undefined);
		setGitPassphraseRequired(false);
		setGitForcePushOffer(false);
		setChanges(undefined);
		setGitLog(undefined);
		setDiff(undefined);
		setChangeIndex(0);
		setBusy(true);
		setError(undefined);
		void loadWorkspaces(directory);
		try {
			const [
				nextBranches,
				nextWorktrees,
				nextRemotes,
				nextChanges,
				nextLog,
				nextTags,
				nextReflog,
			] = await Promise.all([
				client.gitBranches(directory, true),
				client.gitWorktrees(directory, true),
				client.gitRemotes(directory, true),
				client.gitChanges(directory, true),
				client.gitLog(directory, true),
				client.gitTags(directory, true),
				client.gitReflog(directory, true),
			]);
			if (generation !== sessionGitGeneration) return;
			setBranches(nextBranches);
			setWorktrees(nextWorktrees);
			setRemotes(nextRemotes);
			setChanges(nextChanges);
			setGitLog(nextLog);
			setTags(nextTags);
			setGitReflog(nextReflog);
			const operation = await client
				.gitOperation(directory, true)
				.catch(() => undefined);
			if (generation !== sessionGitGeneration) return;
			setGitOperation(operation);
			applyGitHandoff(operation);
			setBranchTabValue("local");
			setBranchIndex(0);
			setRemoteBranchIndex(0);
			setTagIndex(0);
			setWorktreeIndex(0);
			setRemoteIndex(0);
			setChangeIndex(0);
			setGitFileIndex(0);
			setGitLogIndex(0);
			setReflogIndex(0);
			setLogTabValue("log");
			setGitCollapsed(new Set<string>());
			setGitMarked(new Set<string>());
			setGitFocus("files");
			setGitTabValue("changes");
			setDiffOrigin("git");
			setView(operation ? "git-conflict" : "git");
			if (nextBranches.note === "unavailable")
				setMessage(`No git repository at ${directory}`);
			return generation;
		} catch (reason) {
			if (generation === sessionGitGeneration) fail(reason);
		} finally {
			if (generation === sessionGitGeneration) setBusy(false);
		}
	};
	const endSessionGit = () => {
		if (sessionMode()) {
			sessionGitGeneration++;
			workspaceDiscoveryGeneration++;
			setBusy(false);
			if (!sessionBindingFresh() || !boundSessionApp()) {
				setExecutionWorktree(undefined);
				setExecutionInstance(undefined);
				inferredExecutionWorktree = undefined;
				inferredExecutionRepository = undefined;
			}
		}
		setSessionBindingFresh(false);
		setSessionApp(undefined);
		setSessionMode(false);
		setSessionBindingAppId(undefined);
		setSessionBindingRepository(undefined);
		setWorkspaces(undefined);
		setBrowsedWorkspace(undefined);
		setWorkspaceFamilyRoot(undefined);
		setWorkspaceIndex(0);
		setWorkspaceHighlight(0);
		setGitTabValue("changes");
		setBranchQueryValue("");
		setFileQueryValue("");
		setLogQueryValue("");
		setGitFilterFocused(false);
		setBranches(undefined);
		setWorktrees(undefined);
		setGitLog(undefined);
		setGitOutcome(undefined);
		setGitPassphraseRequired(false);
		setGitForcePushOffer(false);
		setGitOperation(undefined);
		setConflictHandoff(undefined);
		clearCherryPick();
	};
	const fetchGit = () => void runAction({ action: "fetch" });
	const pullGit = () => void runAction({ action: "pull" });
	const checkoutBranch = () => {
		if (branchTab() === "remote") {
			const branch = selectedRemoteBranch();
			if (branch)
				void runAction({ action: "checkout-remote", branch: branch.name });
			return;
		}
		if (branchTab() === "tags") return;
		const branch = selectedBranch();
		if (branch) void runAction({ action: "checkout", branch: branch.name });
	};
	const deleteSelectedBranch = () => {
		const branch = selectedBranch();
		if (branch)
			void runAction({ action: "branch-delete", branch: branch.name });
	};
	const selectGitFile = (index: number) => {
		setGitFileIndex(index);
		setGitFocus("files");
	};
	const selectGitBranch = (index: number) => {
		setBranchIndex(index);
		setGitFocus("branches");
	};
	const selectGitLog = (index: number) => {
		setGitLogIndex(index);
		setGitFocus("log");
	};
	const cycleGitFocus = (reverse = false) => {
		const order = ["files", "branches", "log"] as const;
		setGitFocus((current) => {
			const step = reverse ? -1 : 1;
			const index = order.indexOf(current);
			return order[(index + step + order.length) % order.length];
		});
	};
	const moveGitFile = (delta: number) => {
		const count = gitTreeRows().length;
		if (!count) return;
		setGitFileIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const moveGitSelection = (delta: number) => {
		if (gitFocus() === "branches") {
			if (branchTab() === "remote") moveRemoteBranch(delta);
			else if (branchTab() === "tags") moveTag(delta);
			else moveBranch(delta);
		} else if (gitFocus() === "log") {
			if (logTab() === "reflog") moveReflog(delta);
			else moveGitLog(delta);
		} else if (gitTab() === "workspaces") moveWorkspace(delta);
		else moveGitFile(delta);
	};
	const toggleGitDirectory = () => {
		const row = selectedGitRow();
		if (row?.kind !== "dir") return;
		const next = new Set(gitCollapsed());
		if (next.has(row.path)) next.delete(row.path);
		else next.add(row.path);
		setGitCollapsed(next);
		const rows = buildGitTree(changes()?.changes ?? [], next);
		setGitFileIndex((current) =>
			Math.min(current, Math.max(0, rows.length - 1)),
		);
	};
	const toggleGitMark = () => {
		const row = selectedGitRow();
		if (!row) return;
		const paths = pathsForGitRow(changes()?.changes ?? [], row);
		if (!paths.length) return;
		const next = new Set(gitMarked());
		const all = paths.every((path) => next.has(path));
		for (const path of paths) {
			if (all) next.delete(path);
			else next.add(path);
		}
		setGitMarked(next);
	};
	const clearGitMarks = () => setGitMarked(new Set<string>());
	const openGitFile = async (change: GitChange) => {
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			setDiff(
				await client.gitDiff(app.repository, change.path, "all", sessionMode()),
			);
			setDiffOrigin("git");
			setView("diff");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openGitRow = async () => {
		if (gitFocus() === "branches") {
			checkoutBranch();
			return;
		}
		if (gitFocus() === "log") {
			if (logTab() === "reflog") {
				const entry = selectedReflog();
				if (entry) await openGitCommit(entry);
			} else await openGitCommit();
			return;
		}
		if (gitTab() === "workspaces") {
			await selectWorkspace();
			return;
		}
		const row = selectedGitRow();
		if (!row) return;
		if (row.kind === "dir") {
			toggleGitDirectory();
			return;
		}
		if (row.change) await openGitFile(row.change);
	};

	const beginRemoteAdd = () => {
		setRemoteName("");
		setRemoteUrl("");
		setRemoteField(0);
		setView("remote-add");
	};
	const submitRemoteAdd = async () => {
		if (!remoteName().trim() || !remoteUrl().trim()) return;
		const outcome = await runAction({
			action: "remote-add",
			name: remoteName().trim(),
			url: remoteUrl().trim(),
		});
		if (outcome?.status === "completed") setView("remotes");
	};
	const removeSelectedRemote = () => {
		const remote = selectedRemote();
		if (remote) void runAction({ action: "remote-remove", name: remote.name });
	};
	const cycleRemoteField = () => {
		setRemoteField((current) => (current + 1) % 2);
	};
	const setBranchQuery = (value: string) => {
		setBranchQueryValue(value);
		setBranchIndex(0);
		setRemoteBranchIndex(0);
		setTagIndex(0);
	};
	const cycleBranchTab = (reverse = false) => {
		const order = ["local", "remote", "tags"] as const;
		const index = order.indexOf(branchTab());
		const step = reverse ? -1 : 1;
		setBranchTab(order[(index + step + order.length) % order.length]);
	};
	const setBranchTab = (tab: "local" | "remote" | "tags") => {
		if (branchTab() === tab) return;
		setBranchTabValue(tab);
		setBranchQueryValue("");
		if (tab === "local") setBranchIndex(0);
		else if (tab === "remote") setRemoteBranchIndex(0);
		else setTagIndex(0);
	};
	const setFileQuery = (value: string) => {
		setFileQueryValue(value);
		setGitFileIndex(0);
		if (value.trim()) setGitCollapsed(new Set<string>());
	};
	const setLogQuery = (value: string) => {
		setLogQueryValue(value);
		setGitLogIndex(0);
		setReflogIndex(0);
	};
	const setLogTab = (tab: "log" | "reflog") => {
		if (logTab() === tab) return;
		setLogTabValue(tab);
		setLogQueryValue("");
		setGitLogIndex(0);
		setReflogIndex(0);
	};
	const cycleLogTab = () => {
		setLogTab(logTab() === "log" ? "reflog" : "log");
	};
	const cycleGitTab = (reverse = false) => {
		if (gitFocus() === "branches") cycleBranchTab(reverse);
		else if (gitFocus() === "log") cycleLogTab();
	};
	const setCommitQuery = (value: string) => {
		setCommitQueryValue(value);
		setCommitFileIndex(0);
		if (value.trim()) setCommitCollapsed(new Set<string>());
	};
	const moveBranch = (delta: number) => {
		const count = filteredBranches().length;
		if (!count) return;
		setBranchIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const moveRemoteBranch = (delta: number) => {
		const count = filteredRemoteBranches().length;
		if (!count) return;
		setRemoteBranchIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const moveRemote = (delta: number) => {
		const count = remotes()?.remotes.length ?? 0;
		if (!count) return;
		setRemoteIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const cycleWorktreeField = () => {
		setWorktreeField((current) => (current + 1) % 2);
	};
	const cycleDiffSide = () => {
		const sides: GitDiffSide[] = ["all", "staged", "worktree"];
		const next = sides[(sides.indexOf(diffSide()) + 1) % sides.length];
		if (next) setDiffSide(next);
		void reloadDiff();
	};
	const moveWorktree = (delta: number) => {
		const count = worktrees()?.worktrees.length ?? 0;
		if (!count) return;
		setWorktreeIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const setGitTab = (tab: "changes" | "workspaces") => setGitTabValue(tab);
	const toggleGitTab = () => setGitTabValue((current) => nextGitTab(current));
	const moveWorkspace = (delta: number) => {
		const count = workspaces()?.workspaces.length ?? 0;
		if (!count) return;
		setWorkspaceHighlight((current) => (current + delta + count) % count);
	};
	/** Retarget browsing at one family workspace. No host session API is
	 * called; only the Git view, selected app identity and execution worktree
	 * change. */
	const selectWorkspace = async (index?: number) => {
		const list = workspaces()?.workspaces ?? [];
		const selectedIndex = index ?? workspaceHighlight();
		const workspace = list[selectedIndex] ?? list[0];
		const selection = workspaceSelection(workspaces(), selectedIndex);
		if (!workspace || !selection) return;
		setWorkspaceIndex(selectedIndex);
		setWorkspaceHighlight(selectedIndex);
		setBrowsedWorkspace(selection.browseDirectory);
		const configured =
			selection.app && workspace.authorized
				? apps().find(
						(app) =>
							app.id === selection.app &&
							app.repository === snapshotRepository(workspaces(), app.id),
					)
				: undefined;
		if (configured && selection.app) {
			setSelectedAppId(selection.app);
			setExecutionWorktree({
				appId: selection.app,
				path: selection.worktree,
			});
			setExecutionInstance({
				appId: selection.app,
				directory: selection.appDirectory ?? selection.browseDirectory,
			});
		} else {
			setSessionBindingAppId(undefined);
			setSessionBindingRepository(undefined);
			setExecutionWorktree(undefined);
			setExecutionInstance(undefined);
		}
		const generation = await loadSessionGit(
			selection.browseDirectory,
			configured,
		);
		if (generation === undefined || generation !== sessionGitGeneration) return;
		setWorkspaceIndex(
			Math.max(
				0,
				(workspaces()?.workspaces ?? []).findIndex(
					(entry) => entry.path === workspace.path,
				),
			),
		);
		setGitTabValue("workspaces");
		setMessage(
			configured
				? `Browsing ${workspace.branch ?? workspace.path} · app ${selection.app}`
				: `Browsing ${workspace.branch ?? workspace.path} · unconfigured`,
		);
	};
	const useSelectedWorktree = () => {
		const app = selectedApp();
		const worktree = selectedWorktree();
		if (!app || !worktree || (sessionMode() && !configuredSelection())) return;
		if (app.kind === "session") {
			setMessage("Session Git has no environment targets.");
			return;
		}
		const current = executionWorktree();
		// Taking the existing session location into the app view is the first
		// explicit selection, not a request to clear worktree execution.
		if (
			current?.appId === app.id &&
			current.path === worktree.path &&
			current !== inferredExecutionWorktree
		) {
			setExecutionWorktree(undefined);
			setExecutionInstance(undefined);
			setMessage("Worktree execution cleared");
			return;
		}
		inferredExecutionWorktree = undefined;
		inferredExecutionRepository = undefined;
		setExecutionWorktree({ appId: app.id, path: worktree.path });
		const matching = workspaces()?.workspaces.find(
			(workspace) => workspace.path === worktree.path,
		);
		setExecutionInstance({
			appId: app.id,
			directory: workspaceInstanceDirectory(matching, app.id) ?? worktree.path,
		});
		setView("detail");
		setMessage(`Targets will run in ${worktree.path}`);
	};
	const clearWorktreeExecution = () => {
		setExecutionWorktree(undefined);
		setExecutionInstance(undefined);
		setMessage("Worktree execution cleared");
	};
	const beginWorktreeAdd = () => {
		const app = selectedApp();
		if (!app) return;
		const branch = selectedBranch()?.name ?? branches()?.current ?? "";
		const root =
			worktrees()?.worktrees.find((entry) => entry.current)?.path ??
			app.repository;
		const suffix = branch.replace(/[^A-Za-z0-9._-]+/g, "-") || "worktree";
		setWorktreeBranch(branch);
		setWorktreePath(join(dirname(root), `${basename(root)}-${suffix}`));
		setWorktreeField(0);
		setView("worktree-add");
	};
	const updateWorktreeBranch = (value: string) => {
		const app = selectedApp();
		const previous = worktreeBranch();
		setWorktreeBranch(value);
		if (!app) return;
		const root =
			worktrees()?.worktrees.find((entry) => entry.current)?.path ??
			app.repository;
		const sanitize = (branch: string) =>
			branch.replace(/[^A-Za-z0-9._-]+/g, "-") || "worktree";
		const prefix = join(dirname(root), basename(root));
		if (worktreePath() === `${prefix}-${sanitize(previous)}`)
			setWorktreePath(`${prefix}-${sanitize(value)}`);
	};
	const submitWorktreeAdd = async () => {
		const path = worktreePath().trim();
		const branch = worktreeBranch();
		if (!path || !branch) return;
		const create = !branches()?.branches.some((entry) => entry.name === branch);
		const outcome = await runAction({
			action: "worktree-add",
			path,
			branch,
			create,
		});
		if (outcome?.status === "completed") setView("worktrees");
	};
	const removeSelectedWorktree = async () => {
		const app = selectedApp();
		const worktree = selectedWorktree();
		if (!worktree) return;
		const outcome = await runAction({
			action: "worktree-remove",
			path: worktree.path,
		});
		if (
			outcome?.status === "completed" &&
			app &&
			executionWorktree()?.appId === app.id &&
			executionWorktree()?.path === worktree.path
		) {
			setExecutionWorktree(undefined);
			setExecutionInstance(undefined);
		}
	};

	const refreshTags = async () => {
		const app = selectedApp();
		if (!app) return;
		const next = await client.gitTags(app.repository, sessionMode());
		setTags(next);
		setTagIndex((current) =>
			Math.min(current, Math.max(0, next.tags.length - 1)),
		);
	};
	const refreshStashes = async () => {
		const app = selectedApp();
		if (!app) return;
		const next = await client.gitStashes(app.repository, sessionMode());
		setStashes(next);
		setStashIndex((current) =>
			Math.min(current, Math.max(0, next.stashes.length - 1)),
		);
	};
	const loadGitLog = async () => {
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			setGitLog(await client.gitLog(app.repository, sessionMode()));
			setLogQueryValue("");
			setGitLogIndex(0);
			setView("git-log");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const refreshGitHistory = async (app: EnvironmentApp) => {
		try {
			const [nextLog, nextReflog] = await Promise.all([
				client.gitLog(app.repository, sessionMode()),
				client.gitReflog(app.repository, sessionMode()),
			]);
			setGitLog(nextLog);
			setGitReflog(nextReflog);
			setGitLogIndex((current) =>
				Math.min(
					current,
					Math.max(0, filterGitCommits(nextLog.commits, logQuery()).length - 1),
				),
			);
			setReflogIndex((current) =>
				Math.min(current, Math.max(0, nextReflog.entries.length - 1)),
			);
		} catch {
			// Keep the last observation; an explicit refresh reports errors.
		}
	};
	const openGitCommit = async (commit = selectedLogCommit()) => {
		const app = selectedApp();
		if (!app || !commit) return;
		const origin =
			view() === "git"
				? "git"
				: view() === "git-commit"
					? commitOrigin()
					: "log";
		const sameCommit =
			view() === "git-commit" && gitCommitDetail()?.sha === commit.sha;
		setBusy(true);
		setError(undefined);
		try {
			setGitCommitDetail(
				await client.gitCommit(app.repository, commit.sha, sessionMode()),
			);
			if (!sameCommit) {
				setCommitFileIndex(0);
				setCommitQueryValue("");
				setCommitFilterFocused(false);
				setCommitCollapsed(new Set<string>());
				setCommitFile(undefined);
			}
			setCommitOrigin(origin);
			setView("git-commit");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveReflog = (delta: number) => {
		const count = filteredReflog().length;
		if (!count) return;
		setReflogIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const moveGitLog = (delta: number) => {
		const count = filteredCommits().length;
		if (!count) return;
		setGitLogIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const moveCommitFile = (delta: number) => {
		const count = commitTreeRows().length;
		if (!count) return;
		setCommitFileIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const selectCommitFile = (index: number) => setCommitFileIndex(index);
	const toggleCommitDirectory = () => {
		const row = selectedCommitRow();
		if (row?.kind !== "dir") return;
		const next = new Set(commitCollapsed());
		if (next.has(row.path)) next.delete(row.path);
		else next.add(row.path);
		setCommitCollapsed(next);
		const rows = buildCommitTree(gitCommitDetail()?.files ?? [], next);
		setCommitFileIndex((current) =>
			Math.min(current, Math.max(0, rows.length - 1)),
		);
	};
	const openCommitFile = () => {
		const row = selectedCommitRow();
		if (!row) return;
		if (row.kind === "dir") {
			toggleCommitDirectory();
			return;
		}
		if (!row.file) return;
		setCommitFile({
			path: row.file.path,
			patch:
				commitFilePatch(gitCommitDetail()?.diff ?? "", row.file.path) ?? "",
		});
		setView("git-commit-file");
	};
	const clearCherryPick = () => {
		setCherryPlan(undefined);
		setCherryMarked(new Set<string>());
		setCherryDetail(undefined);
		setCherryDetailPane(undefined);
		setCherryFile(undefined);
	};
	const openBranchPlan = async (mode: "cherry-pick" | "compare") => {
		const app = selectedApp();
		const source = selectedBranch()?.name;
		if (!app || !source) return;
		if (source === branches()?.current) {
			const text =
				mode === "compare"
					? "Select a different branch to compare with."
					: "Select a different branch to cherry-pick from.";
			setMessage(text);
			setError(text);
			return;
		}
		setBusy(true);
		setError(undefined);
		setMessage(undefined);
		try {
			const plan = await client.gitCherryPlan(
				app.repository,
				source,
				sessionMode(),
			);
			if (plan.note) {
				fail(
					new Error(
						mode === "compare"
							? "Branch comparison unavailable."
							: "Cherry-pick plan unavailable.",
					),
				);
				return;
			}
			setCherryPlan(plan);
			setCherryMarked(new Set<string>());
			setCherryTargetIndex(0);
			setCherrySourceIndex(0);
			setCherryFocus("source");
			setCherryDetail(undefined);
			setCherryDetailPane(undefined);
			setCherryFile(undefined);
			setView(mode === "compare" ? "git-compare" : "git-cherry-pick");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openCherryPick = () => openBranchPlan("cherry-pick");
	const openCompare = () => openBranchPlan("compare");
	const exitCherryPick = () => {
		clearCherryPick();
		setView("git");
	};
	const moveCherrySelection = (delta: number) => {
		if (cherryDetailPane()) return;
		if (cherryFocus() === "source") {
			const count = cherrySourceCommits().length;
			if (!count) return;
			setCherrySourceIndex((current) =>
				Math.min(count - 1, Math.max(0, current + delta)),
			);
			return;
		}
		const count = cherryTargetCommits().length;
		if (!count) return;
		setCherryTargetIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const toggleCherryFocus = () =>
		setCherryFocus((current) => (current === "source" ? "target" : "source"));
	const toggleCherryMark = () => {
		if (cherryFocus() !== "source") return;
		const commit = cherrySourceSelected();
		if (!commit || !canMarkCherry(commit)) return;
		const next = new Set(cherryMarked());
		if (next.has(commit.sha)) next.delete(commit.sha);
		else next.add(commit.sha);
		setCherryMarked(next);
	};
	const openCherryCommit = async () => {
		const app = selectedApp();
		const commit = cherrySelectedCommit();
		if (!app || !commit) return;
		setBusy(true);
		setError(undefined);
		try {
			setCherryDetail(
				await client.gitCommit(app.repository, commit.sha, sessionMode()),
			);
			setCherryDetailPane(cherryFocus());
			setCherryTreeIndex(0);
			setCherryCollapsed(new Set<string>());
			setCherryFile(undefined);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveCherryTree = (delta: number) => {
		if (cherryFile()) return;
		const count = cherryTreeRows().length;
		if (!count) return;
		setCherryTreeIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const toggleCherryDirectory = () => {
		if (cherryFile()) return;
		const row = selectedCherryRow();
		if (row?.kind !== "dir") return;
		const next = new Set(cherryCollapsed());
		if (next.has(row.path)) next.delete(row.path);
		else next.add(row.path);
		setCherryCollapsed(next);
		const rows = buildCommitTree(cherryDetail()?.files ?? [], next);
		setCherryTreeIndex((current) =>
			Math.min(current, Math.max(0, rows.length - 1)),
		);
	};
	const openCherryDetailFile = () => {
		if (cherryFile()) return;
		const row = selectedCherryRow();
		if (!row) return;
		if (row.kind === "dir") {
			toggleCherryDirectory();
			return;
		}
		if (!row.file) return;
		setCherryFile({
			path: row.file.path,
			patch: commitFilePatch(cherryDetail()?.diff ?? "", row.file.path) ?? "",
		});
	};
	const closeCherryDetail = () => {
		if (cherryFile()) {
			setCherryFile(undefined);
			return;
		}
		setCherryDetail(undefined);
		setCherryDetailPane(undefined);
	};
	const applyGitHandoff = (operation: GitOperationState | undefined) => {
		const app = selectedApp();
		if (!app || !operation) {
			if (app) clearGitHandoffs(app.repository);
			setConflictHandoff(undefined);
			return;
		}
		setConflictHandoff(gitHandoff(app.repository, operation.operation));
	};
	const selectCherryTarget = (index: number) => {
		setCherryTargetIndex(index);
		setCherryFocus("target");
		if (cherryDetailPane() && cherryDetailPane() !== "target")
			closeCherryDetail();
	};
	const selectCherrySource = (index: number) => {
		setCherrySourceIndex(index);
		setCherryFocus("source");
		if (cherryDetailPane() && cherryDetailPane() !== "source")
			closeCherryDetail();
	};
	const openGitConflict = async (): Promise<boolean> => {
		const app = selectedApp();
		if (!app) return false;
		const operation = await client.gitOperation(app.repository, sessionMode());
		if (!operation) {
			clearGitHandoffs(app.repository);
			setGitOperation(undefined);
			setConflictHandoff(undefined);
			return false;
		}
		setGitOperation(operation);
		applyGitHandoff(operation);
		setView("git-conflict");
		return true;
	};
	const applyCherryPick = async () => {
		const app = selectedApp();
		const plan = cherryPlan();
		if (!app || !plan) return;
		const commits = markedCherryCommits().map((commit) => commit.sha);
		if (!commits.length) {
			setMessage("Mark at least one commit to cherry-pick.");
			return;
		}
		setBusy(true);
		setError(undefined);
		try {
			const outcome = await client.gitAction(
				app.repository,
				{ action: "cherry-pick", branch: plan.source, commits },
				sessionMode(),
			);
			if (outcome.status === "completed") {
				clearCherryPick();
				setMessage(
					`${commits.length} commit${commits.length === 1 ? "" : "s"} cherry-picked`,
				);
				if (sessionMode()) await loadSessionGit(app.repository);
				else await loadGitView(app);
				return;
			}
			if (outcome.operation || outcome.reason === "cherry-pick-conflict") {
				if (await openGitConflict()) return;
			}
			fail(outcome.reason ?? "Cherry-pick failed.");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const refreshGitConflict = async () => {
		if (await openGitConflict()) return;
		const app = selectedApp();
		if (!app) return;
		clearGitHandoffs(app.repository);
		setConflictHandoff(undefined);
		clearCherryPick();
		if (sessionMode()) await loadSessionGit(app.repository);
		else await loadGitView(app);
	};
	const abortGitConflict = async () => {
		if (!gitOperation()) return;
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			const outcome = await client.gitAction(
				app.repository,
				{ action: "conflict-abort" },
				sessionMode(),
			);
			if (outcome.status !== "completed") {
				fail(outcome.reason ?? "Abort failed.");
				return;
			}
			clearGitHandoffs(app.repository);
			setGitOperation(undefined);
			setConflictHandoff(undefined);
			clearCherryPick();
			setMessage(`${outcome.operation ?? "git"} aborted`);
			if (sessionMode()) await loadSessionGit(app.repository);
			else await loadGitView(app);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const loadTags = async () => {
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			await refreshTags();
			setTagIndex(0);
			setView("tags");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const loadStashes = async () => {
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			await refreshStashes();
			setStashIndex(0);
			setView("stashes");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveTag = (delta: number) => {
		const count = filteredTags().length;
		if (!count) return;
		setTagIndex((current) => Math.min(count - 1, Math.max(0, current + delta)));
	};
	const moveStash = (delta: number) => {
		const count = stashes()?.stashes.length ?? 0;
		if (!count) return;
		setStashIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const runStageAction = async (request: GitActionRequest) => {
		const outcome = await runAction(request);
		if (outcome) await refreshChanges();
	};
	const toggleStageSelectedChange = () => {
		const change = selectedChange();
		if (!change) return;
		void runStageAction({
			action: change.staged ? "unstage" : "stage",
			path: change.path,
		});
	};
	const stageAllChanges = () => {
		void runStageAction({ action: "stage-all" });
	};
	const unstageAllChanges = () => {
		void runStageAction({ action: "unstage-all" });
	};

	const currentGitWriteRequest = (): GitWriteRequest | undefined => {
		const request = gitWriteRequest();
		if (!request) return undefined;
		const body = gitWriteBody().trim();
		if (request.action === "branch-create")
			return body ? { action: "branch-create", name: body } : undefined;
		if (request.action === "push-tag" || request.action === "tag")
			return request;
		if (request.action === "branch-rename")
			return body
				? { action: "branch-rename", branch: request.branch, name: body }
				: undefined;
		if (request.action === "remote-set-url")
			return body
				? { action: "remote-set-url", name: request.name, url: body }
				: undefined;
		if (request.action === "commit")
			return body ? { action: "commit", message: body } : undefined;
		if (request.action === "commit-all")
			return body ? { action: "commit-all", message: body } : undefined;
		if (request.action === "commit-paths")
			return body
				? { action: "commit-paths", paths: request.paths, message: body }
				: undefined;
		if (request.action === "commit-amend")
			return body ? { action: "commit-amend", message: body } : undefined;
		if (request.action === "commit-amend-paths")
			return body
				? {
						action: "commit-amend-paths",
						paths: request.paths,
						message: body,
					}
				: undefined;
		if (request.action === "stash")
			return { action: "stash", ...(body ? { message: body } : {}) };
		return request;
	};
	const gitWriteCall = async (confirm?: string, passphrase?: string) => {
		const app = selectedApp();
		const request = currentGitWriteRequest();
		if (!app || !request) return undefined;
		return client.gitWrite(
			app.repository,
			request,
			sessionMode(),
			gitWriteRequestId(),
			confirm,
			passphrase,
		);
	};
	const startGitWrite = async (
		request: GitWriteRequest,
		origin: EnvironmentView,
		editable = false,
		body = "",
		forceOffer = false,
	) => {
		setGitWriteRequest(request);
		setGitWriteBody(body);
		setGitWriteRequestId(crypto.randomUUID());
		setGitWriteDigest(undefined);
		setGitWriteTarget(undefined);
		setGitWriteOutcome(undefined);
		setGitPassphraseRequired(false);
		setGitForcePushOffer(forceOffer);
		setGitWriteOrigin(origin);
		setGitWriteStage(editable ? "edit" : "confirm");
		setView("git-write");
		if (!editable) await previewGitWrite();
	};
	const commitWithMessage = async (
		action:
			| "commit"
			| "commit-all"
			| "commit-paths"
			| "commit-amend"
			| "commit-amend-paths",
		message: string,
		paths: readonly string[] = [],
	) => {
		const request =
			action === "commit-paths" || action === "commit-amend-paths"
				? { action, paths, message: "" }
				: { action, message: "" };
		await startGitWrite(request, "git", false, message);
	};
	const maybeOfferForcePush = async (
		outcome: GitActionOutcome,
		request: GitWriteRequest | undefined,
	) => {
		if (
			request?.action !== "push" ||
			outcome.status !== "failed" ||
			outcome.reason !== "push-rejected"
		)
			return false;
		const branch = (branches()?.branches ?? []).find(
			(entry) => entry.name === request.branch,
		);
		if (!branch || branch.upstream !== `${request.remote}/${request.branch}`)
			return false;
		await startGitWrite(
			{ action: "push-force", branch: request.branch, remote: request.remote },
			"git",
			false,
			"",
			true,
		);
		if (gitWriteDigest()) return true;
		setGitForcePushOffer(false);
		setGitWriteStage("completed");
		setView("git");
		return false;
	};
	const dismissForcePushOffer = () => {
		setGitForcePushOffer(false);
		setGitWriteStage("completed");
		setMessage("Force push cancelled.");
		setError(undefined);
	};
	const beginTagAdd = (origin: EnvironmentView) => {
		setTagOrigin(origin);
		setTagName("");
		setTagMessage("");
		setTagField(0);
		setView("tag-add");
	};
	const cycleTagField = () => {
		setTagField((current) => (current + 1) % 2);
	};
	const submitTagAdd = async () => {
		const name = tagName().trim();
		if (!name) {
			setMessage("Tag name is required.");
			return;
		}
		const message = tagMessage().trim();
		await startGitWrite(
			{ action: "tag", name, ...(message ? { message } : {}) },
			tagOrigin() === "tags" ? "tags" : "git",
		);
	};
	const deleteSelectedTag = () => {
		const tag = selectedTag();
		if (!tag) return;
		void startGitWrite({ action: "tag-delete", name: tag.name }, "tags");
	};
	const beginStashWrite = (
		action: "stash-pop" | "stash-apply" | "stash-drop",
	) => {
		const stash = selectedStash();
		if (!stash) return;
		void startGitWrite({ action, index: stash.index }, "stashes");
	};
	const beginGitPush = async (
		kind: "branch" | "tag",
		origin: EnvironmentView,
	) => {
		const branch = selectedBranch();
		const tag = selectedTag();
		const name = kind === "branch" ? branch?.name : tag?.name;
		if (!name) return;
		const list = remotes()?.remotes ?? [];
		if (!list.length) {
			setMessage("No git remote is configured.");
			setError("No git remote is configured.");
			return;
		}
		const upstreamRemote =
			kind === "branch" ? branch?.upstream?.split("/")[0] : undefined;
		const ordered = [
			...(upstreamRemote
				? list.filter((remote) => remote.name === upstreamRemote)
				: []),
			...list.filter(
				(remote) => remote.name === "origin" && remote.name !== upstreamRemote,
			),
			...list.filter(
				(remote) => remote.name !== upstreamRemote && remote.name !== "origin",
			),
		];
		setGitPushKind(kind);
		setGitPushName(name);
		setGitPushRemotes(ordered);
		setGitPushIndex(0);
		setGitPushOrigin(origin);
		if (ordered.length === 1) {
			await chooseGitPushRemote(0);
			return;
		}
		setView("git-push-remote");
	};
	const moveGitPushRemote = (delta: number) => {
		const count = gitPushRemotes().length;
		if (!count) return;
		setGitPushIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const chooseGitPushRemote = async (index = gitPushIndex()) => {
		const remote = gitPushRemotes()[index];
		if (!remote) return;
		const kind = gitPushKind();
		if (kind === "branch") {
			const branch = selectedBranch();
			if (!branch) return;
			await startGitWrite(
				{
					action: "push",
					branch: branch.name,
					remote: remote.name,
					setUpstream: !branch.upstream,
				},
				gitPushOrigin(),
			);
			return;
		}
		const tag = selectedTag();
		if (!tag) return;
		await startGitWrite(
			{ action: "push-tag", name: tag.name, remote: remote.name },
			gitPushOrigin(),
		);
	};

	const beginGitWrite = async (
		action: GitWriteRequest["action"],
		origin: EnvironmentView,
	) => {
		const app = selectedApp();
		if (!app) return;
		clearMessage();
		const branch = selectedBranch();
		const remoteList = remotes()?.remotes ?? [];
		let request: GitWriteRequest | undefined;
		let body = "";
		let editable = false;
		if (action === "tag") {
			beginTagAdd(origin);
			return;
		}
		if (action === "push" || action === "push-force") {
			if (!branch) return;
			const upstreamRemote = branch.upstream?.split("/")[0];
			const remote = [upstreamRemote, "origin", remoteList[0]?.name].find(
				(name) => name && remoteList.some((entry) => entry.name === name),
			);
			if (!remote) {
				setMessage("No git remote is configured.");
				setError("No git remote is configured.");
				return;
			}
			if (action === "push-force") {
				if (!branch.upstream) {
					setMessage("Force push requires an upstream branch.");
					setError("Force push requires an upstream branch.");
					return;
				}
				request = { action, branch: branch.name, remote };
			} else {
				request = {
					action,
					branch: branch.name,
					remote,
					setUpstream: !branch.upstream,
				};
			}
		} else if (action === "rebase-abort") {
			request = { action };
		} else if (action === "tag-delete") {
			const tag = selectedTag();
			if (!tag) return;
			request = { action, name: tag.name };
		} else if (
			action === "stash-pop" ||
			action === "stash-apply" ||
			action === "stash-drop"
		) {
			const stash = selectedStash();
			if (!stash) return;
			request = { action, index: stash.index };
		} else if (action === "branch-rename") {
			if (!branch) return;
			request = { action, branch: branch.name, name: branch.name };
			body = branch.name;
			editable = true;
		} else if (action === "remote-set-url") {
			const remote = selectedRemote();
			if (!remote) return;
			request = { action, name: remote.name, url: remote.fetchUrl };
			body = remote.fetchUrl;
			editable = true;
		} else if (action === "branch-create") {
			request = { action, name: "" };
			editable = true;
		} else if (action === "push-tag") {
			const tag = selectedTag();
			if (!tag) return;
			const remote =
				remoteList.find((entry) => entry.name === "origin") ?? remoteList[0];
			if (!remote) {
				setMessage("No git remote is configured.");
				setError("No git remote is configured.");
				return;
			}
			request = { action, name: tag.name, remote: remote.name };
		} else if (action === "commit" || action === "commit-all") {
			request = { action, message: "" };
			editable = true;
		} else if (action === "stash") {
			request = { action };
			editable = true;
		} else if (action === "merge" || action === "rebase") {
			if (!branch) return;
			if (branch.current) {
				setMessage("Select a different branch first.");
				setError("Select a different branch first.");
				return;
			}
			request = { action, branch: branch.name };
		}
		if (!request) return;
		await startGitWrite(request, origin, editable, body);
	};
	const previewGitWrite = async () => {
		const request = gitWriteRequest();
		const body = gitWriteBody().trim();
		if (!request) return;
		if (request.action === "tag" && !request.name) {
			setMessage("Tag name is required.");
			return;
		}
		if (
			(request.action === "commit" ||
				request.action === "commit-all" ||
				request.action === "commit-paths" ||
				request.action === "commit-amend" ||
				request.action === "commit-amend-paths") &&
			!body
		) {
			setMessage("Commit message is required.");
			return;
		}
		if (
			request.action === "branch-rename" &&
			(!body || body === request.branch)
		) {
			setMessage("Enter a different branch name.");
			return;
		}
		if (request.action === "remote-set-url" && !body) {
			setMessage("Remote URL is required.");
			return;
		}
		setBusy(true);
		setError(undefined);
		try {
			const outcome = await gitWriteCall();
			if (outcome?.status !== "confirmation-required")
				throw new Error("invalid-response");
			clearMessage();
			setGitWriteDigest(outcome.digest);
			setGitWriteTarget(outcome.intent.target);
			setGitWriteStage("confirm");
			if (!gitWriteNeedsConfirmation(request.action)) {
				setView(gitWriteOrigin());
				await confirmGitWrite();
			}
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const confirmGitWrite = async () => {
		const digest = gitWriteDigest();
		const app = selectedApp();
		const request = gitWriteRequest();
		if (!digest || !app) return;
		setBusy(true);
		setError(undefined);
		try {
			if (request?.action === "push" || request?.action === "push-force")
				pushStartedAt = Date.now();
			const outcome = await gitWriteCall(digest);
			if (!outcome) throw new Error("invalid-response");
			if (outcome.status === "confirmation-required") {
				setGitWriteDigest(outcome.digest);
				setGitWriteTarget(outcome.intent.target);
				setGitWriteStage("confirm");
				setGitPassphraseRequired(false);
				setMessage("The remote-tracking ref moved; review the new lease.");
				return;
			}
			setGitWriteOutcome(outcome);
			setGitWriteStage("completed");
			if (
				outcome.outcome.status === "completed" &&
				(request?.action === "push" || request?.action === "push-force")
			)
				emitPushCompleted({
					appId: app.id,
					repository: app.repository,
					branch: request.branch,
					remote: request.remote,
					startedAt: pushStartedAt || Date.now(),
					session: sessionMode(),
				});
			const action = request?.action;
			if (
				outcome.outcome.status !== "completed" &&
				(outcome.outcome.operation || outcome.outcome.conflicts?.length)
			)
				await openGitConflict();
			const forceOffered =
				outcome.outcome.reason === "push-rejected" &&
				(await maybeOfferForcePush(outcome.outcome, request));
			if (outcome.outcome.reason === "passphrase-required") {
				setGitPassphraseRequired(true);
				setMessage("SSH key passphrase required.");
				setError(undefined);
			} else if (forceOffered) {
				setMessage("Push rejected; review force push.");
				setError(undefined);
			} else if (outcome.outcome.status === "completed") {
				setGitPassphraseRequired(false);
				setMessage(
					action === "commit-paths" || action === "commit-amend-paths"
						? "marked files committed"
						: action === "commit-amend"
							? "commit amended"
							: `${outcome.outcome.action} completed`,
				);
			} else {
				setGitPassphraseRequired(false);
				const text = gitReason(outcome.outcome.reason, outcome.outcome.status);
				setMessage(text);
				setError(text);
			}
			await Promise.all([
				loadBranches(app),
				loadWorktrees(app),
				loadRemotes(app),
			]);
			if (!sessionMode()) void loadGit([app.repository]);
			if (changes()) void refreshChanges();
			if (
				outcome.outcome.status === "completed" &&
				(action === "commit" ||
					action === "commit-all" ||
					action === "commit-paths" ||
					action === "commit-amend" ||
					action === "commit-amend-paths")
			) {
				setGitMarked(new Set<string>());
				void refreshGitHistory(app);
			}
			if (action === "tag" || action === "tag-delete") void refreshTags();
			if (
				action === "stash" ||
				action === "stash-pop" ||
				action === "stash-apply" ||
				action === "stash-drop"
			)
				void refreshStashes();
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const retryPushWithPassphrase = async (
		passphrase: string,
	): Promise<string | undefined> => {
		const app = selectedApp();
		const request = currentGitWriteRequest();
		const digest = gitWriteDigest();
		if (!app || !request || !digest) return undefined;
		if (
			request.action !== "push" &&
			request.action !== "push-force" &&
			request.action !== "push-tag"
		)
			return undefined;
		setBusy(true);
		setError(undefined);
		try {
			setGitWriteRequestId(crypto.randomUUID());
			if (request.action === "push" || request.action === "push-force")
				pushStartedAt = Date.now();
			const outcome = await gitWriteCall(digest, passphrase);
			if (!outcome) return "The service returned an invalid response.";
			if (outcome.status === "confirmation-required") {
				setGitWriteDigest(outcome.digest);
				setGitWriteTarget(outcome.intent.target);
				setGitPassphraseRequired(false);
				return "The remote moved; review the push again.";
			}
			setGitWriteOutcome(outcome);
			setGitWriteStage("completed");
			if (
				outcome.outcome.status === "completed" &&
				(request.action === "push" || request.action === "push-force")
			)
				emitPushCompleted({
					appId: app.id,
					repository: app.repository,
					branch: request.branch,
					remote: request.remote,
					startedAt: pushStartedAt || Date.now(),
					session: sessionMode(),
				});
			if (outcome.outcome.reason === "passphrase-required") {
				setGitPassphraseRequired(true);
				return "Passphrase rejected. Try again.";
			}
			setGitPassphraseRequired(false);
			const forceOffered =
				outcome.outcome.reason === "push-rejected" &&
				(await maybeOfferForcePush(outcome.outcome, request));
			if (forceOffered) {
				setMessage("Push rejected; review force push.");
				setError(undefined);
			} else if (outcome.outcome.status === "completed") {
				setMessage(`${outcome.outcome.action} completed`);
				setError(undefined);
			} else {
				const text = gitReason(outcome.outcome.reason, outcome.outcome.status);
				setMessage(text);
				setError(text);
			}
			await Promise.all([
				loadBranches(app),
				loadWorktrees(app),
				loadRemotes(app),
			]);
			if (!sessionMode()) void loadGit([app.repository]);
			if (changes()) void refreshChanges();
			return undefined;
		} catch (reason) {
			const text = errorMessage(reason);
			setError(text);
			setMessage(text);
			setGitPassphraseRequired(false);
			return undefined;
		} finally {
			setBusy(false);
		}
	};

	const loadChanges = async (app: EnvironmentApp) => {
		setBusy(true);
		setError(undefined);
		try {
			setChanges(await client.gitChanges(app.repository, sessionMode()));
			setChangeIndex(0);
			setDiff(undefined);
			setDiffSide("all");
			setView("changes");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const refreshChanges = async () => {
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			const next = await client.gitChanges(app.repository, sessionMode());
			setChanges(next);
			setChangeIndex((current) =>
				Math.min(current, Math.max(0, next.changes.length - 1)),
			);
			setGitFileIndex((current) =>
				Math.min(
					current,
					Math.max(0, buildGitTree(next.changes, gitCollapsed()).length - 1),
				),
			);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const openSelectedChange = async () => {
		const app = selectedApp();
		const change = selectedChange();
		if (!app || !change) return;
		setBusy(true);
		setError(undefined);
		try {
			setDiff(
				await client.gitDiff(
					app.repository,
					change.path,
					diffSide(),
					sessionMode(),
				),
			);
			setDiffOrigin("changes");
			setView("diff");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const reloadDiff = async () => {
		const app = selectedApp();
		const current = diff();
		if (!app || !current) return;
		setBusy(true);
		setError(undefined);
		try {
			setDiff(
				await client.gitDiff(
					app.repository,
					current.path,
					diffSide(),
					sessionMode(),
				),
			);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const moveChange = (delta: number) => {
		const count = changes()?.changes.length ?? 0;
		if (!count) return;
		setChangeIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};

	const openTargets = (action: string) => {
		const app = selectedApp();
		if (!app) return;
		const targets = targetsFor(app, action);
		if (!targets.length) {
			setMessage(`No ${action} target configured for ${app.id}.`);
			return;
		}
		setTargetAction(action);
		setTargetIndex(0);
		if (targets.length === 1) {
			const target = targets[0];
			if (target) void executeTarget(action, target);
			return;
		}
		setView("targets");
	};

	const refreshOperation = async () => {
		const current = operation();
		if (!current) return;
		setBusy(true);
		setError(undefined);
		try {
			const next = await client.operation(current.id);
			setOperation(next);
			setMessage(`Operation ${next.state}`);
			if (next.state === "issued" && pollingId !== next.id)
				pollOperation(next.id);
			await loadHistory();
			await loadStatus();
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const stop = async () => {
		const app = selectedApp();
		if (
			!app ||
			app.kind === "session" ||
			(sessionMode() && !configuredSelection())
		)
			return;
		setBusy(true);
		setError(undefined);
		try {
			const worktree =
				executionWorktree()?.appId === app.id
					? executionWorktree()?.path
					: undefined;
			const result = await client.stop(
				app.id,
				executionRepository(app),
				worktree,
			);
			setMessage(
				`Stopped ${result.stopped.length} resource${result.stopped.length === 1 ? "" : "s"}; ${result.remaining} remaining`,
			);
			await loadStatus();
			await loadHistory();
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const loadLogs = async (app: EnvironmentApp) => {
		setBusy(true);
		setError(undefined);
		try {
			const worktree =
				executionWorktree()?.appId === app.id
					? executionWorktree()?.path
					: undefined;
			setLogs(
				await client.logs(
					app.id,
					200,
					undefined,
					executionRepository(app),
					worktree,
				),
			);
			setView("logs");
		} catch (reason) {
			const code = errorMessage(reason);
			const text =
				code === "operation-unavailable"
					? `No owned logs or retained output for ${app.id}.`
					: code;
			setError(text);
			setMessage(text);
		} finally {
			setBusy(false);
		}
	};

	const loadTelemetry = async (app: EnvironmentApp) => {
		setBusy(true);
		setError(undefined);
		try {
			const worktree =
				executionWorktree()?.appId === app.id
					? executionWorktree()?.path
					: undefined;
			setTelemetry(
				await client.telemetry(
					app.id,
					undefined,
					executionRepository(app),
					worktree,
				),
			);
			setTraceId(undefined);
			setTraceIndex(0);
			setView("telemetry");
		} catch (reason) {
			const code = errorMessage(reason);
			const text =
				code === "operation-unavailable"
					? `No telemetry captured for ${app.id}.`
					: code;
			setError(text);
			setMessage(text);
		} finally {
			setBusy(false);
		}
	};

	const openTrace = async (id: string) => {
		const app = selectedApp();
		if (!app) return;
		setBusy(true);
		setError(undefined);
		try {
			const worktree =
				executionWorktree()?.appId === app.id
					? executionWorktree()?.path
					: undefined;
			setTelemetry(
				await client.telemetry(app.id, id, executionRepository(app), worktree),
			);
			setTraceId(id);
			setView("telemetry");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const openOperation = (
		next: OperationSummary,
		origin: "detail" | "history",
	) => {
		stopPolling();
		clearMessage();
		setProgress("");
		setOperationOrigin(origin);
		setOperation(next);
		setReceipt(null);
		setView("operation");
		if (next.hasResult || next.state === "issued") {
			void (async () => {
				try {
					const detail = await client.operation(next.id);
					setOperation(detail);
					if (detail.state === "issued") pollOperation(next.id);
				} catch (reason) {
					fail(reason);
				}
			})();
		}
	};

	const loadClusters = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const next = await client.clusters();
			setClusters(next);
			setClusterIndex(0);
			setView("clusters");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveCluster = (delta: number) => {
		const count = clusters().length;
		if (!count) return;
		setClusterIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const setClusterNamespace = (value: string) => {
		setClusterNamespaceValue(value);
	};
	const loadClusterNamespaces = async () => {
		const cluster = selectedCluster();
		if (!cluster) return;
		setClusterNamespaces(undefined);
		setClusterNamespaceIndex(0);
		setClusterNamespaceFocused(false);
		setView("cluster-namespace");
		try {
			const next = await client.clusterNamespaces(cluster.id);
			setClusterNamespaces(next);
			const index = next.namespaces.indexOf("default");
			const selected = Math.max(index, 0);
			setClusterNamespaceIndex(selected);
			if (next.namespaces[selected])
				setClusterNamespaceValue(next.namespaces[selected]);
		} catch (reason) {
			fail(reason);
		}
	};
	const beginClusterNamespace = () => {
		void loadClusterNamespaces();
	};
	const selectClusterNamespace = (index: number) => {
		const namespaces = clusterNamespaces()?.namespaces ?? [];
		if (!namespaces.length) return;
		const next = Math.min(namespaces.length - 1, Math.max(0, index));
		setClusterNamespaceIndex(next);
		const namespace = namespaces[next];
		if (namespace) setClusterNamespaceValue(namespace);
	};
	const moveClusterNamespace = (delta: number) => {
		selectClusterNamespace(clusterNamespaceIndex() + delta);
	};
	const loadClusterResources = async (
		cluster = selectedCluster()?.id,
		namespace = clusterNamespace().trim(),
	) => {
		if (!cluster || !namespace) return;
		setBusy(true);
		setError(undefined);
		try {
			const next = await client.clusterResources(cluster, namespace);
			setClusterResources(next);
			setClusterResourceIndex(0);
			setClusterResourceQueryValue("");
			setClusterResourceFilterFocused(false);
			setClusterNamespaceFocused(false);
			setView("cluster-resources");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveClusterResource = (delta: number) => {
		const count = visibleClusterResources().length;
		if (!count) return;
		setClusterResourceIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const openClusterEvents = async () => {
		const current = clusterResources();
		if (!current) return;
		setBusy(true);
		setError(undefined);
		try {
			setClusterEvents(
				await client.clusterEvents(current.cluster, current.namespace),
			);
			setView("cluster-events");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openClusterDescribe = async (resource = selectedClusterResource()) => {
		const current = clusterResources();
		if (!current || !resource) return;
		setBusy(true);
		setError(undefined);
		try {
			setClusterDescribe(
				await client.clusterDescribe(
					current.cluster,
					current.namespace,
					resource.kind.toLowerCase(),
					resource.name,
				),
			);
			setView("cluster-describe");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const fetchPodLogs = async (
		resource: KubernetesResource,
		container: string | undefined,
		previous: boolean,
		origin: "resources" | "containers",
	) => {
		const current = clusterResources();
		if (!current) return;
		setBusy(true);
		setError(undefined);
		try {
			setClusterPodLogs(
				await client.podLogs(
					current.cluster,
					current.namespace,
					resource.name,
					container,
					200,
					previous,
				),
			);
			setPodLogPrevious(previous);
			setClusterLogOrigin(origin);
			setView("cluster-pod-logs");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openClusterPodLogs = async (resource = selectedClusterResource()) => {
		if (!resource) return;
		if (resource.kind !== "Pod") {
			setMessage("Pod logs are only available for pods.");
			setError("Pod logs are only available for pods.");
			return;
		}
		const containers = resource.containers ?? [];
		if (containers.length > 1) {
			setClusterContainerIndex(0);
			setView("cluster-pod-containers");
			return;
		}
		await fetchPodLogs(resource, containers[0], false, "resources");
	};
	const moveClusterContainer = (delta: number) => {
		const count = selectedClusterResource()?.containers?.length ?? 0;
		if (!count) return;
		setClusterContainerIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const openSelectedPodContainerLogs = async () => {
		const resource = selectedClusterResource();
		const container = selectedPodContainer();
		if (!resource || !container) return;
		await fetchPodLogs(resource, container, false, "containers");
	};
	const togglePodLogPrevious = async () => {
		const current = clusterPodLogs();
		if (!current) return;
		setBusy(true);
		setError(undefined);
		try {
			const next = !current.previous;
			setClusterPodLogs(
				await client.podLogs(
					current.cluster,
					current.namespace,
					current.pod,
					current.container,
					200,
					next,
				),
			);
			setPodLogPrevious(next);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};

	const recordContainerStats = (result: ContainerStatsResult) => {
		const at = Date.now();
		const next = new Map<string, readonly ContainerSample[]>();
		for (const entry of result.containers) {
			const previous = containerHistory().get(entry.container) ?? [];
			next.set(
				entry.container,
				appendContainerSample(previous, sampleContainer(entry, at)),
			);
		}
		setContainerHistory(next);
	};
	const loadContainerStats = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const result = await client.containerStats();
			setContainerStats(result);
			recordContainerStats(result);
			setView("container-stats");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	let statsSampleInFlight = false;
	const refreshContainerStats = async () => {
		if (statsSampleInFlight) return;
		statsSampleInFlight = true;
		try {
			const result = await client.containerStats();
			setContainerStats(result);
			recordContainerStats(result);
			setStale(false);
		} catch {
			/* The next poll or manual refresh retries without disturbing the view. */
			setStale(true);
		} finally {
			statsSampleInFlight = false;
		}
	};
	const loadProviders = async () => {
		setBusy(true);
		clearMessage();
		try {
			const next = await client.providers();
			setProviders(next);
			setProviderIndex(0);
			setProviderFilter("");
			setProviderDirect(false);
			setView("providers");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveProvider = (delta: number) => {
		const count = visibleProviders().length;
		if (!count) return;
		setProviderIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const setProviderFilter = (value: string) => {
		setProviderFilterValue(value);
		setProviderIndex(0);
		setProviderItemIndex(0);
	};
	const clearProviderFilter = () => {
		setProviderFilterValue("");
		setProviderItemIndex(0);
	};
	const beginProviderRepos = () => {
		const provider = selectedProvider();
		if (!provider) return;
		setProviderRepoQueryValue("");
		setProviderRepos([]);
		setProviderRepoIndex(0);
		setProviderRepo(undefined);
		setProviderDirect(false);
		setProviderRepoSearchFocused(false);
		setView("provider-repos");
		setMessage("Press / to search repositories.");
	};
	const searchProviderRepos = async () => {
		const provider = selectedProvider();
		const query = providerRepoQuery().trim();
		if (!provider || !query) return;
		setBusy(true);
		setError(undefined);
		try {
			const next = await client.providerRepositories(provider.name, query);
			setProviderRepos(next);
			setProviderRepoIndex(0);
			setProviderRepoSearchFocused(false);
			setView("provider-repos");
			setMessage(`${next.length} repositories`);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const moveProviderRepo = (delta: number) => {
		const count = providerRepos().length;
		if (!count) return;
		setProviderRepoIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
	};
	const selectProviderMatch = async (
		match: ProviderRepositoryMatch,
		kind: "changes" | "issues",
		label: string,
	) => {
		let list = providers();
		if (!list.length) {
			list = await client.providers();
			setProviders(list);
		}
		const index = list.findIndex(
			(provider) => provider.name === match.provider,
		);
		if (index < 0) {
			setMessage(`Provider ${match.provider} is not configured.`);
			return;
		}
		clearProviderFilter();
		setProviderIndex(index);
		setProviderState("open");
		const repository: ProviderRepository = {
			reference: match.reference,
			name: match.reference.split("/").at(-1) ?? match.reference,
			description: "",
			url: match.url,
		};
		setProviderRepo(repository);
		setProviderRepos([repository]);
		setProviderRepoIndex(0);
		setProviderDirect(true);
		if (kind === "changes") {
			setProviderChanges(
				await client.providerChanges(match.provider, match.reference, "open"),
			);
			setView("provider-changes");
		} else {
			setProviderIssues(
				await client.providerIssues(match.provider, match.reference, "open"),
			);
			setView("provider-issues");
		}
		setProviderItemIndex(0);
		setMessage(`${label} → ${match.provider} · ${match.reference}`);
	};
	const openAppProvider = async (kind: "changes" | "issues") => {
		const app = filteredApps()[selectedIndex()] ?? selectedApp();
		if (!app) return;
		setBusy(true);
		clearMessage();
		try {
			const matches = await client.providerRepository(app.repository);
			const match = matches[0];
			if (!match) {
				setMessage(`No configured provider matches ${app.id}'s git remotes.`);
				return;
			}
			await selectProviderMatch(match, kind, app.id);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const loadSessionProvider = async (
		directory: string,
		kind: "changes" | "issues",
	) => {
		setBusy(true);
		clearMessage();
		try {
			const matches = await client.providerRepository(directory, true);
			const match = matches[0];
			if (!match) {
				setView("table");
				setMessage("No configured provider matches this repository's remotes.");
				return;
			}
			await selectProviderMatch(match, kind, basename(directory) || directory);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderRepo = async (
		repository = selectedProviderRepository(),
	) => {
		const provider = selectedProvider();
		if (!provider || !repository) return;
		setProviderRepo(repository);
		setProviderDirect(false);
		setProviderState("open");
		await loadProviderChanges("open");
	};
	const loadProviderChanges = async (
		state: "open" | "closed" | "all" = providerState(),
	) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderChanges(
				await client.providerChanges(
					provider.name,
					repository.reference,
					state,
				),
			);
			setProviderChangeDetail(undefined);
			setProviderState(state);
			setProviderItemIndex(0);
			clearProviderFilter();
			setView("provider-changes");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const loadProviderIssues = async (
		state: "open" | "closed" | "all" = providerState(),
	) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderIssues(
				await client.providerIssues(provider.name, repository.reference, state),
			);
			setProviderIssueDetail(undefined);
			setProviderState(state);
			setProviderItemIndex(0);
			clearProviderFilter();
			setView("provider-issues");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const loadProviderPipelines = async () => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderPipelines(
				await client.providerPipelines(provider.name, repository.reference),
			);
			setProviderItemIndex(0);
			clearProviderFilter();
			setView("provider-pipelines");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderJobs = async (pipeline = selectedProviderPipeline()) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository || !pipeline) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderPipeline(pipeline);
			setProviderJobs(
				await client.providerJobs(
					provider.name,
					repository.reference,
					pipeline.id,
				),
			);
			setProviderItemIndex(0);
			clearProviderFilter();
			setView("provider-jobs");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const cycleProviderState = () => {
		const next =
			providerState() === "open"
				? "closed"
				: providerState() === "closed"
					? "all"
					: "open";
		if (view() === "provider-changes") void loadProviderChanges(next);
		else if (view() === "provider-issues") void loadProviderIssues(next);
		else setProviderState(next);
	};
	const moveProviderItem = (delta: number) => {
		const count =
			view() === "provider-changes"
				? visibleProviderChanges().length
				: view() === "provider-issues"
					? visibleProviderIssues().length
					: view() === "provider-pipelines"
						? visibleProviderPipelines().length
						: view() === "provider-jobs"
							? visibleProviderJobs().length
							: view() === "provider-change-files"
								? (providerFiles()?.files.length ?? 0)
								: view() === "provider-change-discussions"
									? providerDiscussions().length
									: view() === "provider-versions"
										? providerVersions().length
										: view() === "provider-issue-comments"
											? providerIssueComments().length
											: 0;
		if (!count) return;
		setProviderItemIndex((current) =>
			Math.min(count - 1, Math.max(0, current + delta)),
		);
		if (view() === "provider-changes") setProviderChangeDetail(undefined);
		if (view() === "provider-issues") setProviderIssueDetail(undefined);
	};
	const openProviderChange = async (change = selectedProviderChange()) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository || !change) return;
		setBusy(true);
		setError(undefined);
		try {
			const detail = await client.providerChange(
				provider.name,
				repository.reference,
				change.number,
			);
			if (!detail) throw new Error("provider-invalid");
			setProviderChangeDetail(detail);
			setView("provider-change");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderIssue = async (issue = selectedProviderIssue()) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository || !issue) return;
		setBusy(true);
		setError(undefined);
		try {
			const detail = await client.providerIssue(
				provider.name,
				repository.reference,
				issue.number,
			);
			if (!detail) throw new Error("provider-invalid");
			setProviderIssueDetail(detail);
			setView("provider-issue");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderIssueComments = async () => {
		const provider = selectedProvider();
		const repository = providerRepo();
		const issue = providerIssueDetail() ?? selectedProviderIssue();
		if (!provider || !repository || !issue) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderIssueComments(
				await client.providerIssueComments(
					provider.name,
					repository.reference,
					issue.number,
				),
			);
			setProviderItemIndex(0);
			setView("provider-issue-comments");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderVersions = async () => {
		const provider = selectedProvider();
		const repository = providerRepo();
		const change = providerChangeDetail() ?? selectedProviderChange();
		if (!provider || !repository || !change) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderVersions(
				await client.providerChangeVersions(
					provider.name,
					repository.reference,
					change.number,
				),
			);
			setProviderItemIndex(0);
			setView("provider-versions");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderChangeFiles = async () => {
		const provider = selectedProvider();
		const repository = providerRepo();
		const change = providerChangeDetail() ?? selectedProviderChange();
		if (!provider || !repository || !change) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderFiles(
				await client.providerChangeFiles(
					provider.name,
					repository.reference,
					change.number,
				),
			);
			setProviderItemIndex(0);
			clearProviderFilter();
			setView("provider-change-files");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderDiscussions = async () => {
		const provider = selectedProvider();
		const repository = providerRepo();
		const change = providerChangeDetail() ?? selectedProviderChange();
		if (!provider || !repository || !change) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderDiscussions(
				await client.providerDiscussions(
					provider.name,
					repository.reference,
					change.number,
				),
			);
			setProviderItemIndex(0);
			setView("provider-change-discussions");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openProviderFile = (file = selectedProviderFile()) => {
		if (!file) return;
		setProviderFile(file);
		setView("provider-file");
	};
	const openProviderJobLogs = async (job = selectedProviderJob()) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		if (!provider || !repository || !job) return;
		setBusy(true);
		setError(undefined);
		try {
			setProviderJobLogs(
				await client.providerJobLogs(
					provider.name,
					repository.reference,
					job.id,
				),
			);
			setProviderLogJob(job.id);
			setView("provider-job-logs");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const providerWriteCall = async (confirm?: string) => {
		const provider = selectedProvider();
		const repository = providerRepo();
		const action = providerWriteAction();
		if (!provider || !repository || !action) return undefined;
		const requestId = providerWriteRequestId();
		if (action === "comment-change" || action === "comment-issue") {
			const change = providerChangeDetail();
			const issue = providerIssueDetail();
			const number =
				action === "comment-change" ? change?.number : issue?.number;
			if (!number) return undefined;
			return action === "comment-change"
				? await client.providerCommentChange(
						provider.name,
						repository.reference,
						number,
						providerWriteBody(),
						requestId,
						confirm,
					)
				: await client.providerCommentIssue(
						provider.name,
						repository.reference,
						number,
						providerWriteBody(),
						requestId,
						confirm,
					);
		}
		const writeScope = providerWriteOrigin().includes("issue")
			? ("issue" as const)
			: ("change" as const);
		const writeNumber = () =>
			writeScope === "issue"
				? (providerIssueDetail()?.number ?? selectedProviderIssue()?.number)
				: (providerChangeDetail()?.number ?? selectedProviderChange()?.number);
		const writeList = () =>
			providerWriteBody()
				.split(",")
				.map((value) => value.trim())
				.filter(Boolean);
		if (action === "unapprove-change") {
			const change = providerChangeDetail();
			if (!change?.number || !change.headSha) return undefined;
			return await client.providerUnapproveChange(
				provider.name,
				repository.reference,
				change.number,
				change.headSha,
				requestId,
				confirm,
			);
		}
		if (action === "reply-discussion") {
			const number = writeNumber();
			const discussion = selectedProviderDiscussion();
			const discussionId = discussion?.threadId ?? discussion?.id;
			if (!number || !discussionId) return undefined;
			return await client.providerReplyDiscussion(
				provider.name,
				repository.reference,
				number,
				writeScope,
				discussionId,
				providerWriteBody(),
				requestId,
				confirm,
			);
		}
		if (action === "set-discussion-resolved") {
			const number = writeNumber();
			const discussion = selectedProviderDiscussion();
			const discussionId = discussion?.threadId ?? discussion?.id;
			if (!number || !discussionId) return undefined;
			return await client.providerSetDiscussionResolved(
				provider.name,
				repository.reference,
				number,
				discussionId,
				!discussion.resolved,
				requestId,
				confirm,
			);
		}
		if (action === "add-labels" || action === "set-assignees") {
			const number = writeNumber();
			if (!number) return undefined;
			return action === "add-labels"
				? await client.providerAddLabels(
						provider.name,
						repository.reference,
						number,
						writeScope,
						writeList(),
						requestId,
						confirm,
					)
				: await client.providerSetAssignees(
						provider.name,
						repository.reference,
						number,
						writeScope,
						writeList(),
						requestId,
						confirm,
					);
		}
		if (action === "retry-job") {
			const job = selectedProviderJob()?.id;
			if (!job) return undefined;
			return await client.providerRetryJob(
				provider.name,
				repository.reference,
				job,
				requestId,
				confirm,
			);
		}
		if (action === "approve-change" || action === "merge-change") {
			const change = providerChangeDetail();
			if (!change?.number || !change.headSha) return undefined;
			return action === "approve-change"
				? await client.providerApproveChange(
						provider.name,
						repository.reference,
						change.number,
						change.headSha,
						requestId,
						confirm,
					)
				: await client.providerMergeChange(
						provider.name,
						repository.reference,
						change.number,
						change.headSha,
						providerMergeMethod(),
						requestId,
						confirm,
					);
		}
		if (action === "set-issue-state") {
			const issue = providerIssueDetail() ?? selectedProviderIssue();
			if (!issue) return undefined;
			return await client.providerSetIssueState(
				provider.name,
				repository.reference,
				issue.number,
				issue.state === "closed" ? "open" : "closed",
				requestId,
				confirm,
			);
		}
		if (action === "rebase-change") {
			const change = providerChangeDetail();
			if (!change?.number) return undefined;
			return await client.providerRebaseChange(
				provider.name,
				repository.reference,
				change.number,
				requestId,
				confirm,
			);
		}
		const pipeline = providerPipeline()?.id ?? selectedProviderPipeline()?.id;
		if (!pipeline) return undefined;
		return action === "retry-pipeline"
			? await client.providerRetryPipeline(
					provider.name,
					repository.reference,
					pipeline,
					requestId,
					confirm,
				)
			: await client.providerCancelPipeline(
					provider.name,
					repository.reference,
					pipeline,
					requestId,
					confirm,
				);
	};
	const mergeMethods = ["merge", "squash", "rebase"] as const;
	const beginProviderMerge = () => {
		const provider = selectedProvider();
		if (!provider) return;
		if (provider.type !== "github") {
			setProviderMergeMethod("merge");
			void beginProviderWrite("merge-change", "provider-change");
			return;
		}
		setProviderMergeIndex(0);
		setView("provider-merge");
	};
	const selectProviderMerge = (index: number) => {
		setProviderMergeIndex(
			Math.min(mergeMethods.length - 1, Math.max(0, index)),
		);
	};
	const moveProviderMerge = (delta: number) => {
		selectProviderMerge(providerMergeIndex() + delta);
	};
	const chooseProviderMerge = async () => {
		const method = mergeMethods[providerMergeIndex()] ?? "merge";
		setProviderMergeMethod(method);
		await beginProviderWrite("merge-change", "provider-change");
	};

	const beginProviderWrite = async (
		action: ProviderWriteAction,
		origin: EnvironmentView,
	) => {
		if (!selectedProvider() || !providerRepo()) return;
		clearMessage();
		setProviderWriteAction(action);
		setProviderWriteOrigin(origin);
		setProviderWriteBody("");
		setProviderWriteRequestId(crypto.randomUUID());
		setProviderWriteDigest(undefined);
		setProviderWriteTarget(undefined);
		setProviderWriteReceipt(undefined);
		const needsBody =
			action === "comment-change" ||
			action === "comment-issue" ||
			action === "reply-discussion" ||
			action === "add-labels" ||
			action === "set-assignees";
		setProviderWriteStage(needsBody ? "edit" : "confirm");
		setView("provider-write");
		if (needsBody) return;
		if (
			(action === "approve-change" ||
				action === "merge-change" ||
				action === "unapprove-change") &&
			!providerChangeDetail()?.headSha
		) {
			fail("provider-head-changed");
			return;
		}
		await previewProviderWrite();
	};
	const previewProviderWrite = async () => {
		const action = providerWriteAction();
		if (
			(action === "comment-change" ||
				action === "comment-issue" ||
				action === "reply-discussion") &&
			!providerWriteBody().trim()
		) {
			setMessage("Comment body is required.");
			return;
		}
		if (
			(action === "add-labels" || action === "set-assignees") &&
			providerWriteBody()
				.split(",")
				.map((value) => value.trim())
				.filter(Boolean).length === 0
		) {
			setMessage("At least one comma-separated value is required.");
			return;
		}
		setBusy(true);
		setError(undefined);
		try {
			const outcome = await providerWriteCall();
			if (!outcome) throw new Error("provider-invalid");
			if (outcome.status !== "confirmation-required")
				throw new Error("provider-invalid");
			clearMessage();
			setProviderWriteDigest(outcome.digest);
			setProviderWriteTarget(outcome.intent.target);
			setProviderWriteStage("confirm");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const confirmProviderWrite = async () => {
		const digest = providerWriteDigest();
		if (!digest) return;
		setBusy(true);
		setError(undefined);
		try {
			const outcome = await providerWriteCall(digest);
			if (!outcome || outcome.status === "confirmation-required")
				throw new Error("provider-write-unavailable");
			setProviderWriteReceipt(outcome.receipt);
			setProviderWriteStage("completed");
			if (outcome.receipt.action === "set-discussion-resolved") {
				const discussion = selectedProviderDiscussion();
				if (discussion) {
					const resolved = !discussion.resolved;
					setProviderDiscussions(
						providerDiscussions().map((entry) =>
							entry.id === discussion.id ? { ...entry, resolved } : entry,
						),
					);
				}
			}
			setMessage(`${outcome.receipt.action} ${outcome.receipt.state}`);
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const loadProviderWrites = async () => {
		setBusy(true);
		setError(undefined);
		try {
			setProviderWrites(await client.providerWrites(selectedProvider()?.name));
			setView("provider-writes");
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const openSelectedProviderRepo = () => {
		if (providerRepoSearchFocused()) void searchProviderRepos();
		else void openProviderRepo();
	};

	const configRecord = (value: string) => {
		if (!value.trim()) return {};
		const result: Record<string, string> = {};
		for (const entry of value.split(",")) {
			const item = entry.trim();
			if (!item) continue;
			const index = item.indexOf("=");
			if (index <= 0) return undefined;
			const key = item.slice(0, index).trim();
			if (!key) return undefined;
			result[key] = item.slice(index + 1).trim();
		}
		return result;
	};
	const configPrerequisiteList = (value: string) => {
		if (!value.trim()) return [];
		const result: { app: string; target: string }[] = [];
		for (const entry of value.split(",")) {
			const item = entry.trim();
			if (!item) continue;
			const [app = "", target = "", extra] = item.split("/");
			if (!app || !target || extra !== undefined) return undefined;
			result.push({ app: app.trim(), target: target.trim() });
		}
		return result;
	};
	const configFieldCount = () => {
		const action = configAction();
		if (action === "app-create") return configProviderMode() ? 5 : 6;
		if (action === "app-edit") return 5;
		if (action === "target-duplicate") return 2;
		if (action === "target-shell") return 8;
		if (action === "target-edit")
			return configSource()?.runtime === "shell" ||
				configSource()?.runtime === "systemshell"
				? 10
				: 6;
		return 0;
	};
	const cycleConfigField = () => {
		const count = configFieldCount();
		if (count) setConfigField((current) => (current + 1) % count);
	};
	const beginAppCreate = () => {
		const revision = ++configDiscovery;
		setConfigCanProvision(false);
		setConfigProviderMode(false);
		setConfigProvider("");
		setConfigProviderOptions([]);
		setConfigRemote("");
		setConfigBranch("");
		setConfigMatches([]);
		setConfigBranches([]);
		setConfigSelection(0);
		setConfigAction("app-create");
		setConfigStage("edit");
		setConfigOrigin("table");
		setConfigField(0);
		setConfigId("");
		setConfigKind("app");
		setConfigRepository(
			(sessionMode() ? configuredSelection()?.repository : repositories()[0]) ??
				"",
		);
		setConfigDefaultsBuild("");
		setConfigDefaultsTest("");
		setConfigDefaultsRun("");
		setConfigEndpointsExposed(false);
		setConfigEndpointServicesExposed(false);
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
		void Promise.resolve()
			.then(() => client.configRevision())
			.then((result) => {
				if (configDiscovery === revision && view() === "config-write")
					setConfigCanProvision(result.provisioning === true);
			})
			.catch(() => {
				/* Local creation remains available if policy discovery is unavailable. */
			});
	};
	const toggleConfigProvider = async () => {
		if (!configCanProvision() || busy()) return;
		setConfigProviderMode(!configProviderMode());
		setConfigField(2);
		if (!configProviderMode()) return;
		if (configKind() === "infrastructure") setConfigKind("app");
		setBusy(true);
		clearMessage();
		const revision = ++configDiscovery;
		try {
			const configured = await client.providers();
			if (configDiscovery !== revision || view() !== "config-write") return;
			setConfigProviderOptions(configured.map((entry) => entry.name));
			if (!configProvider()) setConfigProvider(configured[0]?.name ?? "");
			if (!configured.length) setMessage("No repository providers configured.");
		} catch (reason) {
			if (configDiscovery === revision && view() === "config-write")
				fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const editConfigSource = (
		field: "provider" | "repository",
		value: string,
	) => {
		if (field === "provider") setConfigProvider(value);
		else setConfigRemote(value);
		setConfigMatches([]);
		setConfigBranches([]);
		setConfigBranch("");
		setConfigSelection(0);
		configDiscovery++;
	};
	const moveConfigChoice = (direction: number) => {
		if (configField() === 2) {
			const choices = configProviderOptions();
			if (!choices.length) return;
			const current = choices.indexOf(configProvider());
			const next =
				choices[
					current === -1
						? 0
						: (current + direction + choices.length) % choices.length
				];
			if (next) editConfigSource("provider", next);
			return;
		}
		const choices = configField() === 3 ? configMatches() : configBranches();
		if (!choices.length) return;
		setConfigSelection(
			(current) => (current + direction + choices.length) % choices.length,
		);
		if (configField() === 4) setConfigBranch(choices[configSelection()] ?? "");
	};
	const discoverConfigRemote = async () => {
		const provider = configProvider().trim();
		const repository =
			configMatches()[configSelection()] ?? configRemote().trim();
		const revision = ++configDiscovery;
		setBusy(true);
		try {
			if (!configProviderOptions().includes(provider))
				throw new Error("provider-not-configured");
			if (!repository.includes("/")) {
				const results = await client.providerRepositories(provider, repository);
				if (configDiscovery !== revision || view() !== "config-write") return;
				setConfigMatches(results.map((result) => result.reference));
				setConfigSelection(0);
				setMessage(
					results.length
						? "Choose a repository with Up/Down, then press Enter."
						: "No matching repositories.",
				);
				return;
			}
			const source = await client.providerCheckoutSource(provider, repository);
			if (configDiscovery !== revision || view() !== "config-write") return;
			setConfigRemote(source.reference);
			setConfigMatches([]);
			setConfigBranches(source.branches);
			setConfigBranch(source.defaultBranch);
			setConfigSelection(0);
			setConfigField(4);
		} catch (reason) {
			if (configDiscovery === revision) fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const beginAppEdit = () => {
		const app = configuredSelection();
		if (!app) return;
		setConfigAction("app-edit");
		setConfigStage("edit");
		setConfigOrigin("detail");
		setConfigField(0);
		setConfigId(app.id);
		setConfigKind(
			app.kind === "library" || app.kind === "infrastructure"
				? app.kind
				: "app",
		);
		setConfigRepository(app.repository);
		setConfigDefaultsBuild(app.defaults.build ?? "");
		setConfigDefaultsTest(app.defaults.test ?? "");
		setConfigDefaultsRun(app.defaults.run ?? "");
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
	};
	const beginAppDelete = () => {
		const app = configuredSelection();
		if (!app) return;
		setConfigAction("app-delete");
		setConfigStage("confirm");
		setConfigOrigin("table");
		setConfigField(0);
		setConfigId(app.id);
		setConfigDeleteTargets(false);
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
		void previewConfigWrite();
	};
	const beginTargetDuplicate = () => {
		const app = configuredSelection();
		const target = selectedTarget();
		if (!app || !target) return;
		setConfigAction("target-duplicate");
		setConfigStage("edit");
		setConfigOrigin("targets");
		setConfigField(0);
		setConfigId(`${target.id}-copy`);
		setConfigProfile(target.profile ?? "");
		setConfigSource({
			app: app.id,
			target: target.id,
			runtime: target.runtime,
		});
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
	};
	const beginTargetShellCreate = () => {
		const app = configuredSelection();
		if (!app) return;
		setConfigAction("target-shell");
		setConfigStage("edit");
		setConfigOrigin("targets");
		setConfigField(0);
		setConfigId("");
		setConfigProfile("");
		setConfigTargetAction("build");
		setConfigCommand("");
		setConfigTimeout("");
		setConfigEnvironment("");
		setConfigSecretRefs("");
		setConfigReadyText("");
		setConfigEndpointsExposed(false);
		setConfigEndpointServicesExposed(false);
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
	};
	const beginTargetEdit = () => {
		const app = configuredSelection();
		const target = selectedTarget();
		if (!app || !target) return;
		setConfigAction("target-edit");
		setConfigStage("edit");
		setConfigOrigin("targets");
		setConfigField(0);
		setConfigId(target.id);
		setConfigProfile(target.profile ?? "");
		setConfigTargetAction(target.action);
		setConfigCommand("");
		setConfigTimeout("");
		setConfigEnvironment("");
		setConfigSecretRefs("");
		setConfigReadyText("");
		setConfigEndpoints(
			Object.entries(target.endpoints)
				.map(([key, value]) => `${key}=${value}`)
				.join(", "),
		);
		setConfigEndpointsExposed(Object.keys(target.endpoints).length > 0);
		setConfigEndpointServices(
			Object.entries(target.endpointServices)
				.map(([key, value]) => `${key}=${value}`)
				.join(", "),
		);
		setConfigEndpointServicesExposed(
			Object.keys(target.endpointServices).length > 0,
		);
		setConfigPrerequisites(
			target.prerequisites
				.map((entry) => `${entry.app}/${entry.target}`)
				.join(", "),
		);
		setConfigSource({
			app: app.id,
			target: target.id,
			runtime: target.runtime,
		});
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
	};
	const beginTargetDelete = () => {
		const app = configuredSelection();
		const target = selectedTarget();
		if (!app || !target) return;
		setConfigAction("target-delete");
		setConfigStage("confirm");
		setConfigOrigin("targets");
		setConfigField(0);
		setConfigId(target.id);
		setConfigSource({
			app: app.id,
			target: target.id,
			runtime: target.runtime,
		});
		setConfigPreview(undefined);
		setConfigResult(undefined);
		setView("config-write");
		void previewConfigWrite();
	};
	const configMutationCall = async (
		expectedDigest?: string,
		confirm?: string,
	) => {
		const action = configAction();
		if (sessionMode() && action !== "app-create" && !configuredSelection())
			return undefined;
		const kind = configKind() as "app" | "library" | "infrastructure";
		const repository = configRepository().trim();
		const id = configId().trim();
		const profile = configProfile().trim();
		const targetAction = configTargetAction() as "build" | "test" | "run";
		const command = configCommand();
		const timeout = Number(configTimeout());
		const timeoutSec =
			configTimeout().trim() && Number.isFinite(timeout) && timeout > 0
				? Math.floor(timeout)
				: undefined;
		const source = configSource();
		const defaults = {
			...(configDefaultsBuild().trim()
				? { build: configDefaultsBuild().trim() }
				: {}),
			...(configDefaultsTest().trim()
				? { test: configDefaultsTest().trim() }
				: {}),
			...(configDefaultsRun().trim()
				? { run: configDefaultsRun().trim() }
				: {}),
		};
		if (action === "app-create" && configProviderMode()) {
			if (
				(kind !== "app" && kind !== "library") ||
				!configBranches().includes(configBranch())
			)
				throw new Error("Select an app or library and an available branch.");
			return await client.appProvision({
				id,
				kind,
				provider: configProvider().trim(),
				repository: configRemote().trim(),
				branch: configBranch(),
				expectedDigest,
				confirm,
			});
		}
		if (action === "app-create")
			return await client.appCreate(
				{
					id,
					kind,
					repository,
					...(Object.keys(defaults).length ? { defaults } : {}),
				},
				expectedDigest,
				confirm,
			);
		if (action === "app-edit")
			return await client.appUpdate(
				{ id, kind, repository, defaults },
				expectedDigest,
				confirm,
			);
		if (action === "app-delete")
			return await client.appDelete(
				{ id, deleteTargets: configDeleteTargets() },
				expectedDigest,
				confirm,
			);
		if (action === "target-duplicate") {
			if (!source) return undefined;
			return await client.targetDuplicate(
				{
					app: source.app,
					sourceApp: source.app,
					sourceTarget: source.target,
					id,
					...(profile ? { profile } : {}),
				},
				expectedDigest,
				confirm,
			);
		}
		const environment = configRecord(configEnvironment());
		const secretRefs = configRecord(configSecretRefs());
		if (environment === undefined || secretRefs === undefined) return undefined;
		if (action === "target-shell") {
			const app = selectedApp();
			if (!app) return undefined;
			return await client.targetShellCreate(
				{
					app: app.id,
					id,
					action: targetAction,
					command,
					...(profile ? { profile } : {}),
					...(timeoutSec ? { timeoutSec } : {}),
					...(Object.keys(environment).length ? { environment } : {}),
					...(Object.keys(secretRefs).length ? { secretRefs } : {}),
					...(configReadyText().trim()
						? { readyText: configReadyText().trim() }
						: {}),
				},
				expectedDigest,
				confirm,
			);
		}
		if (!source) return undefined;
		if (action === "target-edit") {
			const endpoints = configRecord(configEndpoints());
			const endpointServices = configRecord(configEndpointServices());
			const prerequisites = configPrerequisiteList(configPrerequisites());
			if (
				endpoints === undefined ||
				endpointServices === undefined ||
				prerequisites === undefined
			)
				return undefined;
			const shell =
				source.runtime === "shell" || source.runtime === "systemshell";
			return await client.targetUpdate(
				{
					app: source.app,
					id: source.target,
					profile: profile || null,
					action: targetAction,
					...(command.trim() ? { command } : {}),
					...(timeoutSec ? { timeoutSec } : {}),
					...(shell && Object.keys(environment).length ? { environment } : {}),
					...(shell && Object.keys(secretRefs).length ? { secretRefs } : {}),
					...(targetAction === "run" && configReadyText().trim()
						? { readyText: configReadyText().trim() }
						: targetAction !== "run"
							? { readyText: null }
							: {}),
					...(configEndpoints().trim() || configEndpointsExposed()
						? { endpoints }
						: {}),
					...(configEndpointServices().trim() || configEndpointServicesExposed()
						? { endpointServices }
						: {}),
					prerequisites,
				},
				expectedDigest,
				confirm,
			);
		}
		return await client.targetDelete(
			{ app: source.app, id: source.target },
			expectedDigest,
			confirm,
		);
	};
	const previewConfigWrite = async () => {
		if (busy()) return;
		if (configAction() === "app-create" && configProviderMode()) {
			clearMessage();
			if (configField() < 3) return cycleConfigField();
			if (configField() === 3) return await discoverConfigRemote();
		}
		setBusy(true);
		clearMessage();
		try {
			const result = await configMutationCall();
			if (!result) throw new Error("config-invalid");
			if (result.status === "confirmation-required") {
				setConfigPreview(result);
				setConfigStage("confirm");
			} else {
				setConfigResult(result);
				setConfigStage("completed");
			}
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const confirmConfigWrite = async () => {
		if (busy()) return;
		const preview = configPreview();
		if (!preview) return;
		setBusy(true);
		clearMessage();
		try {
			const result = await configMutationCall(
				preview.expectedDigest,
				preview.confirm,
			);
			if (!result) throw new Error("config-invalid");
			if (result.status === "confirmation-required") {
				setConfigPreview(result);
				setConfigStage("confirm");
			} else {
				setConfigResult(result);
				setConfigStage("completed");
				setMessage(result.summary);
				void load();
			}
		} catch (reason) {
			fail(reason);
		} finally {
			setBusy(false);
		}
	};
	const toggleConfigDeleteTargets = () =>
		setConfigDeleteTargets((current) => !current);

	const openSelected = () => {
		if (view() === "table") {
			const app = filteredApps()[selectedIndex()];
			if (app) openApp(app);
			return;
		}
		if (view() === "targets") {
			const target = selectedTarget();
			if (target) void executeTarget(targetAction(), target);
			return;
		}
		if (view() === "history") {
			const next = selectedOperation();
			if (next) openOperation(next, "history");
			return;
		}
		if (view() === "telemetry") {
			const trace = selectedTrace();
			if (trace) void openTrace(trace.traceId);
		}
	};

	const back = () => {
		if (view() === "git-cherry-pick" || view() === "git-compare") {
			clearCherryPick();
			setView("git");
			return true;
		}
		if (view() === "git-conflict") return true;
		if (view() === "table") return false;
		if (view() === "detail") {
			setView("table");
			return true;
		}
		if (view() === "targets" || view() === "logs" || view() === "telemetry") {
			setView("detail");
			return true;
		}
		if (view() === "changes") {
			setView(sessionMode() ? "git" : "detail");
			return true;
		}
		if (view() === "diff") {
			setView(diffOrigin() === "git" ? "git" : "changes");
			return true;
		}
		if (view() === "git") {
			setView("detail");
			return true;
		}
		if (view() === "git-write") {
			setView(gitWriteOrigin());
			return true;
		}
		if (view() === "tag-add") {
			setView(tagOrigin());
			return true;
		}
		if (view() === "git-push-remote") {
			setView(gitPushOrigin());
			return true;
		}
		if (view() === "git-commit-file") {
			setView("git-commit");
			return true;
		}
		if (view() === "git-commit") {
			setView(commitOrigin() === "git" ? "git" : "git-log");
			return true;
		}
		if (view() === "git-log" || view() === "tags" || view() === "stashes") {
			setView("git");
			return true;
		}
		if (view() === "worktrees") {
			setView("git");
			return true;
		}
		if (view() === "worktree-add") {
			setView("worktrees");
			return true;
		}
		if (view() === "remotes") {
			setView("git");
			return true;
		}
		if (view() === "remote-add") {
			setView("remotes");
			return true;
		}
		if (view() === "container-stats") {
			setView("detail");
			return true;
		}
		if (view() === "config-write") {
			if (configProviderMode() && configStage() === "confirm" && busy())
				return true;
			configDiscovery++;
			setView(configOrigin());
			return true;
		}
		if (view() === "clusters") {
			setView("table");
			return true;
		}
		if (view() === "cluster-namespace") {
			setClusterNamespaceFocused(false);
			setView("clusters");
			return true;
		}
		if (view() === "cluster-resources") {
			setView("clusters");
			return true;
		}
		if (view() === "cluster-pod-containers") {
			setView("cluster-resources");
			return true;
		}
		if (view() === "cluster-pod-logs") {
			setView(
				clusterLogOrigin() === "containers"
					? "cluster-pod-containers"
					: "cluster-resources",
			);
			return true;
		}
		if (view() === "cluster-events" || view() === "cluster-describe") {
			setView("cluster-resources");
			return true;
		}
		if (view() === "providers") {
			setView("table");
			return true;
		}
		if (view() === "provider-repos") {
			setView("providers");
			return true;
		}
		if (view() === "provider-changes" || view() === "provider-issues") {
			setView(providerDirect() ? "table" : "provider-repos");
			return true;
		}
		if (view() === "provider-pipelines") {
			setView("provider-repos");
			return true;
		}
		if (view() === "provider-jobs") {
			setView("provider-pipelines");
			return true;
		}
		if (view() === "provider-change") {
			setView("provider-changes");
			return true;
		}
		if (view() === "provider-change-files") {
			setView("provider-change");
			return true;
		}
		if (view() === "provider-file") {
			setView("provider-change-files");
			return true;
		}
		if (view() === "provider-change-discussions") {
			setView("provider-change");
			return true;
		}
		if (view() === "provider-versions") {
			setView("provider-change");
			return true;
		}
		if (view() === "provider-issue") {
			setView("provider-issues");
			return true;
		}
		if (view() === "provider-issue-comments") {
			setView("provider-issue");
			return true;
		}
		if (view() === "provider-job-logs") {
			setView("provider-jobs");
			return true;
		}
		if (view() === "provider-merge") {
			setView("provider-change");
			return true;
		}
		if (view() === "provider-write") {
			setView(providerWriteOrigin());
			return true;
		}
		if (view() === "provider-writes") {
			setView("providers");
			return true;
		}
		if (view() === "operation") {
			stopPolling();
			setView(operationOrigin() === "history" ? "history" : "detail");
			return true;
		}
		if (view() === "history" || view() === "services") {
			setTab("applications");
			setView("table");
			return true;
		}
		return false;
	};

	const refresh = async () => {
		if (view() === "clusters") {
			await loadClusters();
			return;
		}
		if (view() === "cluster-resources") {
			const current = clusterResources();
			if (current)
				await loadClusterResources(current.cluster, current.namespace);
			return;
		}
		if (view() === "cluster-events") {
			await openClusterEvents();
			return;
		}
		if (view() === "cluster-describe") {
			const current = clusterDescribe();
			const resource = selectedClusterResource();
			if (current && resource)
				await openClusterDescribe({
					...resource,
					kind: current.kind,
					name: current.name,
				});
			return;
		}
		if (view() === "cluster-pod-logs") {
			const current = clusterPodLogs();
			if (current) {
				setBusy(true);
				setError(undefined);
				try {
					setClusterPodLogs(
						await client.podLogs(
							current.cluster,
							current.namespace,
							current.pod,
							current.container,
							200,
							current.previous,
						),
					);
				} catch (reason) {
					fail(reason);
				} finally {
					setBusy(false);
				}
			}
			return;
		}
		if (view() === "git-log") {
			await loadGitLog();
			return;
		}
		if (view() === "git-commit") {
			await openGitCommit();
			return;
		}
		if (view() === "tags") {
			await loadTags();
			return;
		}
		if (view() === "stashes") {
			await loadStashes();
			return;
		}
		if (view() === "container-stats") {
			await loadContainerStats();
			return;
		}
		if (view() === "providers") {
			await loadProviders();
			return;
		}
		if (view() === "provider-repos") {
			if (providerRepoQuery().trim()) await searchProviderRepos();
			return;
		}
		if (view() === "provider-changes") {
			await loadProviderChanges();
			return;
		}
		if (view() === "provider-issues") {
			await loadProviderIssues();
			return;
		}
		if (view() === "provider-pipelines") {
			await loadProviderPipelines();
			return;
		}
		if (view() === "provider-jobs") {
			const pipeline = providerPipeline();
			if (pipeline) await openProviderJobs(pipeline);
			return;
		}
		if (view() === "provider-change") {
			const current = providerChangeDetail();
			if (current) await openProviderChange(current);
			return;
		}
		if (view() === "provider-change-files") {
			await openProviderChangeFiles();
			return;
		}
		if (view() === "provider-change-discussions") {
			await openProviderDiscussions();
			return;
		}
		if (view() === "provider-versions") {
			await openProviderVersions();
			return;
		}
		if (view() === "provider-issue") {
			const current = providerIssueDetail();
			if (current) await openProviderIssue(current);
			return;
		}
		if (view() === "provider-issue-comments") {
			await openProviderIssueComments();
			return;
		}
		if (view() === "provider-writes") {
			await loadProviderWrites();
			return;
		}
		if (view() === "provider-job-logs") {
			const job = providerLogJob();
			const current = selectedProviderJob();
			if (current && current.id === job) await openProviderJobLogs(current);
			else if (job)
				await openProviderJobLogs({
					id: job,
					name: "",
					status: "",
					url: "",
				});
			return;
		}
		if (view() === "changes") {
			await refreshChanges();
			return;
		}
		if (view() === "diff") {
			await reloadDiff();
			return;
		}
		if (view() === "git" || view() === "worktrees" || view() === "remotes") {
			const app = selectedApp();
			if (app) {
				const [nextChanges, nextLog, nextTags, nextReflog] = await Promise.all([
					client.gitChanges(app.repository, sessionMode()),
					client.gitLog(app.repository, sessionMode()),
					client.gitTags(app.repository, sessionMode()),
					client.gitReflog(app.repository, sessionMode()),
					loadBranches(app),
					loadWorktrees(app),
					loadRemotes(app),
					...(sessionMode() ? [] : [loadGit([app.repository])]),
				]);
				setChanges(nextChanges);
				setGitLog(nextLog);
				setTags(nextTags);
				setGitReflog(nextReflog);
				setGitLogIndex((current) =>
					Math.min(
						current,
						Math.max(
							0,
							filterGitCommits(nextLog.commits, logQuery()).length - 1,
						),
					),
				);
				if (view() === "git") {
					const operation = await currentGitOperation();
					setGitOperation(operation);
					if (operation) setView("git-conflict");
				}
				setGitFileIndex((current) =>
					Math.min(
						current,
						Math.max(
							0,
							buildGitTree(nextChanges.changes, gitCollapsed()).length - 1,
						),
					),
				);
			}
			return;
		}
		if (view() === "logs") {
			const app = selectedApp();
			if (app) await loadLogs(app);
			return;
		}
		if (view() === "telemetry") {
			const app = selectedApp();
			if (app) await loadTelemetry(app);
			return;
		}
		if (view() === "operation") {
			await refreshOperation();
			return;
		}
		await load();
	};

	const subjectFor = (next: OperationSummary | undefined) =>
		next?.subject ?? (next ? subjects.get(next.id) : undefined);
	const operationSubject = () => subjectFor(operation());

	return {
		apps,
		services,
		stale,
		containerStats,
		selectedContainerStats,
		containerHistory,
		refreshContainerStats,
		clusters,
		clusterIndex,
		configAction,
		configStage,
		configField,
		configId,
		configKind,
		configRepository,
		configCanProvision,
		configProviderMode,
		configProvider,
		configProviderOptions,
		configRemote,
		configBranch,
		configMatches,
		configBranches,
		configSelection,
		toggleConfigProvider,
		editConfigSource,
		moveConfigChoice,
		setConfigBranch,
		configProfile,
		configTargetAction,
		configCommand,
		configTimeout,
		configDefaultsBuild,
		configDefaultsTest,
		configDefaultsRun,
		configEnvironment,
		configSecretRefs,
		configReadyText,
		configEndpoints,
		configEndpointServices,
		configPrerequisites,
		configEndpointsExposed,
		configEndpointServicesExposed,
		configDeleteTargets,
		configSource,
		configPreview,
		configResult,
		beginAppCreate,
		beginAppEdit,
		beginAppDelete,
		beginTargetDuplicate,
		beginTargetShellCreate,
		beginTargetEdit,
		beginTargetDelete,
		previewConfigWrite,
		confirmConfigWrite,
		cycleConfigField,
		toggleConfigDeleteTargets,
		setConfigId,
		setConfigKind,
		setConfigRepository,
		setConfigProfile,
		setConfigTargetAction,
		setConfigCommand,
		setConfigTimeout,
		setConfigDefaultsBuild,
		setConfigDefaultsTest,
		setConfigDefaultsRun,
		setConfigEnvironment,
		setConfigSecretRefs,
		setConfigReadyText,
		setConfigEndpoints,
		setConfigEndpointServices,
		setConfigPrerequisites,
		setConfigField,
		setConfigStage,
		clusterNamespace,
		clusterNamespaceFocused,
		clusterNamespaces,
		clusterNamespaceIndex,
		moveClusterNamespace,
		selectClusterNamespace,
		loadClusterNamespaces,
		clusterResources,
		clusterResourceIndex,
		setClusterResourceIndex,
		clusterResourceQuery,
		setClusterResourceQuery,
		clusterResourceFilterFocused,
		setClusterResourceFilterFocused,
		visibleClusterResources,
		selectedClusterResource,
		clusterEvents,
		clusterDescribe,
		clusterPodLogs,
		clusterContainerIndex,
		setClusterContainerIndex,
		selectedPodContainer,
		podLogPrevious,
		clusterEventQuery,
		setClusterEventQuery,
		clusterEventFilterFocused,
		setClusterEventFilterFocused,
		visibleClusterEvents,
		selectedCluster,
		repositories,
		status,
		git,
		branches,
		branchTab,
		setBranchTab,
		cycleBranchTab,
		branchIndex,
		remoteBranchIndex,
		setRemoteBranchIndex,
		moveRemoteBranch,
		filteredRemoteBranches,
		selectedRemoteBranch,
		branchQuery,
		fileQuery,
		logQuery,
		gitFilterFocused,
		filteredBranches,
		filteredChanges,
		filteredCommits,
		selectedLogCommit,
		setBranchQuery,
		setFileQuery,
		setLogQuery,
		selectGitLog,
		setGitFilterFocused,
		worktrees,
		inWorktree,
		workspaces,
		workspaceIndex,
		setWorkspaceIndex,
		workspaceHighlight,
		setWorkspaceHighlight,
		browsedWorkspace,
		selectedWorkspace,
		currentWorkspace,
		selectedInstanceDirectory,
		gitTab,
		setGitTab,
		toggleGitTab,
		moveWorkspace,
		selectWorkspace,
		loadWorkspaces,
		worktreeIndex,
		worktreePath,
		setWorktreePath,
		worktreeBranch,
		setWorktreeBranch,
		updateWorktreeBranch,
		worktreeField,
		remotes,
		remoteIndex,
		remoteName,
		remoteUrl,
		remoteField,
		selectedRemote,
		diffSide,
		gitOutcome,
		gitFocus,
		gitFileIndex,
		setGitFileIndex,
		setGitFocus,
		selectGitFile,
		selectGitBranch,
		gitCollapsed,
		gitMarked,
		gitMarkedPaths,
		toggleGitMark,
		clearGitMarks,
		gitTreeRows,
		selectedGitRow,
		cycleGitFocus,
		moveGitFile,
		moveGitSelection,
		openGitRow,
		gitWriteRequest,
		gitWriteOrigin,
		gitWriteBody,
		gitWriteStage,
		gitWriteDigest,
		gitWriteTarget,
		gitWriteOutcome,
		gitPassphraseRequired,
		setGitPassphraseRequired,
		gitForcePushOffer,
		setGitForcePushOffer,
		gitLog,
		gitReflog,
		gitLogIndex,
		reflogIndex,
		setReflogIndex,
		logTab,
		setLogTab,
		cycleLogTab,
		cycleGitTab,
		filteredReflog,
		selectedReflog,
		moveReflog,
		gitCommitDetail,
		commitTreeRows,
		selectedCommitRow,
		commitFileIndex,
		setCommitFileIndex,
		commitQuery,
		setCommitQuery,
		commitFilterFocused,
		setCommitFilterFocused,
		cherryPlan,
		cherryMarked,
		cherryFocus,
		setCherryFocus,
		cherryTargetIndex,
		setCherryTargetIndex,
		cherrySourceIndex,
		setCherrySourceIndex,
		cherryTargetCommits,
		cherrySourceCommits,
		cherryMissing,
		cherryMerges,
		cherryTargetSelected,
		cherrySourceSelected,
		selectCherryTarget,
		selectCherrySource,
		cherrySelectedCommit,
		cherryDetailPane,
		cherryDetail,
		cherryTreeRows,
		selectedCherryRow,
		cherryTreeIndex,
		setCherryTreeIndex,
		cherryFile,
		markedCherryCommits,
		canMarkCherry,
		openCherryPick,
		openCompare,
		exitCherryPick,
		moveCherrySelection,
		toggleCherryFocus,
		toggleCherryMark,
		openCherryCommit,
		moveCherryTree,
		toggleCherryDirectory,
		openCherryDetailFile,
		closeCherryDetail,
		applyCherryPick,
		gitOperation,
		conflictHandoff,
		setConflictHandoff,
		refreshGitConflict,
		abortGitConflict,
		selectCommitFile,
		moveCommitFile,
		openCommitFile,
		commitFile,
		gitPushKind,
		gitPushName,
		gitPushRemotes,
		gitPushIndex,
		tags,
		tagIndex,
		setTagIndex,
		filteredTags,
		selectedTag,
		stashes,
		stashIndex,
		setStashIndex,
		selectedStash,
		tagName,
		tagMessage,
		tagField,
		setTagName,
		setTagMessage,
		setTagField,
		setGitWriteBody,
		beginGitWrite,
		commitWithMessage,
		beginGitPush,
		moveGitPushRemote,
		chooseGitPushRemote,
		beginTagAdd,
		cycleTagField,
		submitTagAdd,
		deleteSelectedTag,
		beginStashWrite,
		loadGitLog,
		moveGitLog,
		openGitCommit,
		loadTags,
		loadStashes,
		moveTag,
		moveStash,
		toggleStageSelectedChange,
		stageAllChanges,
		unstageAllChanges,
		previewGitWrite,
		confirmGitWrite,
		retryPushWithPassphrase,
		dismissForcePushOffer,
		sessionMode,
		sessionApp,
		executionWorktree,
		executionInstance,
		providers,
		providerIndex,
		providerFilter,
		providerFilterFocused,
		providerRepoQuery,
		providerRepoSearchFocused,
		providerRepos,
		providerRepoIndex,
		providerRepo,
		providerState,
		providerChanges,
		providerIssues,
		providerPipelines,
		providerJobs,
		providerPipeline,
		providerItemIndex,
		visibleProviders,
		visibleProviderChanges,
		visibleProviderIssues,
		visibleProviderPipelines,
		visibleProviderJobs,
		selectedProvider,
		selectedProviderRepository,
		selectedProviderChange,
		selectedProviderIssue,
		selectedProviderPipeline,
		selectedProviderJob,
		selectedProviderFile,
		selectedProviderDiscussion,
		providerChangeDetail,
		providerFiles,
		providerDiscussions,
		providerIssueDetail,
		providerJobLogs,
		providerIssueComments,
		providerVersions,
		providerFile,
		providerLogJob,
		providerWrites,
		providerWriteAction,
		providerWriteBody,
		providerWriteRequestId,
		providerWriteDigest,
		providerWriteTarget,
		providerMergeMethod,
		providerMergeIndex,
		providerWriteStage,
		providerWriteReceipt,
		providerWriteOrigin,
		selectedBranch,
		selectedWorktree,
		changes,
		changeIndex,
		diff,
		selectedChange,
		activeApps,
		operations,
		operationTotal,
		operation,
		progress,
		receipt,
		logs,
		telemetry,
		traceId,
		tab,
		view,
		selectedIndex,
		selectedAppId,
		targetAction,
		targetIndex,
		historyIndex,
		traceIndex,
		query,
		searchFocused,
		message,
		error,
		busy,
		counts,
		tabApps,
		filteredApps,
		selectedApp,
		targetList,
		selectedTarget,
		owned,
		selectedOwned,
		selectedOperation,
		selectedTrace,
		scope,
		appTotal,
		load,
		loadClusters,
		moveCluster,
		beginClusterNamespace,
		loadClusterResources,
		moveClusterResource,
		openClusterEvents,
		openClusterDescribe,
		openClusterPodLogs,
		moveClusterContainer,
		openSelectedPodContainerLogs,
		togglePodLogPrevious,
		setClusterNamespace,
		setClusterNamespaceFocused,
		setClusterIndex,
		loadContainerStats,
		loadProviders,
		moveProvider,
		setProviderFilter,
		setProviderFilterFocused,
		beginProviderRepos,
		searchProviderRepos,
		moveProviderRepo,
		openProviderRepo,
		openAppProvider,
		loadSessionProvider,
		loadProviderChanges,
		loadProviderIssues,
		loadProviderPipelines,
		openProviderJobs,
		openProviderChange,
		openProviderIssue,
		openProviderChangeFiles,
		openProviderDiscussions,
		openProviderIssueComments,
		openProviderVersions,
		openProviderFile,
		openProviderJobLogs,
		beginProviderWrite,
		beginProviderMerge,
		moveProviderMerge,
		selectProviderMerge,
		chooseProviderMerge,
		previewProviderWrite,
		confirmProviderWrite,
		loadProviderWrites,
		setProviderWriteBody,
		cycleProviderState,
		moveProviderItem,
		openSelectedProviderRepo,
		setProviderIndex,
		setProviderRepoIndex,
		setProviderRepoQuery: setProviderRepoQueryValue,
		setProviderRepoSearchFocused,
		setProviderItemIndex,
		startLiveRefresh,
		stopLiveRefresh,
		handleEvent,
		loadStatus,
		loadHistory,
		selectTab,
		cycleTab,
		move,
		openApp,
		loadGitView,
		loadSessionGit,
		endSessionGit,
		fetchGit,
		pullGit,
		checkoutBranch,
		deleteSelectedBranch,
		beginRemoteAdd,
		submitRemoteAdd,
		removeSelectedRemote,
		cycleRemoteField,
		moveRemote,
		moveBranch,
		moveWorktree,
		useSelectedWorktree,
		clearWorktreeExecution,
		beginWorktreeAdd,
		submitWorktreeAdd,
		cycleWorktreeField,
		cycleDiffSide,
		removeSelectedWorktree,
		loadChanges,
		refreshChanges,
		openSelectedChange,
		reloadDiff,
		moveChange,
		setChangeIndex,
		setBranchIndex,
		setWorktreeIndex,
		setRemoteIndex,
		setRemoteName,
		setRemoteUrl,
		openTargets,
		executeTarget,
		launchSelectedTarget,
		refreshOperation,
		stop,
		loadLogs,
		loadTelemetry,
		openTrace,
		openOperation,
		openSelected,
		back,
		refresh,
		subjectFor,
		operationSubject,
		setSelectedIndex,
		setSelectedAppId,
		setHistoryIndex,
		setTargetIndex,
		setTraceIndex,
		setQuery,
		setSearchFocused,
		setMessage,
		setError,
		setView,
		defaultTarget,
		shortId,
	};
}

export type EnvironmentStore = ReturnType<typeof createEnvironmentStore>;
