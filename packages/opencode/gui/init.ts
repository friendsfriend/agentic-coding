import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import { registerAgentTreeGui } from "./agent-tree";
import { registerDesignReviewGui } from "./design-review";
import { registerDeveloperReviewGui } from "./developer-review";
import {
	type AppDetailSubTab,
	cycleValue,
	ENV_APP_DETAIL_SUBTABS,
	ENV_PROVIDER_SUBTABS,
	ENV_TABS,
	firstSelectableMenuIndex,
	type KeyboardMenuItem,
	normalizeGitKeyName,
	resolveActiveKey,
	stepListSelection,
	stepMenuIndex,
	TELEMETRY_TABS,
	type TelemetryTab,
} from "./git-keyboard";
import { createGitView, type GitWorktreeContext } from "./git-view";
import {
	type AppSummary,
	type AppTargetSummary,
	applyOwnedStatus,
	type ContainerStatRow,
	detectAgentGitToolPart,
	type EnvTab,
	filterApps,
	filterTelemetryAppOptions,
	filterTelemetryMetrics,
	filterTelemetryTraces,
	firstOpenUrlForApp,
	formatBytes,
	formatDurationMs,
	formatMetricHeadlineValue,
	formatMetricLatestMeta,
	formatMetricNumber,
	formatMetricPointReading,
	formatMetricRange,
	formatOutputText,
	formatSpanStatus,
	formatTelemetryErrorRate,
	formatTelemetryTime,
	formatUrlPortLabel,
	type GitSubTab,
	type HistoryRow,
	isJsonDocument,
	isPushHealthy,
	type LogTokenKind,
	type ProviderItem,
	type ProviderMatch,
	type ProviderSubTab,
	type PushHealthSnapshot,
	parseContainerStats,
	parseHistory,
	parseListPage,
	parseOwnedFromStatus,
	parseProviderItems,
	parseProviderMatches,
	parsePushHealth,
	parseStartedTargetsFromHistory,
	parseTelemetrySnapshot,
	parseTelemetryTraceDetail,
	statusBadgeVariant,
	summarizeTelemetryMetric,
	summarizeTelemetryMetrics,
	summarizeTelemetryTraces,
	summarizeWorkloads,
	type TelemetryMetricRow,
	type TelemetryTraceDetail,
	type TelemetryTraceSummary,
	type TelemetryWaterfallRow,
	tokenizeLogLine,
} from "./model";

const UI_RPC = "environment-ui-v1";
const PUSH_RPC = "environment-push-v1";

const ENV_ROOT_KEY = "env-panel-root";
const ENV_LIST_KEY = "env-active-list";
const ENV_MENU_KEY = "env-keyboard-menu";
const TELEMETRY_ROOT_KEY = "env-telemetry-root";
const TELEMETRY_LIST_KEY = "env-telemetry-list";
const TELEMETRY_MENU_KEY = "env-telemetry-menu";
const ENV_PANEL_KEYS: string[] = [
	"j",
	"k",
	"ArrowDown",
	"ArrowUp",
	"Enter",
	"Escape",
	"Tab",
	"shift+Tab",
	"[",
	"]",
	"/",
	"a",
];
const TELEMETRY_PANEL_KEYS: string[] = [
	"j",
	"k",
	"ArrowDown",
	"ArrowUp",
	"Enter",
	"Escape",
	"Backspace",
	"[",
	"]",
	"/",
	"a",
];

type EnvMenuPosition = {
	readonly anchorKey?: string;
	readonly x?: number;
	readonly y?: number;
};

interface EnvKeyboardMenuState {
	readonly panel: "main" | "telemetry";
	readonly label: string;
	readonly items: readonly KeyboardMenuItem[];
	readonly onPick: (id: string) => void;
	selectedIndex: number;
}

function renderHighlightedOutput(content: string): UiNode {
	const sliced = content.slice(0, 12000);
	if (isJsonDocument(sliced)) {
		return ui.code({
			content: sliced,
			language: "json",
			wrap: true,
			w: "full",
		});
	}
	const tokenColor = (kind: LogTokenKind): Color | undefined => {
		switch (kind) {
			case "timestamp":
				return "text-weaker";
			case "error":
				return "status-danger";
			case "warn":
				return "status-warning";
			case "info":
				return "status-info";
			case "debug":
				return "text-weak";
			case "success":
				return "status-success";
			case "url":
				return "text-interactive";
			case "string":
				return "text-strong";
			case "key":
				return "text-weak";
			default:
				return undefined;
		}
	};
	const lines = sliced.split("\n");
	const items: UiRichItem[] = [];
	for (let i = 0; i < lines.length; i += 1) {
		if (i > 0) items.push("\n");
		const line = lines[i] ?? "";
		for (const tok of tokenizeLogLine(line)) {
			const color = tokenColor(tok.kind);
			if (!color) {
				items.push(tok.text);
			} else {
				items.push({
					text: tok.text,
					color,
					bold:
						tok.kind === "error" ||
						tok.kind === "warn" ||
						tok.kind === "info" ||
						tok.kind === "success",
				});
			}
		}
	}
	return ui.rich(items, {
		mono: true,
		size: 11,
		lineHeight: 16,
		color: "text-base",
		wrap: true,
		selectable: true,
		w: "full",
	});
}

function formatContainerDisplayName(stat: ContainerStatRow): string {
	if (stat.service) return stat.service;
	if (/^[a-f0-9]{16,}$/i.test(stat.name)) return stat.name.slice(0, 12);
	return stat.name;
}

export default plugin.defineWindow((ctx) => {
	if (ctx.options.designReview !== false) registerDesignReviewGui(ctx);
	registerDeveloperReviewGui(ctx);
	registerAgentTreeGui(ctx);
	const Commands = ctx.GetService("Commands");
	const Composer = ctx.GetService("Composer");
	const Contracts = ctx.GetService("Contracts");
	const Layout = ctx.GetService("Layout");
	const Menu = ctx.GetService("Menu");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const System = ctx.GetService("System");
	const Tabs = ctx.GetService("Tabs");
	const Toast = ctx.GetService("Toast");
	const browserContract = Contracts.Use("browser");
	const changed = ctx.CreateSignal();

	const filterEditor = ctx.CreateEditor("");
	const telemetrySearchEditor = ctx.CreateEditor("");
	const telemetryAppFilterEditor = ctx.CreateEditor("");

	let collapsed = false;
	let activeTab: EnvTab = "apps";
	let providerSubTab: ProviderSubTab = "issues";
	let telemetryTab: TelemetryTab = "traces";
	let telemetryAppFilter = "all";
	let telemetryErrorsOnly = false;
	let telemetryAppPickerOpen = false;
	let telemetryAppPickerIndex = 0;
	let selectedAppId = "";
	let openedAppId = "";
	let selectedTargetId = "";
	let appDetailSubTab: AppDetailSubTab = "targets";
	let detailOutputOpen = false;
	let requestCounter = 0;
	const activeEnvKeys: Record<string, string> = {};
	let envActiveListMounted = false;
	let envKeyboardMenu: EnvKeyboardMenuState | null = null;
	let envFocusGen = 0;

	let mcpConnected = false;
	let reconnectScheduled = false;
	let capabilities = new Set<string>();
	let apps: AppSummary[] = [];
	let appsLoading = false;
	let appsError = "";
	let appsAttempt = 0;

	let actionBusy = false;
	let actionOutputTitle = "";
	let actionOutput = "";

	let providerMatch: ProviderMatch | null = null;
	let providerItems: ProviderItem[] = [];
	let providerLoading = false;
	let providerError = "";
	let providerAttempt = 0;

	let historyRows: HistoryRow[] = [];
	let historyLoading = false;
	let historyError = "";

	let containerStats: ContainerStatRow[] = [];
	let telemetryLoading = false;
	let telemetryLoaded = false;
	let telemetryError = "";

	let otelTraces: TelemetryTraceSummary[] = [];
	let otelMetrics: TelemetryMetricRow[] = [];
	let otelLoading = false;
	let otelLoaded = false;
	let otelError = "";
	let otelAppsActive = 0;
	let openedTraceApp = "";
	let openedTraceId = "";
	let openedTraceDetail: TelemetryTraceDetail | null = null;
	let openedTraceLoading = false;
	let openedTraceError = "";
	let selectedSpanId = "";
	const expandedMetricKeys = new Set<string>();

	let appLogsAppId = "";
	let appLogsLoading = false;
	let appLogsError = "";
	let appLogsContent = "";
	let appLogsAttempt = 0;

	let pushHealth: PushHealthSnapshot | null = null;

	function cancelEnvPendingFocus() {
		envFocusGen += 1;
	}

	function resolveEnvActiveListKey(): string {
		if (envKeyboardMenu?.panel === "main") return ENV_MENU_KEY;
		return envActiveListMounted ? ENV_LIST_KEY : ENV_ROOT_KEY;
	}

	function focusEnvKey(resolveKey: () => string) {
		const gen = ++envFocusGen;
		Layout.Focus(resolveKey());
		task.delay(0.03, () => {
			if (gen !== envFocusGen) return;
			Layout.Focus(resolveKey());
		});
	}

	function focusEnvActiveList() {
		focusEnvKey(resolveEnvActiveListKey);
	}

	filterEditor.KeyPressed.Connect((key) => {
		if (key === "Escape") {
			if (filterEditor.Text().length > 0) {
				filterEditor.SetText("");
				changed.Fire();
			}
			focusEnvActiveList();
		}
	});

	telemetrySearchEditor.KeyPressed.Connect((key) => {
		if (key === "Escape") {
			if (telemetrySearchEditor.Text().length > 0) {
				telemetrySearchEditor.SetText("");
				changed.Fire();
			}
			focusTelemetryList();
		}
	});

	telemetryAppFilterEditor.KeyPressed.Connect((key) => {
		const options = telemetryAppOptions(telemetryAppFilterEditor.Text());
		if (key === "Escape") {
			telemetryAppPickerOpen = false;
			telemetryAppFilterEditor.SetText("");
			changed.Fire();
			focusTelemetryList();
			return;
		}
		if (key === "ArrowDown") {
			if (options.length > 0) {
				telemetryAppPickerIndex = Math.min(
					options.length - 1,
					telemetryAppPickerIndex + 1,
				);
				changed.Fire();
			}
			return;
		}
		if (key === "ArrowUp") {
			if (options.length > 0) {
				telemetryAppPickerIndex = Math.max(0, telemetryAppPickerIndex - 1);
				changed.Fire();
			}
			return;
		}
		if (key === "Enter") {
			const clamped = Math.max(
				0,
				Math.min(options.length - 1, telemetryAppPickerIndex),
			);
			const chosen = options[clamped];
			if (chosen) {
				telemetryAppFilter = chosen.value;
			}
			telemetryAppPickerOpen = false;
			telemetryAppFilterEditor.SetText("");
			changed.Fire();
			focusTelemetryList();
		}
	});

	function handleEnvRowClick(
		scope: string,
		rowKey: string,
		_resolvedActiveKey: string,
		onOpen?: () => void,
	) {
		activeEnvKeys[scope] = rowKey;
		if (onOpen) {
			onOpen();
			return;
		}
		changed.Fire();
		focusEnvActiveList();
	}

	function handleEnvRowHover(view: View, scope: string, rowKey: string) {
		return view.Handler((ev) => {
			if (ev.entered && activeEnvKeys[scope] !== rowKey) {
				activeEnvKeys[scope] = rowKey;
				changed.Fire();
			}
		});
	}

	function renderEnvRowMenuButton(
		view: View,
		anchorKey: string,
		isSelected: boolean,
		onOpen: () => void,
	): UiNode {
		return ui.frame({ revealOnHover: !isSelected }, [
			ui.iconButton({
				key: anchorKey,
				icon: "outline-dots",
				label: "Actions",
				help: "Actions",
				size: "small",
				variant: "ghost",
				menuTrigger: true,
				onPress: view.Handler(onOpen),
			}),
		]);
	}

	function envMenuPlacement(pos: EnvMenuPosition) {
		if (typeof pos.x === "number" && typeof pos.y === "number") {
			return { x: pos.x, y: pos.y };
		}
		return pos.anchorKey ? { anchorKey: pos.anchorKey } : {};
	}

	function focusTelemetryList() {
		focusEnvKey(() => TELEMETRY_LIST_KEY);
	}

	function openEnvKeyboardActionMenu(
		label: string,
		items: readonly KeyboardMenuItem[],
		onPick: (id: string) => void,
		panel: "main" | "telemetry" = "main",
	) {
		const selectedIndex = firstSelectableMenuIndex(items);
		if (selectedIndex < 0) return;
		envKeyboardMenu = { panel, label, items, onPick, selectedIndex };
		changed.Fire();
		focusEnvKey(() =>
			panel === "telemetry" ? TELEMETRY_MENU_KEY : ENV_MENU_KEY,
		);
	}

	function openEnvMenuWithMode(
		pos: EnvMenuPosition | "keyboard",
		label: string,
		items: MenuEntry[],
		onPick: (picked: string) => void | Promise<void>,
		panel: "main" | "telemetry" = "main",
	) {
		if (pos === "keyboard") {
			openEnvKeyboardActionMenu(
				label,
				items as readonly KeyboardMenuItem[],
				(picked) => {
					task.spawn(async () => {
						await onPick(picked);
					});
				},
				panel,
			);
			return;
		}
		task.spawn(async () => {
			const picked = await Menu.OpenAsync({
				...envMenuPlacement(pos),
				label,
				items,
			});
			if (!picked) return;
			await onPick(picked);
		});
	}

	function findOpenedApp(): AppSummary | null {
		return openedAppId
			? (apps.find((app) => app.id === openedAppId) ?? null)
			: null;
	}

	function collectAppEndpoints(app: AppSummary): string[] {
		const urls: string[] = [];
		const seen = new Set<string>();
		for (const url of [...app.openUrls, ...app.endpoints]) {
			if (url && !seen.has(url)) {
				seen.add(url);
				urls.push(url);
			}
		}
		return urls;
	}

	function loadAppLogs(app: AppSummary) {
		const attempt = ++appLogsAttempt;
		if (appLogsAppId !== app.id) {
			appLogsContent = "";
		}
		appLogsAppId = app.id;
		appLogsLoading = true;
		appLogsError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability("env_logs", {
				app: app.id,
				tail: 100,
				...(app.repository ? { repository: app.repository } : {}),
			});
			if (attempt !== appLogsAttempt) return;
			appLogsLoading = false;
			if (!res.ok) {
				appLogsError = res.error;
				changed.Fire();
				return;
			}
			appLogsContent = formatOutputText(res.result);
			changed.Fire();
		});
	}

	function switchAppDetailSubTab(next: AppDetailSubTab, app: AppSummary) {
		appDetailSubTab = next;
		detailOutputOpen = false;
		if (
			next === "logs" &&
			!appLogsLoading &&
			(appLogsAppId !== app.id || !appLogsContent)
		) {
			loadAppLogs(app);
		} else if (next === "stats" && !telemetryLoading) {
			loadTelemetry();
		}
		changed.Fire();
		focusEnvActiveList();
	}

	function openAppDetail(app: AppSummary, subTab?: AppDetailSubTab) {
		const switchingApp = openedAppId !== app.id;
		openedAppId = app.id;
		selectedAppId = app.id;
		activeEnvKeys.apps = `app:${app.id}`;
		detailOutputOpen = false;
		if (switchingApp) {
			appDetailSubTab = subTab ?? "targets";
			appLogsAttempt += 1;
			appLogsAppId = "";
			appLogsContent = "";
			appLogsError = "";
			appLogsLoading = false;
		} else if (subTab) {
			appDetailSubTab = subTab;
		}
		if (!app.targets.some((t) => t.id === selectedTargetId)) {
			selectedTargetId = app.targets[0]?.id ?? "";
		}
		if (appDetailSubTab === "logs") {
			loadAppLogs(app);
		} else if (appDetailSubTab === "stats" && !telemetryLoading) {
			loadTelemetry();
		}
		changed.Fire();
		focusEnvActiveList();
	}

	function runTargetWithChildOutput(
		app: AppSummary,
		targetId: string,
		capability: "env_execute" | "env_launch",
	) {
		const label =
			capability === "env_launch"
				? `Launch ${app.id}:${targetId}`
				: `Execute ${app.id}:${targetId}`;
		openedAppId = app.id;
		selectedAppId = app.id;
		selectedTargetId = targetId;
		activeEnvKeys.apps = `app:${app.id}`;
		detailOutputOpen = true;
		actionOutput = "";
		runAppAction(
			label,
			capability,
			{
				app: app.id,
				target: targetId,
				...(app.repository ? { repository: app.repository } : {}),
				requestId: nextRequestId(),
			},
			"apps",
		);
		focusEnvActiveList();
	}

	function nextRequestId(): string {
		requestCounter += 1;
		return `gui-${Date.now()}-${requestCounter}-${Math.random().toString(36).slice(2, 8)}`;
	}

	function rpcOptions(directory?: string) {
		const dir = directory || Sessions.Routed()?.directory;
		return dir ? { directory: dir } : undefined;
	}

	function unwrapRpcOutput(json: unknown): unknown {
		if (
			json &&
			typeof json === "object" &&
			!Array.isArray(json) &&
			"output" in json
		) {
			return (json as { output?: unknown }).output;
		}
		return json;
	}

	async function invokeCapability(
		name: string,
		input?: Record<string, unknown>,
		directory?: string,
	): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
		if (!Server.IsLive()) {
			return { ok: false, error: "OpenCode server is offline." };
		}
		const res = await Server.RpcAsync(
			UI_RPC,
			"invoke",
			{
				name,
				...(input ? { input } : {}),
			},
			rpcOptions(directory),
		);
		if (!res.ok) {
			return {
				ok: false,
				error: res.error ?? `Failed to invoke ${name}.`,
			};
		}
		const body = unwrapRpcOutput(res.json) as { result?: unknown } | undefined;
		return { ok: true, result: body?.result };
	}

	type GitWorktreeRpcState = {
		readonly sessionDirectory: string;
		readonly worktree: string | null;
		readonly directory: string;
		readonly recent: readonly string[];
	};
	type GitWorktreeSelectionState = GitWorktreeRpcState & {
		readonly sessionId: string;
	};
	function parseGitWorktreeRecent(value: unknown): string[] {
		if (!Array.isArray(value)) return [];
		const recent: string[] = [];
		for (const entry of value) {
			if (typeof entry !== "string") continue;
			const trimmed = entry.trim();
			if (trimmed && !recent.includes(trimmed)) recent.push(trimmed);
		}
		return recent;
	}
	const gitWorktreeSelections = new Map<string, GitWorktreeSelectionState>();
	const gitWorktreeLoadTokens = new Map<string, number>();
	const gitWorktreeEventVersions = new Map<string, number>();
	let gitWorktreeLoadCounter = 0;
	let gitPanelSessionId = "";

	function bumpGitWorktreeEventVersion(sessionId: string): number {
		const next = (gitWorktreeEventVersions.get(sessionId) ?? 0) + 1;
		gitWorktreeEventVersions.set(sessionId, next);
		return next;
	}

	function gitWorktreeEventVersion(sessionId: string): number {
		return gitWorktreeEventVersions.get(sessionId) ?? 0;
	}

	function sameGitDirectory(
		left: string | undefined,
		right: string | undefined,
	): boolean {
		const normalize = (value: string | undefined) => {
			const trimmed = value?.trim().replace(/\/+$/, "") ?? "";
			return trimmed || "/";
		};
		return normalize(left) === normalize(right);
	}

	function gitWorktreeContextFor(
		sessionId: string,
		sessionDirectory: string,
	): GitWorktreeContext {
		const state = gitWorktreeSelections.get(sessionId);
		if (state && sameGitDirectory(state.sessionDirectory, sessionDirectory))
			return {
				sessionID: sessionId,
				sessionDirectory: state.sessionDirectory,
				worktree: state.worktree,
				recent: state.recent,
			};
		return {
			sessionID: sessionId,
			sessionDirectory,
			worktree: null,
			recent: [],
		};
	}

	function effectiveGitDirectory(
		sessionId: string | undefined,
		sessionDirectory: string | undefined,
	): string | undefined {
		if (!sessionDirectory)
			return sessionId
				? gitWorktreeSelections.get(sessionId)?.directory
				: undefined;
		if (!sessionId) return sessionDirectory;
		const state = gitWorktreeSelections.get(sessionId);
		if (!state || !sameGitDirectory(state.sessionDirectory, sessionDirectory))
			return sessionDirectory;
		return state.directory || sessionDirectory;
	}

	function syncGitWorktreeContext(
		sessionId: string | undefined,
		sessionDirectory: string | undefined,
	) {
		if (!sessionId || !sessionDirectory) {
			gitView.setWorktreeContext(null);
			return;
		}
		gitView.setWorktreeContext(
			gitWorktreeContextFor(sessionId, sessionDirectory),
		);
	}

	function loadGitForSession(
		sessionId: string | undefined,
		sessionDirectory: string | undefined,
		tab?: GitSubTab,
	) {
		const directory = effectiveGitDirectory(sessionId, sessionDirectory);
		if (!directory) return;
		if (sessionId) {
			gitPanelSessionId = sessionId;
			const baseDirectory =
				sessionDirectory ??
				gitWorktreeSelections.get(sessionId)?.sessionDirectory ??
				directory;
			syncGitWorktreeContext(sessionId, baseDirectory);
		}
		gitView.loadForDirectory(directory, tab);
	}

	function applyGitWorktreeSelection(
		sessionId: string,
		state: GitWorktreeRpcState,
	) {
		const previous = gitWorktreeSelections.get(sessionId);
		const next: GitWorktreeSelectionState = {
			sessionId,
			sessionDirectory: state.sessionDirectory,
			worktree: state.worktree,
			directory: state.directory,
			recent: [...state.recent],
		};
		gitWorktreeSelections.set(sessionId, next);
		const fallback = next.sessionDirectory;
		const directoryChanged =
			!previous ||
			!sameGitDirectory(previous.directory, next.directory) ||
			!sameGitDirectory(previous.sessionDirectory, next.sessionDirectory);
		if (gitPanelSessionId === sessionId || Sessions.Routed()?.id === sessionId)
			syncGitWorktreeContext(sessionId, fallback);
		if (
			directoryChanged &&
			gitPanelSessionId === sessionId &&
			Layout.PanelState("git", sessionId) === "visible"
		)
			loadGitForSession(sessionId, fallback);
		changed.Fire();
	}

	function requestGitWorktreeSelection(
		sessionId: string | undefined,
		directory?: string,
	) {
		if (!sessionId || !Server.IsLive()) return;
		const token = ++gitWorktreeLoadCounter;
		gitWorktreeLoadTokens.set(sessionId, token);
		const eventVersion = gitWorktreeEventVersion(sessionId);
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				UI_RPC,
				"gitWorktree",
				{ sessionID: sessionId },
				rpcOptions(directory),
			);
			if (
				gitWorktreeLoadTokens.get(sessionId) !== token ||
				gitWorktreeEventVersion(sessionId) !== eventVersion
			)
				return;
			if (!res.ok) return;
			const body = unwrapRpcOutput(res.json) as
				| Partial<GitWorktreeRpcState>
				| undefined;
			if (
				!body ||
				typeof body.sessionDirectory !== "string" ||
				typeof body.directory !== "string"
			)
				return;
			applyGitWorktreeSelection(sessionId, {
				sessionDirectory: body.sessionDirectory,
				worktree: typeof body.worktree === "string" ? body.worktree : null,
				directory: body.directory,
				recent: parseGitWorktreeRecent(body.recent),
			});
		});
	}

	async function selectGitWorktreeForSession(
		sessionId: string,
		path: string | null,
		directory?: string,
	): Promise<{ ok: true } | { ok: false; error: string }> {
		if (!Server.IsLive())
			return { ok: false, error: "OpenCode server is offline." };
		const eventVersion = gitWorktreeEventVersion(sessionId);
		const res = await Server.RpcAsync(
			UI_RPC,
			"selectGitWorktree",
			{ sessionID: sessionId, path },
			rpcOptions(directory),
		);
		if (!res.ok)
			return {
				ok: false,
				error: res.error ?? "Failed to select Git worktree.",
			};
		const body = unwrapRpcOutput(res.json) as
			| Partial<GitWorktreeRpcState>
			| undefined;
		if (
			!body ||
			typeof body.sessionDirectory !== "string" ||
			typeof body.directory !== "string"
		)
			return { ok: false, error: "Invalid Git worktree selection response." };
		if (gitWorktreeEventVersion(sessionId) !== eventVersion)
			return { ok: true };
		applyGitWorktreeSelection(sessionId, {
			sessionDirectory: body.sessionDirectory,
			worktree: typeof body.worktree === "string" ? body.worktree : null,
			directory: body.directory,
			recent: parseGitWorktreeRecent(body.recent),
		});
		return { ok: true };
	}

	async function pruneGitWorktreesForSession(
		sessionId: string,
		directory?: string,
	): Promise<{ ok: true } | { ok: false; error: string }> {
		if (!Server.IsLive())
			return { ok: false, error: "OpenCode server is offline." };
		const res = await Server.RpcAsync(
			UI_RPC,
			"pruneGitWorktrees",
			{ sessionID: sessionId },
			rpcOptions(directory),
		);
		if (!res.ok)
			return {
				ok: false,
				error: res.error ?? "Failed to start worktree prune.",
			};
		const body = unwrapRpcOutput(res.json) as
			| { sessionID?: unknown; directory?: unknown }
			| undefined;
		if (
			!body ||
			typeof body.sessionID !== "string" ||
			!body.sessionID ||
			typeof body.directory !== "string"
		)
			return { ok: false, error: "Invalid worktree prune response." };
		if (!Tabs.Open({ sessionId: body.sessionID, focus: true }))
			return {
				ok: false,
				error: `Agent session ${body.sessionID} started, but its tab could not be opened.`,
			};
		return { ok: true };
	}

	const gitView = createGitView({
		ctx,
		changed,
		invokeCapability,
		selectWorktree: selectGitWorktreeForSession,
		pruneWorktrees: pruneGitWorktreesForSession,
		nextRequestId,
	});

	function scheduleReconnect() {
		if (reconnectScheduled || mcpConnected || !Server.IsLive()) return;
		reconnectScheduled = true;
		task.delay(5, () => {
			reconnectScheduled = false;
			if (mcpConnected || !Server.IsLive()) return;
			loadCapabilities();
			loadPushHealth();
			loadApps();
		});
	}

	function loadCapabilities() {
		if (!Server.IsLive()) return;
		task.spawn(async () => {
			const res = await Server.RpcAsync(UI_RPC, "list", {}, rpcOptions());
			if (!res.ok) {
				scheduleReconnect();
				return;
			}
			const body = unwrapRpcOutput(res.json) as
				| { capabilities?: unknown[] }
				| undefined;
			const next = new Set<string>();
			let count = 0;
			for (const entry of body?.capabilities ?? []) {
				if (entry && typeof entry === "object" && "name" in entry) {
					const name = (entry as { name?: unknown }).name;
					if (typeof name === "string") {
						next.add(name);
						count += 1;
					}
				}
			}
			capabilities = next;
			if (count > 0) mcpConnected = true;
			changed.Fire();
		});
	}

	function loadPushHealth() {
		if (!Server.IsLive()) return;
		task.spawn(async () => {
			const res = await Server.RpcAsync(PUSH_RPC, "snapshot", {}, rpcOptions());
			if (!res.ok) return;
			pushHealth = parsePushHealth(unwrapRpcOutput(res.json));
			changed.Fire();
		});
	}

	function loadApps() {
		const attempt = ++appsAttempt;
		appsLoading = true;
		appsError = "";
		changed.Fire();
		task.spawn(async () => {
			const collected: AppSummary[] = [];
			let offset = 0;
			for (let page = 0; page < 8; page += 1) {
				const res = await invokeCapability("env_list", { offset, limit: 10 });
				if (attempt !== appsAttempt) return;
				if (!res.ok) {
					appsLoading = false;
					appsError = res.error;
					mcpConnected = false;
					scheduleReconnect();
					changed.Fire();
					return;
				}
				const parsed = parseListPage(res.result);
				collected.push(...parsed.apps);
				if (parsed.nextOffset === null || parsed.nextOffset <= offset) break;
				offset = parsed.nextOffset;
			}
			const [statusRes, historyRes] = await Promise.all([
				invokeCapability("env_status", {}),
				invokeCapability("env_history", { limit: 50 }),
			]);
			if (attempt !== appsAttempt) return;
			appsLoading = false;
			mcpConnected = true;
			const owned = statusRes.ok ? parseOwnedFromStatus(statusRes.result) : [];
			const startedTargets = historyRes.ok
				? parseStartedTargetsFromHistory(historyRes.result)
				: {};
			apps = applyOwnedStatus(collected, owned, startedTargets);
			if (openedAppId && !apps.some((app) => app.id === openedAppId)) {
				openedAppId = "";
				detailOutputOpen = false;
			}
			if (!selectedAppId || !apps.some((app) => app.id === selectedAppId)) {
				selectedAppId = apps[0]?.id ?? "";
				selectedTargetId = apps[0]?.targets[0]?.id ?? "";
			}
			if (appDetailSubTab === "stats" && openedAppId && !telemetryLoading) {
				loadTelemetry();
			}
			changed.Fire();
		});
	}

	function loadProvider(directory: string, subTab: ProviderSubTab) {
		const attempt = ++providerAttempt;
		providerLoading = true;
		providerError = "";
		changed.Fire();
		task.spawn(async () => {
			const repoRes = await invokeCapability("env_provider_repository", {
				repository: directory,
				session: true,
			});
			if (attempt !== providerAttempt) return;
			if (!repoRes.ok) {
				providerLoading = false;
				providerError = repoRes.error;
				providerMatch = null;
				providerItems = [];
				changed.Fire();
				return;
			}
			const matches = parseProviderMatches(repoRes.result);
			const match = matches[0] ?? null;
			providerMatch = match;
			if (!match) {
				providerLoading = false;
				providerError = "No provider repository configured for this directory.";
				providerItems = [];
				changed.Fire();
				return;
			}
			const tool =
				subTab === "issues"
					? "env_provider_issues"
					: subTab === "changes"
						? "env_provider_changes"
						: "env_provider_pipelines";
			const input =
				subTab === "pipelines"
					? { provider: match.provider, repository: match.reference }
					: {
							provider: match.provider,
							repository: match.reference,
							state: "open",
						};
			const itemsRes = await invokeCapability(tool, input);
			if (attempt !== providerAttempt) return;
			providerLoading = false;
			if (!itemsRes.ok) {
				providerError = itemsRes.error;
				providerItems = [];
				changed.Fire();
				return;
			}
			providerItems = parseProviderItems(itemsRes.result, subTab);
			changed.Fire();
		});
	}

	function loadHistory() {
		historyLoading = true;
		historyError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability("env_history", {
				offset: 0,
				limit: 20,
			});
			historyLoading = false;
			if (!res.ok) {
				historyError = res.error;
				changed.Fire();
				return;
			}
			historyRows = parseHistory(res.result);
			changed.Fire();
		});
	}

	function loadTelemetry() {
		telemetryLoading = true;
		telemetryError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability("env_container_stats", {});
			telemetryLoading = false;
			telemetryLoaded = true;
			if (!res.ok) {
				telemetryError = res.error;
				changed.Fire();
				return;
			}
			containerStats = parseContainerStats(res.result);
			changed.Fire();
		});
	}

	let otelAttempt = 0;
	let traceDetailAttempt = 0;

	function loadOtelTelemetry() {
		const attempt = ++otelAttempt;
		otelLoading = true;
		otelError = "";
		changed.Fire();
		task.spawn(async () => {
			let appIds = apps.map((a) => a.id);
			if (appIds.length === 0) {
				const listRes = await invokeCapability("env_list", {
					offset: 0,
					limit: 50,
				});
				if (attempt !== otelAttempt) return;
				if (!listRes.ok) {
					otelLoading = false;
					otelLoaded = true;
					otelError = listRes.error;
					changed.Fire();
					return;
				}
				const parsed = parseListPage(listRes.result);
				appIds = parsed.apps.map((a) => a.id);
				if (apps.length === 0 && parsed.apps.length > 0) {
					apps = parsed.apps;
				}
			}
			const results = await Promise.all(
				appIds.map(async (appId) => ({
					appId,
					res: await invokeCapability("env_telemetry", { app: appId }),
				})),
			);
			if (attempt !== otelAttempt) return;
			otelLoading = false;
			otelLoaded = true;
			const mergedTraces: TelemetryTraceSummary[] = [];
			const mergedMetrics: TelemetryMetricRow[] = [];
			let activeCount = 0;
			for (const entry of results) {
				if (!entry.res.ok) continue;
				activeCount += 1;
				const snap = parseTelemetrySnapshot(entry.res.result, entry.appId);
				mergedTraces.push(...snap.traces);
				mergedMetrics.push(...snap.metrics);
			}
			mergedTraces.sort(
				(a, b) =>
					b.startTime - a.startTime || a.traceId.localeCompare(b.traceId),
			);
			mergedMetrics.sort(
				(a, b) => a.app.localeCompare(b.app) || a.name.localeCompare(b.name),
			);
			otelTraces = mergedTraces;
			otelMetrics = mergedMetrics;
			otelAppsActive = activeCount;
			changed.Fire();
		});
	}

	function loadTraceDetail(app: string, traceId: string) {
		const attempt = ++traceDetailAttempt;
		openedTraceLoading = true;
		openedTraceError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability("env_telemetry", { app, traceId });
			if (attempt !== traceDetailAttempt) return;
			openedTraceLoading = false;
			if (!res.ok) {
				openedTraceError = res.error;
				changed.Fire();
				return;
			}
			const detail = parseTelemetryTraceDetail(res.result, app);
			if (!detail) {
				openedTraceError = "Trace spans are no longer available.";
				openedTraceDetail = null;
				changed.Fire();
				return;
			}
			openedTraceDetail = detail;
			if (
				!selectedSpanId ||
				!detail.rows.some((r) => r.span.spanId === selectedSpanId)
			) {
				selectedSpanId = detail.rows[0]?.span.spanId ?? "";
			}
			activeEnvKeys.telemetrySpan = selectedSpanId
				? `span:${selectedSpanId}`
				: "";
			changed.Fire();
		});
	}

	function openTraceDetail(app: string, traceId: string) {
		openedTraceApp = app;
		openedTraceId = traceId;
		openedTraceDetail = null;
		openedTraceError = "";
		selectedSpanId = "";
		loadTraceDetail(app, traceId);
		focusTelemetryList();
	}

	function closeTraceDetail() {
		traceDetailAttempt += 1;
		openedTraceApp = "";
		openedTraceId = "";
		openedTraceDetail = null;
		openedTraceLoading = false;
		openedTraceError = "";
		selectedSpanId = "";
		changed.Fire();
		focusTelemetryList();
	}

	function runAppAction(
		label: string,
		capability: string,
		input: Record<string, unknown>,
		refresh: "apps" | "git" | "none",
		directory?: string,
	) {
		if (actionBusy) return;
		actionBusy = true;
		actionOutputTitle = label;
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability(capability, input);
			actionBusy = false;
			if (!res.ok) {
				actionOutput = res.error;
				Toast.Error("Environment", res.error);
				changed.Fire();
				return;
			}
			actionOutput = formatOutputText(res.result);
			Toast.Success("Environment", `${label} completed.`);
			if (refresh === "apps") loadApps();
			else if (refresh === "git") {
				const sessionId = gitPanelSessionId || Sessions.Routed()?.id;
				const baseDirectory =
					(sessionId &&
						gitWorktreeSelections.get(sessionId)?.sessionDirectory) ||
					Sessions.Routed()?.directory;
				if (baseDirectory) loadGitForSession(sessionId, baseDirectory);
				else if (directory) gitView.loadForDirectory(directory);
			}
			changed.Fire();
		});
	}

	function openGitPanel(directory?: string, sessionId?: string) {
		const routed = Sessions.Routed();
		const targetSessionId = sessionId ?? routed?.id;
		const targetDirectory = directory ?? routed?.directory;
		if (!targetSessionId) return;
		Layout.OpenPanel("git", { sessionId: targetSessionId });
		loadGitForSession(targetSessionId, targetDirectory);
		requestGitWorktreeSelection(targetSessionId, targetDirectory);
		gitView.focusActiveList();
		changed.Fire();
	}

	function openTelemetryPanel(sessionId?: string) {
		const routed = Sessions.Routed();
		const targetSessionId = sessionId ?? routed?.id;
		if (!targetSessionId) return;
		envKeyboardMenu = null;
		Layout.OpenPanel("telemetry", { sessionId: targetSessionId });
		loadOtelTelemetry();
		loadPushHealth();
		changed.Fire();
		focusTelemetryList();
	}

	function openTab(tab: EnvTab, subTab?: ProviderSubTab) {
		activeTab = tab;
		if (subTab) providerSubTab = subTab;
		envKeyboardMenu = null;
		const routed = Sessions.Routed();
		if (routed) {
			Layout.OpenPanel("main", { sessionId: routed.id });
			if (tab === "apps") loadApps();
			else if (tab === "provider") {
				loadProvider(routed.directory, providerSubTab);
			} else if (tab === "history") loadHistory();
		}
		changed.Fire();
		focusEnvActiveList();
	}

	function openEnvPanel() {
		openTab(activeTab);
	}

	function openUrlInBrowser(url: string, sessionId?: string) {
		const targetSessionId = sessionId ?? Sessions.Routed()?.id;
		const contract = browserContract.Get();
		if (contract && targetSessionId && contract.canOpen(targetSessionId)) {
			try {
				contract.open(targetSessionId, url);
				return;
			} catch {
				// Fall through to Browser.OpenAsync below.
			}
		}
		task.spawn(async () => {
			try {
				const browser = ctx.GetService("Browser");
				const tab = await browser.OpenAsync({
					url,
					...(targetSessionId ? { sessionId: targetSessionId } : {}),
					pane: "side",
				});
				if (!tab) {
					const engine = browser.Engine();
					const reason = engine.message
						? `${engine.state}: ${engine.message}`
						: `engine=${engine.state}, available=${String(browser.Available())}, contract=${browserContract.State()}`;
					Toast.Error(
						"Environment",
						`Could not open ${url} in browser (${reason}).`,
					);
				}
			} catch {
				Toast.Error("Environment", `Built-in browser unavailable for ${url}.`);
			}
		});
	}

	function openAppInBrowser(app: AppSummary, sessionId?: string) {
		const url = firstOpenUrlForApp(app);
		if (!url) {
			openAppDetail(app);
			openTab("apps");
			return;
		}
		openUrlInBrowser(url, sessionId);
	}

	let rpcAgentGitLabel = "";
	const activeAgentGitToolOps = new Map<string, string>();

	function syncExternalGitBusy() {
		const toolLabel = [...activeAgentGitToolOps.values()].at(-1) ?? "";
		gitView.setExternalGitBusy(rpcAgentGitLabel || toolLabel || null);
	}

	Server.OnEvent("rpc.environment-push-v1.changed").Connect(() => {
		loadPushHealth();
		loadApps();
	});

	Server.OnEvent("rpc.environment-ui-v1.git-activity").Connect((ev) => {
		const data =
			ev?.data && typeof ev.data === "object"
				? (ev.data as { active?: unknown; label?: unknown; source?: unknown })
				: undefined;
		if (!data) return;
		if (data.source === "agent") {
			rpcAgentGitLabel =
				data.active === true
					? typeof data.label === "string" && data.label.trim()
						? data.label.trim()
						: "Agent: Git operation"
					: "";
			syncExternalGitBusy();
		}
	});

	Server.OnEvent("rpc.environment-ui-v1.git-worktree").Connect((ev) => {
		const data =
			ev?.data && typeof ev.data === "object"
				? (ev.data as {
						sessionID?: unknown;
						sessionDirectory?: unknown;
						worktree?: unknown;
						directory?: unknown;
						recent?: unknown;
					})
				: undefined;
		if (
			!data ||
			typeof data.sessionID !== "string" ||
			typeof data.sessionDirectory !== "string" ||
			typeof data.directory !== "string"
		)
			return;
		bumpGitWorktreeEventVersion(data.sessionID);
		gitWorktreeLoadTokens.set(data.sessionID, ++gitWorktreeLoadCounter);
		applyGitWorktreeSelection(data.sessionID, {
			sessionDirectory: data.sessionDirectory,
			worktree: typeof data.worktree === "string" ? data.worktree : null,
			directory: data.directory,
			recent: parseGitWorktreeRecent(data.recent),
		});
	});

	Server.OnEvent("message.part.updated").Connect((ev) => {
		const data =
			ev?.data && typeof ev.data === "object"
				? (ev.data as { part?: unknown })
				: undefined;
		const parsed = detectAgentGitToolPart(data?.part);
		if (parsed) {
			if (parsed.active) {
				activeAgentGitToolOps.set(parsed.id, parsed.label);
			} else {
				activeAgentGitToolOps.delete(parsed.id);
			}
			syncExternalGitBusy();
			return;
		}
		const part =
			data?.part && typeof data.part === "object"
				? (data.part as {
						type?: unknown;
						callID?: unknown;
						id?: unknown;
						state?: { status?: unknown };
					})
				: undefined;
		if (part?.type === "tool") {
			const id =
				(typeof part.callID === "string" && part.callID) ||
				(typeof part.id === "string" && part.id) ||
				"";
			const status =
				typeof part.state?.status === "string"
					? part.state.status.toLowerCase()
					: "";
			if (
				id &&
				(status === "completed" || status === "error") &&
				activeAgentGitToolOps.delete(id)
			) {
				syncExternalGitBusy();
			}
		}
	});

	Server.Connected.Connect((connected) => {
		if (connected) {
			loadCapabilities();
			loadPushHealth();
			loadApps();
			const routed = Sessions.Routed();
			if (routed) requestGitWorktreeSelection(routed.id, routed.directory);
		} else {
			mcpConnected = false;
			rpcAgentGitLabel = "";
			activeAgentGitToolOps.clear();
			syncExternalGitBusy();
		}
		changed.Fire();
	});

	Sessions.RoutedChanged.Connect((session) => {
		if (session) {
			if (!mcpConnected && !appsLoading) {
				loadCapabilities();
				loadApps();
			}
			requestGitWorktreeSelection(session.id, session.directory);
			if (Layout.PanelState("git", session.id) === "visible") {
				loadGitForSession(session.id, session.directory);
			}
			if (activeTab === "provider") {
				loadProvider(session.directory, providerSubTab);
			}
		}
		changed.Fire();
	});

	loadCapabilities();
	loadPushHealth();
	loadApps();
	const initialRouted = Sessions.Routed();
	if (initialRouted)
		requestGitWorktreeSelection(initialRouted.id, initialRouted.directory);

	ctx.AddCommand({
		id: "open",
		title: "Environment",
		description: "Browse and run Environment MCP capabilities",
		group: "Environment",
		bind: "mod+shift+e",
		slash: { name: "environment" },
		requiresSession: true,
		run: () => openEnvPanel(),
	});

	ctx.AddCommand({
		id: "git",
		title: "Git changes for current directory",
		description: "Open Git changes, diffs, and branches in the sidebar",
		group: "Environment",
		bind: "mod+g",
		slash: { name: "git" },
		requiresSession: true,
		run: () => openGitPanel(),
	});

	ctx.AddCommand({
		id: "issues",
		title: "Issues for current directory",
		description: "Open configured provider issues for the current repository",
		group: "Environment",
		slash: { name: "issues" },
		requiresSession: true,
		run: () => openTab("provider", "issues"),
	});

	ctx.AddCommand({
		id: "changes",
		title: "Changes for current directory",
		description: "Open configured provider change requests for this repository",
		group: "Environment",
		slash: { name: "changes" },
		requiresSession: true,
		run: () => openTab("provider", "changes"),
	});

	ctx.AddCommand({
		id: "telemetry",
		title: "Telemetry",
		description: "Inspect OTel traces and recorded metrics across all apps",
		group: "Environment",
		slash: { name: "telemetry" },
		requiresSession: true,
		run: () => openTelemetryPanel(),
	});

	ctx.AddSlot({
		id: "git-button",
		at: "composer.toolbar",
		order: 10,
		render: (view, props) => {
			const routed = Sessions.Routed();
			const sessionId = props.sessionId ?? routed?.id;
			const sessionDirectory = props.directory ?? routed?.directory;
			const directory = effectiveGitDirectory(sessionId, sessionDirectory);
			if (!directory || !sessionDirectory) return null;
			return ui.row({ gap: 2, align: "center" }, [
				ui.iconButton({
					icon: "branch",
					label: "Git changes",
					help: "Open Git changes in sidebar",
					keybind: "git",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						const wasVisible =
							Layout.PanelState("git", sessionId) === "visible";
						Layout.TogglePanel("git", { sessionId });
						if (!wasVisible) {
							loadGitForSession(sessionId, sessionDirectory, "changes");
							requestGitWorktreeSelection(sessionId, sessionDirectory);
						}
						changed.Fire();
					}),
				}),
				ui.iconButton({
					icon: "server",
					label: "Apps",
					help: "Open Apps in sidebar",
					keybind: "open",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						const wasVisible =
							Layout.PanelState("main", sessionId) === "visible";
						Layout.TogglePanel("main", { sessionId });
						if (!wasVisible) {
							if (!appsLoading && appsAttempt === 0) {
								loadApps();
							}
							if (activeTab === "provider") {
								loadProvider(directory, providerSubTab);
							} else if (activeTab === "history") {
								loadHistory();
							}
						}
						changed.Fire();
					}),
				}),
				ui.iconButton({
					icon: "waveform",
					label: "Telemetry",
					help: "Open Telemetry in sidebar",
					keybind: "telemetry",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						const wasVisible =
							Layout.PanelState("telemetry", sessionId) === "visible";
						Layout.TogglePanel("telemetry", { sessionId });
						if (!wasVisible) {
							if (!otelLoading) loadOtelTelemetry();
							loadPushHealth();
						}
						changed.Fire();
					}),
				}),
				ui.iconButton({
					icon: "terminal",
					label: "Terminal",
					help: "Toggle integrated terminal",
					keybind: "terminal.toggle",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						if (!Commands.Run("terminal.toggle")) {
							Toast.Error("Terminal", "Integrated terminal is unavailable.");
						}
					}),
				}),
			]);
		},
	});

	ctx.AddSlot({
		id: "workloads",
		at: "sidebar.footer",
		order: 10,
		render: (view) => {
			const routed = Sessions.Routed();
			if (!appsLoading && appsAttempt === 0) loadApps();
			if (!mcpConnected) return null;
			const summary = summarizeWorkloads(apps);
			const pushOk = isPushHealthy(pushHealth);
			const activeApps = apps.filter(
				(app) => app.status.toLowerCase() === "running",
			);
			return view.Memo(
				"env-sidebar",
				`${routed?.id ?? "none"}:${mcpConnected}:${collapsed}:${appsLoading}:${summary.total}:${summary.running}:${summary.ownedResources}:${pushOk}:${changed.Version()}`,
				() =>
					ui.frame(
						{
							direction: "col",
							w: "full",
							px: 10,
							py: 6,
							gap: 6,
							border: "border-weak",
							borderSides: [1, 0, 0, 0],
						},
						[
							ui.row({ w: "full", gap: 6, align: "center" }, [
								ui.button({
									text: `${collapsed ? "▸" : "▾"} Environments`,
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => {
										collapsed = !collapsed;
										changed.Fire();
									}),
								}),
								summary.running > 0
									? ui.badge({
											text: `${summary.running} up`,
											variant: "success",
										})
									: null,
								!pushOk ? ui.badge({ text: "push", variant: "warning" }) : null,
								ui.spacer(),
								ui.iconButton({
									icon: "refresh",
									label: "Refresh environments",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => {
										loadApps();
										loadPushHealth();
									}),
								}),
								ui.iconButton({
									icon: "square-arrow-top-right",
									label: "Open Dashboard",
									help: "Open Environment dashboard",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => openTab("apps")),
								}),
							]),
							collapsed
								? null
								: ui.col({ w: "full", gap: 4 }, [
										!pushOk && pushHealth
											? ui.frame(
													{
														direction: "row",
														w: "full",
														px: 8,
														py: 4,
														gap: 6,
														align: "center",
														fill: "status-warning-bg",
														radius: 6,
													},
													[
														ui.text(
															`Push: ${pushHealth.completion.lifecycle}/${pushHealth.runtimeExit.lifecycle}`,
															{ size: 11, color: "status-warning" },
														),
													],
												)
											: null,
										appsLoading && apps.length === 0
											? ui.row({ gap: 6, align: "center" }, [
													ui.loader({ size: 10 }),
													ui.text("Loading…", { size: 12, color: "text-weak" }),
												])
											: appsError
												? ui.text(appsError, {
														size: 11,
														color: "status-warning",
														wrap: true,
													})
												: activeApps.length === 0
													? ui.text(
															`${summary.total} configured · none started`,
															{ size: 11, color: "text-weak" },
														)
													: ui.col(
															{ w: "full", gap: 4 },
															activeApps.map((app) => {
																const openUrl = firstOpenUrlForApp(app);
																const portLabel = openUrl
																	? formatUrlPortLabel(openUrl)
																	: null;
																return ui.frame(
																	{
																		direction: "row",
																		w: "full",
																		px: 8,
																		py: 5,
																		gap: 6,
																		align: "center",
																		fill: "surface-1",
																		border: "border-weak",
																		borderWidth: 1,
																		radius: 6,
																		help: openUrl
																			? `Open ${openUrl} in browser`
																			: "Open in Environment dashboard",
																		onPress: view.Handler(() => {
																			openAppInBrowser(app, routed?.id);
																		}),
																	},
																	[
																		openUrl
																			? ui.icon("globe", {
																					size: 12,
																					color: "status-success",
																				})
																			: null,
																		ui.text(app.id, {
																			size: 12,
																			color: "text-strong",
																			truncate: true,
																			grow: 1,
																			minW: 0,
																		}),
																		portLabel
																			? ui.text(portLabel, {
																					size: 11,
																					mono: true,
																					tabular: true,
																					color: "text-weak",
																				})
																			: ui.badge({
																					text: app.status,
																					variant: statusBadgeVariant(
																						app.status,
																					),
																				}),
																	],
																);
															}),
														),
									]),
						],
					),
			);
		},
	});

	function openAppContextMenu(
		app: AppSummary,
		pos: EnvMenuPosition | "keyboard",
	) {
		const canExecute =
			capabilities.size === 0 || capabilities.has("env_execute");
		const canLaunch = capabilities.size === 0 || capabilities.has("env_launch");
		const canStop = capabilities.size === 0 || capabilities.has("env_stop");
		const canLogs = capabilities.size === 0 || capabilities.has("env_logs");
		const canStatus = capabilities.size === 0 || capabilities.has("env_status");
		const openUrl = firstOpenUrlForApp(app);
		const portLabel = openUrl ? formatUrlPortLabel(openUrl) : null;
		const items: MenuEntry[] = [
			{
				id: "inspect",
				title: "Inspect targets & logs",
				icon: "server",
			},
		];
		if (openUrl) {
			items.push({
				id: "open-browser",
				title: portLabel ? `Open in browser (${portLabel})` : "Open in browser",
				icon: "globe",
			});
		}
		if ((canExecute || canLaunch) && app.targets.length > 0) {
			items.push({ kind: "separator" });
			for (const t of app.targets) {
				if (canExecute) {
					items.push({
						id: `execute:${t.id}`,
						title: `Execute ${t.id} (${t.action})`,
						icon: "terminal",
						enabled: !actionBusy,
					});
				}
				if (canLaunch && t.action === "run") {
					items.push({
						id: `launch:${t.id}`,
						title: `Launch ${t.id}`,
						icon: "terminal",
						enabled: !actionBusy,
					});
				}
			}
		}
		if (canStop || canLogs || canStatus) {
			items.push({ kind: "separator" });
			if (canLogs) {
				items.push({
					id: "logs",
					title: "View logs (tail 100)",
					icon: "file",
					enabled: !actionBusy,
				});
			}
			if (canStatus) {
				items.push({
					id: "status",
					title: "Refresh status",
					icon: "refresh",
					enabled: !actionBusy,
				});
			}
			if (canStop) {
				items.push({
					id: "stop",
					title: `Stop ${app.id}`,
					icon: "stop",
					danger: true,
					enabled: !actionBusy,
				});
			}
		}
		items.push(
			{ kind: "separator" },
			{ id: "copy-id", title: "Copy app ID", icon: "copy" },
		);
		if (app.repository) {
			items.push({
				id: "copy-repo",
				title: "Copy repository path",
				icon: "copy",
			});
		}
		openEnvMenuWithMode(pos, `${app.id} · ${app.status}`, items, (picked) => {
			if (picked === "inspect") {
				openAppDetail(app);
			} else if (picked === "open-browser") {
				openAppInBrowser(app);
			} else if (picked.startsWith("execute:")) {
				const targetId = picked.slice("execute:".length);
				runTargetWithChildOutput(app, targetId, "env_execute");
			} else if (picked.startsWith("launch:")) {
				const targetId = picked.slice("launch:".length);
				runTargetWithChildOutput(app, targetId, "env_launch");
			} else if (picked === "logs") {
				openAppDetail(app, "logs");
			} else if (picked === "status") {
				runAppAction("Environment Status", "env_status", {}, "apps");
			} else if (picked === "stop") {
				runAppAction(
					`Stop ${app.id}`,
					"env_stop",
					{
						app: app.id,
						...(app.repository ? { repository: app.repository } : {}),
					},
					"apps",
				);
			} else if (picked === "copy-id") {
				System.CopyText(app.id);
				Toast.Success("Environment", `Copied ${app.id}`);
			} else if (picked === "copy-repo" && app.repository) {
				System.CopyText(app.repository);
				Toast.Success("Environment", "Copied repository path");
			}
		});
	}

	function openTargetContextMenu(
		app: AppSummary,
		target: AppTargetSummary,
		pos: EnvMenuPosition | "keyboard",
	) {
		const canExecute =
			capabilities.size === 0 || capabilities.has("env_execute");
		const canLaunch = capabilities.size === 0 || capabilities.has("env_launch");
		const canStop = capabilities.size === 0 || capabilities.has("env_stop");
		const canLogs = capabilities.size === 0 || capabilities.has("env_logs");
		const targetUrl = target.openUrls[0] ?? target.endpoints[0] ?? "";
		const items: MenuEntry[] = [];
		if (canExecute) {
			items.push({
				id: "execute",
				title: `Execute ${target.id} (${target.action})`,
				icon: "terminal",
				enabled: !actionBusy,
			});
		}
		if (canLaunch && target.action === "run") {
			items.push({
				id: "launch",
				title: `Launch ${target.id}`,
				icon: "terminal",
				enabled: !actionBusy,
			});
		}
		if (targetUrl) {
			items.push({
				id: "open-url",
				title: `Open ${formatUrlPortLabel(targetUrl) || targetUrl}`,
				icon: "globe",
			});
		}
		if (canLogs || canStop) {
			if (items.length > 0) items.push({ kind: "separator" });
			if (canLogs) {
				items.push({
					id: "logs",
					title: "View logs (tail 100)",
					icon: "file",
					enabled: !actionBusy,
				});
			}
			if (canStop) {
				items.push({
					id: "stop",
					title: `Stop ${app.id}`,
					icon: "stop",
					danger: true,
					enabled: !actionBusy,
				});
			}
		}
		if (items.length > 0) items.push({ kind: "separator" });
		items.push({ id: "copy-id", title: "Copy target ID", icon: "copy" });
		openEnvMenuWithMode(
			pos,
			`${app.id}:${target.id} · ${target.action}`,
			items,
			(picked) => {
				if (picked === "execute") {
					runTargetWithChildOutput(app, target.id, "env_execute");
				} else if (picked === "launch") {
					runTargetWithChildOutput(app, target.id, "env_launch");
				} else if (picked === "open-url" && targetUrl) {
					openUrlInBrowser(targetUrl);
				} else if (picked === "logs") {
					openAppDetail(app, "logs");
				} else if (picked === "stop") {
					runAppAction(
						`Stop ${app.id}`,
						"env_stop",
						{
							app: app.id,
							...(app.repository ? { repository: app.repository } : {}),
						},
						"apps",
					);
				} else if (picked === "copy-id") {
					System.CopyText(target.id);
					Toast.Success("Environment", `Copied ${target.id}`);
				}
			},
		);
	}

	function openEndpointContextMenu(
		url: string,
		pos: EnvMenuPosition | "keyboard",
	) {
		openEnvMenuWithMode(
			pos,
			url,
			[
				{ id: "open-browser", title: "Open in Rune browser", icon: "globe" },
				{
					id: "open-external",
					title: "Open in system browser",
					icon: "square-arrow-top-right",
				},
				{ kind: "separator" },
				{ id: "copy-url", title: "Copy URL", icon: "copy" },
			],
			(picked) => {
				if (picked === "open-browser") {
					openUrlInBrowser(url);
				} else if (picked === "open-external") {
					System.OpenExternal(url);
				} else if (picked === "copy-url") {
					System.CopyText(url);
					Toast.Success("Environment", "Copied URL");
				}
			},
		);
	}

	function openProviderItemMenu(
		item: ProviderItem,
		pos: EnvMenuPosition | "keyboard",
	) {
		const items: MenuEntry[] = [];
		if (item.url) {
			items.push(
				{
					id: "open-url",
					title: "Open in browser",
					icon: "square-arrow-top-right",
				},
				{ id: "copy-url", title: "Copy URL", icon: "copy" },
			);
		}
		if (item.id) {
			items.push({ id: "copy-id", title: `Copy #${item.id}`, icon: "copy" });
		}
		items.push({ id: "copy-title", title: "Copy title", icon: "copy" });
		openEnvMenuWithMode(
			pos,
			item.id ? `#${item.id} · ${item.title}` : item.title,
			items,
			(picked) => {
				if (picked === "open-url" && item.url) {
					System.OpenExternal(item.url);
				} else if (picked === "copy-url" && item.url) {
					System.CopyText(item.url);
					Toast.Success("Environment", "Copied URL");
				} else if (picked === "copy-id" && item.id) {
					System.CopyText(`#${item.id}`);
					Toast.Success("Environment", `Copied #${item.id}`);
				} else if (picked === "copy-title") {
					System.CopyText(item.title);
					Toast.Success("Environment", "Copied title");
				}
			},
		);
	}

	function openHistoryRowMenu(
		row: HistoryRow,
		pos: EnvMenuPosition | "keyboard",
	) {
		const items: MenuEntry[] = [
			{
				id: "copy-action",
				title: `Copy ${row.action} · ${row.target}`,
				icon: "copy",
			},
		];
		if (row.summary) {
			items.push({ id: "copy-summary", title: "Copy summary", icon: "copy" });
		}
		openEnvMenuWithMode(
			pos,
			`${row.action} · ${row.target}`,
			items,
			(picked) => {
				if (picked === "copy-action") {
					System.CopyText(`${row.action} · ${row.target}`);
					Toast.Success("Environment", "Copied operation");
				} else if (picked === "copy-summary" && row.summary) {
					System.CopyText(row.summary);
					Toast.Success("Environment", "Copied summary");
				}
			},
		);
	}

	function openTelemetryStatMenu(
		stat: ContainerStatRow,
		pos: EnvMenuPosition | "keyboard",
		panel: "main" | "telemetry" = "main",
	) {
		const items: MenuEntry[] = [
			{ id: "copy-name", title: "Copy container name", icon: "copy" },
			{ id: "refresh", title: "Refresh telemetry", icon: "refresh" },
		];
		openEnvMenuWithMode(
			pos,
			formatContainerDisplayName(stat),
			items,
			(picked) => {
				if (picked === "copy-name") {
					System.CopyText(stat.name);
					Toast.Success("Environment", `Copied ${stat.name}`);
				} else if (picked === "refresh") {
					loadTelemetry();
					loadPushHealth();
				}
			},
			panel,
		);
	}

	function renderAppsTab(view: View, width: number): UiNode {
		const filtered = filterApps(apps, filterEditor.Text());
		const openedApp = findOpenedApp();
		const split = width >= 720 && Boolean(openedApp);
		const target =
			openedApp?.targets.find((t) => t.id === selectedTargetId) ??
			openedApp?.targets[0];
		const canExecute =
			capabilities.size === 0 || capabilities.has("env_execute");
		const canStop = capabilities.size === 0 || capabilities.has("env_stop");
		const canLogs = capabilities.size === 0 || capabilities.has("env_logs");
		const canStatus = capabilities.size === 0 || capabilities.has("env_status");

		const activeKey = resolveActiveKey(
			filtered.map((app) => `app:${app.id}`),
			activeEnvKeys.apps ?? "",
		);
		if (activeKey && !activeEnvKeys.apps) {
			activeEnvKeys.apps = activeKey;
		}
		if ((!openedApp || split) && filtered.length > 0) {
			envActiveListMounted = true;
		}

		const listColumn = ui.col(
			{
				w: split ? 300 : "full",
				grow: split ? 0 : 1,
				minH: 0,
				gap: 8,
			},
			[
				ui.row({ w: "full", gap: 4, align: "center" }, [
					ui.field({
						editor: filterEditor,
						placeholder: "Filter apps…",
						grow: 1,
						minW: 120,
						keys: ["Escape"],
						onSubmit: view.Handler(() => focusEnvActiveList()),
					}),
					filterEditor.Text().length > 0
						? ui.iconButton({
								icon: "close",
								label: "Clear filter",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									filterEditor.SetText("");
									changed.Fire();
									focusEnvActiveList();
								}),
							})
						: null,
				]),
				appsLoading && apps.length === 0
					? ui.row({ gap: 6, align: "center", py: 8 }, [
							ui.loader({ size: 12 }),
							ui.text("Loading applications…", {
								size: 12,
								color: "text-weak",
							}),
						])
					: appsError
						? ui.text(appsError, {
								size: 12,
								color: "status-danger",
								wrap: true,
							})
						: filtered.length === 0
							? ui.text("No matching applications.", {
									size: 12,
									color: "text-weak",
								})
							: ui.frame(
									{
										key: ENV_LIST_KEY,
										focusable: true,
										direction: "col",
										w: "full",
										grow: 1,
										minH: 0,
										gap: 1,
										px: 6,
										py: 6,
										fill: "bg-weak",
										border: "border-weak",
										borderWidth: 1,
										radius: 6,
										scrollY: true,
									},
									filtered.map((app) => {
										const navKey = `app:${app.id}`;
										const isActive = navKey === activeKey;
										const rowKey = `env-app:${app.id}`;
										const menuAnchorKey = `${rowKey}:menu`;
										const isRunning = app.status.toLowerCase() === "running";
										const openUrl = isRunning ? firstOpenUrlForApp(app) : null;
										const portLabel = openUrl
											? formatUrlPortLabel(openUrl)
											: null;
										return ui.frame(
											{
												key: rowKey,
												direction: "row",
												w: "full",
												pl: 8,
												pr: 6,
												py: 5,
												gap: 6,
												align: "center",
												radius: 4,
												hoverGroup: true,
												fill: isActive ? "surface-selected" : undefined,
												hover: isActive ? undefined : "surface-hover",
												help: `${app.id} · ${app.kind} · ${app.targets.length} targets`,
												onHover: handleEnvRowHover(view, "apps", navKey),
												onPress: view.Handler(() => {
													handleEnvRowClick("apps", navKey, activeKey, () =>
														openAppDetail(app),
													);
												}),
												onContextMenu: view.Handler((ev) => {
													activeEnvKeys.apps = navKey;
													openAppContextMenu(app, {
														anchorKey: rowKey,
														x: ev.x,
														y: ev.y,
													});
												}),
											},
											[
												ui.text(isRunning ? "●" : "◦", {
													size: 10,
													color: isRunning ? "status-success" : "text-weaker",
												}),
												ui.text(app.id, {
													size: 12,
													weight:
														isActive || isRunning ? "semibold" : "regular",
													color:
														isActive || isRunning ? "text-strong" : "text-base",
													truncate: true,
													grow: 1,
													minW: 0,
												}),
												portLabel
													? ui.text(portLabel, {
															size: 10,
															mono: true,
															color: "text-weaker",
														})
													: ui.text(app.kind, {
															size: 10,
															mono: true,
															color: "text-weaker",
														}),
												ui.badge({
													text: app.status,
													variant: statusBadgeVariant(app.status),
												}),
												renderEnvRowMenuButton(
													view,
													menuAnchorKey,
													isActive,
													() => {
														activeEnvKeys.apps = navKey;
														openAppContextMenu(app, {
															anchorKey: menuAnchorKey,
														});
													},
												),
											],
										);
									}),
								),
			],
		);

		const detailColumn = openedApp
			? (() => {
					const openUrl = firstOpenUrlForApp(openedApp);
					const isRunning = openedApp.status.toLowerCase() === "running";
					const allEndpoints = collectAppEndpoints(openedApp);
					const appStats = containerStats.filter(
						(stat) => stat.app === openedApp.id,
					);

					if (detailOutputOpen) {
						if (!split) {
							envActiveListMounted = true;
						}
						return ui.col(
							{
								w: "full",
								grow: 1,
								minW: 0,
								minH: 0,
								gap: 8,
							},
							[
								ui.frame(
									{
										direction: "row",
										w: "full",
										px: 8,
										py: 6,
										gap: 6,
										align: "center",
										fill: "bg-weak",
										border: "border-weak",
										borderWidth: 1,
										radius: 6,
									},
									[
										ui.button({
											text: openedApp.id,
											icon: "arrow-left",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												detailOutputOpen = false;
												changed.Fire();
												focusEnvActiveList();
											}),
										}),
										actionBusy ? ui.loader({ size: 11 }) : null,
										ui.text(actionOutputTitle || "Target output", {
											size: 12,
											weight: "semibold",
											color: "text-strong",
											truncate: true,
											grow: 1,
											minW: 0,
										}),
										canLogs
											? ui.iconButton({
													icon: "refresh",
													label: "Fetch latest logs",
													help: "Fetch latest app logs",
													size: "small",
													variant: "ghost",
													disabled: actionBusy,
													onPress: view.Handler(() =>
														runAppAction(
															`Logs · ${openedApp.id}`,
															"env_logs",
															{
																app: openedApp.id,
																tail: 100,
																...(openedApp.repository
																	? { repository: openedApp.repository }
																	: {}),
															},
															"none",
														),
													),
												})
											: null,
										actionOutput
											? ui.iconButton({
													icon: "copy",
													label: "Copy output",
													help: "Copy output",
													size: "small",
													variant: "ghost",
													onPress: view.Handler(() => {
														System.CopyText(actionOutput);
														Toast.Success("Environment", "Copied output");
													}),
												})
											: null,
										ui.iconButton({
											icon: "close",
											label: "Close output",
											help: "Back to app detail",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												detailOutputOpen = false;
												changed.Fire();
												focusEnvActiveList();
											}),
										}),
									],
								),
								ui.frame(
									{
										...(!split ? { key: ENV_LIST_KEY, focusable: true } : {}),
										direction: "col",
										w: "full",
										grow: 1,
										minH: 0,
										px: 10,
										py: 8,
										gap: 6,
										fill: "bg-weak",
										border: "border-weak",
										borderWidth: 1,
										radius: 6,
										scrollY: true,
									},
									[
										actionOutput
											? renderHighlightedOutput(actionOutput)
											: ui.row({ gap: 6, align: "center", py: 6 }, [
													actionBusy ? ui.loader({ size: 12 }) : null,
													ui.text(
														actionBusy
															? "Running target…"
															: "No output recorded.",
														{ size: 12, color: "text-weak" },
													),
												]),
									],
								),
							],
						);
					}

					const targetActiveKey = resolveActiveKey(
						openedApp.targets.map((t) => `target:${t.id}`),
						selectedTargetId
							? `target:${selectedTargetId}`
							: (activeEnvKeys["app-targets"] ?? ""),
					);
					const endpointActiveKey = resolveActiveKey(
						allEndpoints.map((ep) => `ep:${ep}`),
						activeEnvKeys["app-endpoints"] ?? "",
					);
					const statActiveKey = resolveActiveKey(
						appStats.map((s) => `stat:${s.name}`),
						activeEnvKeys["app-stats"] ?? "",
					);
					if (!split) {
						envActiveListMounted = true;
						if (appDetailSubTab === "targets" && targetActiveKey) {
							activeEnvKeys["app-targets"] = targetActiveKey;
						} else if (appDetailSubTab === "endpoints" && endpointActiveKey) {
							activeEnvKeys["app-endpoints"] = endpointActiveKey;
						} else if (appDetailSubTab === "stats" && statActiveKey) {
							activeEnvKeys["app-stats"] = statActiveKey;
						}
					}

					const renderEndpointCard = (
						ep: string,
						opts?: { readonly active?: boolean; readonly scopeKey?: string },
					): UiNode => {
						const rowKey = `env-ep:${openedApp.id}:${opts?.scopeKey ?? "top"}:${ep}`;
						const menuAnchorKey = `${rowKey}:menu`;
						const portLabel = formatUrlPortLabel(ep);
						const isActive = Boolean(opts?.active);
						return ui.frame(
							{
								key: rowKey,
								direction: "row",
								w: "full",
								pl: 8,
								pr: 6,
								py: 5,
								gap: 6,
								align: "center",
								hoverGroup: true,
								fill: isActive ? "surface-selected" : "surface-1",
								border: isActive ? "border-strong" : "border-weak",
								borderWidth: 1,
								radius: 6,
								hover: isActive ? undefined : "surface-hover",
								help: `Open ${ep} in browser`,
								...(opts?.scopeKey === "tab"
									? {
											onHover: handleEnvRowHover(
												view,
												"app-endpoints",
												`ep:${ep}`,
											),
										}
									: {}),
								onPress: view.Handler(() => {
									if (opts?.scopeKey === "tab") {
										handleEnvRowClick(
											"app-endpoints",
											`ep:${ep}`,
											endpointActiveKey,
											() => openUrlInBrowser(ep),
										);
										return;
									}
									openUrlInBrowser(ep);
								}),
								onContextMenu: view.Handler((ev) => {
									if (opts?.scopeKey === "tab") {
										activeEnvKeys["app-endpoints"] = `ep:${ep}`;
									}
									openEndpointContextMenu(ep, {
										anchorKey: rowKey,
										x: ev.x,
										y: ev.y,
									});
								}),
							},
							[
								ui.icon("globe", {
									size: 12,
									color: isRunning ? "status-success" : "icon-weak",
								}),
								ui.text(ep, {
									size: 12,
									color: "text-strong",
									truncate: true,
									grow: 1,
									minW: 0,
								}),
								portLabel
									? ui.text(portLabel, {
											size: 11,
											mono: true,
											tabular: true,
											color: "text-weak",
										})
									: null,
								renderEnvRowMenuButton(view, menuAnchorKey, isActive, () => {
									if (opts?.scopeKey === "tab") {
										activeEnvKeys["app-endpoints"] = `ep:${ep}`;
									}
									openEndpointContextMenu(ep, { anchorKey: menuAnchorKey });
								}),
							],
						);
					};

					const subTabBody: UiNode =
						appDetailSubTab === "targets"
							? openedApp.targets.length === 0
								? ui.frame(
										{
											...(!split ? { key: ENV_LIST_KEY, focusable: true } : {}),
											direction: "col",
											w: "full",
											grow: 1,
											minH: 0,
											px: 8,
											py: 8,
											fill: "bg-weak",
											border: "border-weak",
											borderWidth: 1,
											radius: 6,
										},
										[
											ui.text("No targets configured for this application.", {
												size: 12,
												color: "text-weak",
											}),
										],
									)
								: ui.frame(
										{
											...(!split ? { key: ENV_LIST_KEY, focusable: true } : {}),
											direction: "col",
											w: "full",
											grow: 1,
											minH: 0,
											gap: 1,
											px: 6,
											py: 6,
											fill: "bg-weak",
											border: "border-weak",
											borderWidth: 1,
											radius: 6,
											scrollY: true,
										},
										openedApp.targets.map((t) => {
											const navKey = `target:${t.id}`;
											const isActive = navKey === targetActiveKey;
											const rowKey = `env-target:${openedApp.id}:${t.id}`;
											const menuAnchorKey = `${rowKey}:menu`;
											const tRunning = t.status.toLowerCase() === "running";
											const runtimeLabel = t.profile
												? `${t.runtime} · ${t.profile}`
												: t.runtime;
											return ui.frame(
												{
													key: rowKey,
													direction: "row",
													w: "full",
													pl: 8,
													pr: 6,
													py: 5,
													gap: 6,
													align: "center",
													radius: 4,
													hoverGroup: true,
													fill: isActive ? "surface-selected" : undefined,
													hover: isActive ? undefined : "surface-hover",
													help: `${t.id} (${t.action}) · ${runtimeLabel}`,
													onHover: view.Handler((ev) => {
														if (
															ev.entered &&
															(selectedTargetId !== t.id ||
																activeEnvKeys["app-targets"] !== navKey)
														) {
															selectedTargetId = t.id;
															activeEnvKeys["app-targets"] = navKey;
															changed.Fire();
														}
													}),
													onPress: view.Handler(() => {
														selectedTargetId = t.id;
														activeEnvKeys["app-targets"] = navKey;
														openTargetContextMenu(openedApp, t, {
															anchorKey: rowKey,
														});
													}),
													onContextMenu: view.Handler((ev) => {
														selectedTargetId = t.id;
														activeEnvKeys["app-targets"] = navKey;
														openTargetContextMenu(openedApp, t, {
															anchorKey: rowKey,
															x: ev.x,
															y: ev.y,
														});
													}),
												},
												[
													ui.text(tRunning ? "●" : "◦", {
														size: 10,
														color: tRunning ? "status-success" : "text-weaker",
													}),
													ui.text(t.id, {
														size: 12,
														mono: true,
														weight: isActive ? "semibold" : "regular",
														color: isActive ? "text-strong" : "text-base",
														truncate: true,
														grow: 1,
														minW: 0,
													}),
													t.id === openedApp.defaultRunTarget
														? ui.badge({
																text: "default",
																variant: "accent",
															})
														: null,
													ui.text(runtimeLabel, {
														size: 10,
														mono: true,
														color: "text-weaker",
													}),
													ui.badge({
														text: t.action,
														variant: "neutral",
													}),
													ui.badge({
														text: t.status,
														variant: statusBadgeVariant(t.status),
													}),
													renderEnvRowMenuButton(
														view,
														menuAnchorKey,
														isActive,
														() => {
															selectedTargetId = t.id;
															activeEnvKeys["app-targets"] = navKey;
															openTargetContextMenu(openedApp, t, {
																anchorKey: menuAnchorKey,
															});
														},
													),
												],
											);
										}),
									)
							: appDetailSubTab === "endpoints"
								? allEndpoints.length === 0
									? ui.frame(
											{
												...(!split
													? { key: ENV_LIST_KEY, focusable: true }
													: {}),
												direction: "col",
												w: "full",
												grow: 1,
												minH: 0,
												px: 8,
												py: 8,
												fill: "bg-weak",
												border: "border-weak",
												borderWidth: 1,
												radius: 6,
											},
											[
												ui.text("No endpoints declared for this application.", {
													size: 12,
													color: "text-weak",
												}),
											],
										)
									: ui.frame(
											{
												...(!split
													? { key: ENV_LIST_KEY, focusable: true }
													: {}),
												direction: "col",
												w: "full",
												grow: 1,
												minH: 0,
												gap: 4,
												scrollY: true,
											},
											allEndpoints.map((ep) =>
												renderEndpointCard(ep, {
													active: `ep:${ep}` === endpointActiveKey,
													scopeKey: "tab",
												}),
											),
										)
								: appDetailSubTab === "logs"
									? ui.frame(
											{
												...(!split
													? { key: ENV_LIST_KEY, focusable: true }
													: {}),
												direction: "col",
												w: "full",
												grow: 1,
												minH: 0,
												px: 10,
												py: 8,
												gap: 6,
												fill: "bg-weak",
												border: "border-weak",
												borderWidth: 1,
												radius: 6,
												scrollY: true,
											},
											[
												appLogsLoading && !appLogsContent
													? ui.row({ gap: 6, align: "center", py: 6 }, [
															ui.loader({ size: 12 }),
															ui.text("Loading logs…", {
																size: 12,
																color: "text-weak",
															}),
														])
													: appLogsError
														? ui.text(appLogsError, {
																size: 12,
																color: "status-danger",
																wrap: true,
															})
														: appLogsContent
															? renderHighlightedOutput(appLogsContent)
															: ui.text(
																	"No logs reported for this application.",
																	{
																		size: 12,
																		color: "text-weak",
																	},
																),
											],
										)
									: telemetryLoading && appStats.length === 0
										? ui.frame(
												{
													...(!split
														? { key: ENV_LIST_KEY, focusable: true }
														: {}),
													direction: "col",
													w: "full",
													grow: 1,
													minH: 0,
													px: 8,
													py: 8,
													fill: "bg-weak",
													border: "border-weak",
													borderWidth: 1,
													radius: 6,
												},
												[
													ui.row({ gap: 6, align: "center" }, [
														ui.loader({ size: 12 }),
														ui.text("Loading stats…", {
															size: 12,
															color: "text-weak",
														}),
													]),
												],
											)
										: telemetryError
											? ui.frame(
													{
														...(!split
															? { key: ENV_LIST_KEY, focusable: true }
															: {}),
														direction: "col",
														w: "full",
														grow: 1,
														minH: 0,
														px: 8,
														py: 8,
														fill: "bg-weak",
														border: "border-weak",
														borderWidth: 1,
														radius: 6,
													},
													[
														ui.text(telemetryError, {
															size: 12,
															color: "status-warning",
														}),
													],
												)
											: appStats.length === 0
												? ui.frame(
														{
															...(!split
																? { key: ENV_LIST_KEY, focusable: true }
																: {}),
															direction: "col",
															w: "full",
															grow: 1,
															minH: 0,
															px: 8,
															py: 8,
															fill: "bg-weak",
															border: "border-weak",
															borderWidth: 1,
															radius: 6,
														},
														[
															ui.text(
																"No running container stats reported for this application.",
																{ size: 12, color: "text-weak" },
															),
														],
													)
												: ui.frame(
														{
															...(!split
																? { key: ENV_LIST_KEY, focusable: true }
																: {}),
															direction: "col",
															w: "full",
															grow: 1,
															minH: 0,
															gap: 2,
															px: 6,
															py: 6,
															fill: "bg-weak",
															border: "border-weak",
															borderWidth: 1,
															radius: 6,
															scrollY: true,
														},
														appStats.map((stat) => {
															const navKey = `stat:${stat.name}`;
															const isActive = navKey === statActiveKey;
															const rowKey = `env-app-stat:${openedApp.id}:${stat.name}`;
															const menuAnchorKey = `${rowKey}:menu`;
															const memRatio =
																stat.memoryLimitBytes > 0
																	? Math.min(
																			100,
																			(stat.memoryBytes /
																				stat.memoryLimitBytes) *
																				100,
																		)
																	: 0;
															return ui.frame(
																{
																	key: rowKey,
																	direction: "col",
																	w: "full",
																	px: 8,
																	py: 6,
																	gap: 4,
																	radius: 4,
																	hoverGroup: true,
																	fill: isActive
																		? "surface-selected"
																		: undefined,
																	hover: isActive ? undefined : "surface-hover",
																	onHover: handleEnvRowHover(
																		view,
																		"app-stats",
																		navKey,
																	),
																	onPress: view.Handler(() => {
																		handleEnvRowClick(
																			"app-stats",
																			navKey,
																			statActiveKey,
																			() =>
																				openTelemetryStatMenu(stat, {
																					anchorKey: rowKey,
																				}),
																		);
																	}),
																	onContextMenu: view.Handler((ev) => {
																		activeEnvKeys["app-stats"] = navKey;
																		openTelemetryStatMenu(stat, {
																			anchorKey: rowKey,
																			x: ev.x,
																			y: ev.y,
																		});
																	}),
																},
																[
																	ui.row(
																		{ w: "full", gap: 6, align: "center" },
																		[
																			ui.text(
																				formatContainerDisplayName(stat),
																				{
																					size: 12,
																					weight: isActive
																						? "semibold"
																						: "regular",
																					color: isActive
																						? "text-strong"
																						: "text-base",
																					mono: !stat.service,
																					truncate: true,
																					grow: 1,
																					minW: 0,
																				},
																			),
																			ui.text(
																				`CPU ${stat.cpuPercent.toFixed(1)}%`,
																				{
																					size: 10,
																					mono: true,
																					color: "text-weaker",
																				},
																			),
																			ui.text(
																				stat.memoryLimitBytes > 0
																					? `${formatBytes(stat.memoryBytes)} / ${formatBytes(stat.memoryLimitBytes)}`
																					: formatBytes(stat.memoryBytes),
																				{
																					size: 10,
																					mono: true,
																					color: "text-weaker",
																				},
																			),
																			renderEnvRowMenuButton(
																				view,
																				menuAnchorKey,
																				isActive,
																				() => {
																					activeEnvKeys["app-stats"] = navKey;
																					openTelemetryStatMenu(stat, {
																						anchorKey: menuAnchorKey,
																					});
																				},
																			),
																		],
																	),
																	stat.memoryLimitBytes > 0
																		? ui.progressBar({
																				value: memRatio,
																				max: 100,
																				tone:
																					memRatio > 85
																						? "danger"
																						: memRatio > 65
																							? "warning"
																							: "success",
																				height: 4,
																			})
																		: null,
																],
															);
														}),
													);

					return ui.col(
						{
							w: "full",
							grow: 1,
							minW: 0,
							minH: 0,
							gap: 10,
						},
						[
							ui.frame(
								{
									direction: "row",
									w: "full",
									px: 8,
									py: 6,
									gap: 6,
									align: "center",
									fill: "bg-weak",
									border: "border-weak",
									borderWidth: 1,
									radius: 6,
								},
								[
									!split
										? ui.button({
												text: "Apps",
												icon: "arrow-left",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() => {
													openedAppId = "";
													detailOutputOpen = false;
													changed.Fire();
													focusEnvActiveList();
												}),
											})
										: null,
									ui.text(isRunning ? "●" : "◦", {
										size: 10,
										color: isRunning ? "status-success" : "text-weaker",
									}),
									ui.text(openedApp.id, {
										size: 13,
										weight: "semibold",
										color: "text-strong",
										truncate: true,
										grow: 1,
										minW: 0,
									}),
									ui.badge({
										text: openedApp.status,
										variant: statusBadgeVariant(openedApp.status),
									}),
									ui.badge({
										text: openedApp.kind,
										variant: "neutral",
									}),
									openedApp.ownedCount > 0
										? ui.badge({
												text: `${openedApp.ownedCount} owned`,
												variant: "accent",
											})
										: null,
									openUrl
										? ui.iconButton({
												icon: "globe",
												label: `Open ${openUrl} in browser`,
												help: `Open ${openUrl} in browser`,
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() =>
													openAppInBrowser(openedApp),
												),
											})
										: null,
									canExecute && target
										? ui.iconButton({
												icon: "terminal",
												label: `Execute ${target.id}`,
												help: `Execute ${openedApp.id}:${target.id} (${target.action})`,
												size: "small",
												variant: "ghost",
												disabled: actionBusy,
												onPress: view.Handler(() =>
													runTargetWithChildOutput(
														openedApp,
														target.id,
														"env_execute",
													),
												),
											})
										: null,
									canLogs
										? ui.iconButton({
												icon: "file",
												label: `Logs · ${openedApp.id}`,
												help: "View app logs",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() =>
													switchAppDetailSubTab("logs", openedApp),
												),
											})
										: null,
									canStop
										? ui.iconButton({
												icon: "stop",
												label: `Stop ${openedApp.id}`,
												help: `Stop ${openedApp.id}`,
												size: "small",
												variant: "ghost",
												disabled: actionBusy,
												onPress: view.Handler(() =>
													runAppAction(
														`Stop ${openedApp.id}`,
														"env_stop",
														{
															app: openedApp.id,
															...(openedApp.repository
																? { repository: openedApp.repository }
																: {}),
														},
														"apps",
													),
												),
											})
										: null,
									canStatus
										? ui.iconButton({
												icon: "refresh",
												label: "Refresh status",
												help: "Refresh environment status",
												size: "small",
												variant: "ghost",
												disabled: actionBusy,
												onPress: view.Handler(() =>
													runAppAction(
														"Environment Status",
														"env_status",
														{},
														"apps",
													),
												),
											})
										: null,
									split
										? ui.iconButton({
												icon: "close",
												label: "Close detail",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() => {
													openedAppId = "";
													detailOutputOpen = false;
													changed.Fire();
													focusEnvActiveList();
												}),
											})
										: null,
								],
							),
							openedApp.repository
								? ui.row({ w: "full", px: 4, gap: 6, align: "center" }, [
										ui.text(openedApp.repository, {
											size: 11,
											mono: true,
											color: "text-weaker",
											truncate: true,
											grow: 1,
											minW: 0,
										}),
										ui.iconButton({
											icon: "copy",
											label: "Copy repository path",
											help: "Copy repository path",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												System.CopyText(openedApp.repository);
												Toast.Success("Environment", "Copied repository path");
											}),
										}),
									])
								: null,
							ui.row({ w: "full", gap: 6, align: "center" }, [
								ui.segmented({
									value: appDetailSubTab,
									items: [
										{ id: "targets", label: "Targets" },
										{ id: "endpoints", label: "Endpoints" },
										{ id: "logs", label: "Logs" },
										{ id: "stats", label: "Stats" },
									],
									onChange: view.Handler((ev) => {
										const next: AppDetailSubTab =
											ev.value === "endpoints" ||
											ev.value === "logs" ||
											ev.value === "stats"
												? ev.value
												: "targets";
										switchAppDetailSubTab(next, openedApp);
									}),
								}),
								ui.spacer(),
								appDetailSubTab === "logs" && appLogsContent
									? ui.iconButton({
											icon: "copy",
											label: "Copy logs",
											help: "Copy logs",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												System.CopyText(appLogsContent);
												Toast.Success("Environment", "Copied logs");
											}),
										})
									: null,
								appDetailSubTab === "logs"
									? ui.iconButton({
											icon: "refresh",
											label: "Refresh logs",
											help: "Refresh logs",
											size: "small",
											variant: "ghost",
											disabled: appLogsLoading,
											onPress: view.Handler(() => loadAppLogs(openedApp)),
										})
									: null,
								appDetailSubTab === "stats"
									? ui.iconButton({
											icon: "refresh",
											label: "Refresh stats",
											help: "Refresh container stats",
											size: "small",
											variant: "ghost",
											disabled: telemetryLoading,
											onPress: view.Handler(() => loadTelemetry()),
										})
									: null,
							]),
							subTabBody,
						],
					);
				})()
			: null;

		if (split && detailColumn) {
			return ui.row({ w: "full", grow: 1, minH: 0, pad: 10, gap: 10 }, [
				listColumn,
				detailColumn,
			]);
		}
		return ui.col({ w: "full", grow: 1, minH: 0, pad: 10, gap: 8 }, [
			detailColumn ?? listColumn,
		]);
	}

	function renderProviderTab(view: View, directory: string): UiNode {
		const activeKey = resolveActiveKey(
			providerItems.map((item, idx) => `provider:${item.id || idx}`),
			activeEnvKeys.provider ?? "",
		);
		if (activeKey && !activeEnvKeys.provider) {
			activeEnvKeys.provider = activeKey;
		}
		if (!providerLoading && !providerError && providerItems.length > 0) {
			envActiveListMounted = true;
		}
		return ui.col({ w: "full", grow: 1, minH: 0, pad: 10, gap: 8 }, [
			ui.row({ w: "full", gap: 8, align: "center" }, [
				ui.segmented({
					value: providerSubTab,
					items: [
						{ id: "issues", label: "Issues" },
						{ id: "changes", label: "Changes" },
						{ id: "pipelines", label: "Pipelines" },
					],
					onChange: view.Handler((ev) => {
						const next =
							ev.value === "changes" || ev.value === "pipelines"
								? ev.value
								: "issues";
						providerSubTab = next;
						loadProvider(directory, next);
						focusEnvActiveList();
					}),
				}),
				ui.spacer(),
				providerMatch
					? ui.badge({
							text: `${providerMatch.provider}:${providerMatch.reference}`,
							variant: "neutral",
						})
					: null,
			]),
			providerLoading
				? ui.row({ gap: 6, align: "center", py: 8 }, [
						ui.loader({ size: 12 }),
						ui.text(`Loading ${providerSubTab}…`, {
							size: 12,
							color: "text-weak",
						}),
					])
				: providerError
					? ui.text(providerError, {
							size: 12,
							color: "status-warning",
							wrap: true,
						})
					: providerItems.length === 0
						? ui.text(`No ${providerSubTab} found.`, {
								size: 12,
								color: "text-weak",
							})
						: ui.frame(
								{
									key: ENV_LIST_KEY,
									focusable: true,
									direction: "col",
									w: "full",
									grow: 1,
									minH: 0,
									gap: 1,
									px: 6,
									py: 6,
									fill: "bg-weak",
									border: "border-weak",
									borderWidth: 1,
									radius: 6,
									scrollY: true,
								},
								providerItems.map((item, idx) => {
									const navKey = `provider:${item.id || idx}`;
									const isActive = navKey === activeKey;
									const rowKey = `env-provider:${item.id || idx}`;
									const menuAnchorKey = `${rowKey}:menu`;
									const meta = [item.author, item.subtitle]
										.filter(Boolean)
										.join(" · ");
									return ui.frame(
										{
											key: rowKey,
											direction: "row",
											w: "full",
											pl: 8,
											pr: 6,
											py: 5,
											gap: 6,
											align: "center",
											radius: 4,
											hoverGroup: true,
											fill: isActive ? "surface-selected" : undefined,
											hover: isActive ? undefined : "surface-hover",
											help: meta ? `${item.title} (${meta})` : item.title,
											onHover: handleEnvRowHover(view, "provider", navKey),
											onPress: view.Handler(() => {
												handleEnvRowClick("provider", navKey, activeKey, () => {
													if (item.url) System.OpenExternal(item.url);
												});
											}),
											onContextMenu: view.Handler((ev) => {
												activeEnvKeys.provider = navKey;
												openProviderItemMenu(item, {
													anchorKey: rowKey,
													x: ev.x,
													y: ev.y,
												});
											}),
										},
										[
											item.id
												? ui.text(`#${item.id}`, {
														size: 11,
														mono: true,
														color: "text-weaker",
													})
												: null,
											ui.text(item.title, {
												size: 12,
												weight: isActive ? "semibold" : "regular",
												color: isActive ? "text-strong" : "text-base",
												truncate: true,
												grow: 1,
												minW: 0,
											}),
											meta
												? ui.text(meta, {
														size: 10,
														color: "text-weaker",
														truncate: true,
													})
												: null,
											ui.badge({
												text: item.state,
												variant: statusBadgeVariant(item.state),
											}),
											renderEnvRowMenuButton(
												view,
												menuAnchorKey,
												isActive,
												() => {
													activeEnvKeys.provider = navKey;
													openProviderItemMenu(item, {
														anchorKey: menuAnchorKey,
													});
												},
											),
										],
									);
								}),
							),
		]);
	}

	function renderHistoryTab(view: View): UiNode {
		const activeKey = resolveActiveKey(
			historyRows.map((row, idx) => `history:${row.id || idx}`),
			activeEnvKeys.history ?? "",
		);
		if (activeKey && !activeEnvKeys.history) {
			activeEnvKeys.history = activeKey;
		}
		if (!historyLoading && !historyError && historyRows.length > 0) {
			envActiveListMounted = true;
		}
		return ui.col({ w: "full", grow: 1, minH: 0, pad: 10, gap: 8 }, [
			ui.row({ w: "full", align: "center" }, [
				ui.text("Operation Receipts", {
					size: 12,
					weight: "semibold",
					color: "text-strong",
				}),
			]),
			historyLoading
				? ui.row({ gap: 6, align: "center", py: 8 }, [
						ui.loader({ size: 12 }),
						ui.text("Loading history…", { size: 12, color: "text-weak" }),
					])
				: historyError
					? ui.text(historyError, { size: 12, color: "status-danger" })
					: historyRows.length === 0
						? ui.text("No recorded operations yet.", {
								size: 12,
								color: "text-weak",
							})
						: ui.frame(
								{
									key: ENV_LIST_KEY,
									focusable: true,
									direction: "col",
									w: "full",
									grow: 1,
									minH: 0,
									gap: 1,
									px: 6,
									py: 6,
									fill: "bg-weak",
									border: "border-weak",
									borderWidth: 1,
									radius: 6,
									scrollY: true,
								},
								historyRows.map((row, idx) => {
									const navKey = `history:${row.id || idx}`;
									const isActive = navKey === activeKey;
									const rowKey = `env-history:${row.id || idx}`;
									const menuAnchorKey = `${rowKey}:menu`;
									return ui.frame(
										{
											key: rowKey,
											direction: "row",
											w: "full",
											pl: 8,
											pr: 6,
											py: 5,
											gap: 6,
											align: "center",
											radius: 4,
											hoverGroup: true,
											fill: isActive ? "surface-selected" : undefined,
											hover: isActive ? undefined : "surface-hover",
											help: row.summary
												? `${row.action} · ${row.target}\n${row.summary}`
												: `${row.action} · ${row.target}`,
											onHover: handleEnvRowHover(view, "history", navKey),
											onPress: view.Handler(() => {
												handleEnvRowClick("history", navKey, activeKey, () =>
													openHistoryRowMenu(row, { anchorKey: rowKey }),
												);
											}),
											onContextMenu: view.Handler((ev) => {
												activeEnvKeys.history = navKey;
												openHistoryRowMenu(row, {
													anchorKey: rowKey,
													x: ev.x,
													y: ev.y,
												});
											}),
										},
										[
											ui.badge({
												text: row.status,
												variant: statusBadgeVariant(row.status),
											}),
											ui.text(`${row.action} · ${row.target}`, {
												size: 12,
												weight: isActive ? "semibold" : "regular",
												color: isActive ? "text-strong" : "text-base",
												truncate: true,
												grow: 1,
												minW: 0,
											}),
											row.startedAt
												? ui.text(row.startedAt, {
														size: 10,
														mono: true,
														color: "text-weaker",
													})
												: null,
											renderEnvRowMenuButton(
												view,
												menuAnchorKey,
												isActive,
												() => {
													activeEnvKeys.history = navKey;
													openHistoryRowMenu(row, {
														anchorKey: menuAnchorKey,
													});
												},
											),
										],
									);
								}),
							),
		]);
	}

	function telemetryAppOptions(
		query = "",
	): Array<{ readonly value: string; readonly label: string }> {
		const ids: string[] = [];
		for (const app of apps) ids.push(app.id);
		for (const t of otelTraces) ids.push(t.app);
		for (const m of otelMetrics) ids.push(m.app);
		return filterTelemetryAppOptions(ids, query);
	}

	function spanBarColor(
		row: TelemetryWaterfallRow,
	): "status-danger" | "accent" {
		return row.isError ? "status-danger" : "accent";
	}

	function clearTelemetryFilters() {
		telemetrySearchEditor.SetText("");
		telemetryErrorsOnly = false;
		telemetryAppFilter = "all";
		telemetryAppPickerOpen = false;
		telemetryAppFilterEditor.SetText("");
		changed.Fire();
		focusTelemetryList();
	}

	function renderTelemetrySummaryRail(
		items: ReadonlyArray<{
			readonly label: string;
			readonly value: string;
			readonly detail?: string;
		}>,
	): UiNode {
		return ui.row(
			{ w: "full", gap: 6, align: "stretch" },
			items.map((item, idx) =>
				ui.frame(
					{
						key: `telemetry-summary-${idx}`,
						direction: "col",
						grow: 1,
						minW: 0,
						px: 8,
						py: 6,
						gap: 2,
						fill: "surface-1",
						border: "border-weak",
						borderWidth: 1,
						radius: 6,
					},
					[
						ui.text(item.label, {
							size: 10,
							color: "text-weaker",
							truncate: true,
						}),
						ui.row({ w: "full", gap: 4, align: "center" }, [
							ui.text(item.value, {
								size: 13,
								mono: true,
								tabular: true,
								weight: "semibold",
								color: "text-strong",
								truncate: true,
							}),
							item.detail
								? ui.text(item.detail, {
										size: 10,
										mono: true,
										color: "text-weak",
										truncate: true,
									})
								: null,
						]),
					],
				),
			),
		);
	}

	function renderTelemetryLoading(message: string): UiNode {
		return ui.frame(
			{
				key: TELEMETRY_LIST_KEY,
				focusable: true,
				direction: "row",
				w: "full",
				px: 10,
				py: 10,
				align: "center",
				fill: "bg-weak",
				border: "border-weak",
				borderWidth: 1,
				radius: 6,
			},
			[
				ui.loader({ size: 12 }),
				ui.text(message, {
					size: 12,
					color: "text-weak",
				}),
			],
		);
	}

	function renderTelemetryError(
		view: View,
		message: string,
		onRetry: () => void,
	): UiNode {
		return ui.frame(
			{
				key: TELEMETRY_LIST_KEY,
				focusable: true,
				direction: "row",
				w: "full",
				px: 10,
				py: 8,
				gap: 8,
				align: "center",
				fill: "status-warning-bg",
				radius: 6,
			},
			[
				ui.icon("circle-exclamation", {
					size: 14,
					color: "status-warning",
				}),
				ui.text(message, {
					size: 12,
					color: "status-warning",
					wrap: true,
					grow: 1,
					minW: 0,
				}),
				ui.button({
					text: "Retry",
					size: "small",
					variant: "outline",
					onPress: view.Handler(() => onRetry()),
				}),
			],
		);
	}

	function renderTelemetryEmpty(
		view: View,
		title: string,
		description: string,
		showClear: boolean,
	): UiNode {
		return ui.frame(
			{
				key: TELEMETRY_LIST_KEY,
				focusable: true,
				direction: "col",
				w: "full",
				grow: 1,
				minH: 0,
				px: 10,
				py: 10,
				gap: 6,
				fill: "bg-weak",
				border: "border-weak",
				borderWidth: 1,
				radius: 6,
			},
			[
				ui.text(title, {
					size: 12,
					weight: "medium",
					color: "text-base",
				}),
				ui.text(description, {
					size: 11,
					color: "text-weak",
					wrap: true,
				}),
				showClear
					? ui.button({
							text: "Clear filters",
							size: "small",
							variant: "outline",
							onPress: view.Handler(() => clearTelemetryFilters()),
						})
					: null,
			],
		);
	}

	function openTraceRowMenu(
		trace: TelemetryTraceSummary,
		pos: EnvMenuPosition | "keyboard",
	) {
		const items: MenuEntry[] = [
			{ id: "open", title: "Inspect trace waterfall", icon: "waveform" },
			{ id: "filter-app", title: `Filter by ${trace.app}`, icon: "server" },
			{ id: "copy-id", title: "Copy trace ID", icon: "copy" },
			{ id: "refresh", title: "Refresh telemetry", icon: "refresh" },
		];
		openEnvMenuWithMode(
			pos,
			`${trace.root} (${trace.traceId.slice(0, 8)})`,
			items,
			(id) => {
				if (id === "open") {
					openTraceDetail(trace.app, trace.traceId);
				} else if (id === "filter-app") {
					telemetryAppFilter = trace.app;
					changed.Fire();
				} else if (id === "copy-id") {
					System.CopyText(trace.traceId);
					Toast.Success("Copied", `Trace ${trace.traceId.slice(0, 12)}`);
				} else if (id === "refresh") {
					loadOtelTelemetry();
				}
			},
			"telemetry",
		);
	}

	function openMetricRowMenu(
		metric: TelemetryMetricRow,
		pos: EnvMenuPosition | "keyboard",
	) {
		const metricKey = `${metric.app}:${metric.name}`;
		const isExpanded = expandedMetricKeys.has(metricKey);
		const items: MenuEntry[] = [
			{
				id: "toggle",
				title: isExpanded ? "Collapse data points" : "Expand data points",
				icon: "waveform",
			},
			{ id: "filter-app", title: `Filter by ${metric.app}`, icon: "server" },
			{ id: "copy-name", title: "Copy metric name", icon: "copy" },
			{ id: "refresh", title: "Refresh telemetry", icon: "refresh" },
		];
		openEnvMenuWithMode(
			pos,
			metric.name,
			items,
			(id) => {
				if (id === "toggle") {
					if (expandedMetricKeys.has(metricKey)) {
						expandedMetricKeys.delete(metricKey);
					} else {
						expandedMetricKeys.add(metricKey);
					}
					changed.Fire();
				} else if (id === "filter-app") {
					telemetryAppFilter = metric.app;
					changed.Fire();
				} else if (id === "copy-name") {
					System.CopyText(metric.name);
					Toast.Success("Copied", metric.name);
				} else if (id === "refresh") {
					loadOtelTelemetry();
				}
			},
			"telemetry",
		);
	}

	function renderTraceDetailView(view: View, width: number): UiNode {
		const detail = openedTraceDetail;
		const wide = width >= 720;
		const rows = detail?.rows ?? [];
		const activeSpanKey = resolveActiveKey(
			rows.map((r) => `span:${r.span.spanId}`),
			activeEnvKeys.telemetrySpan ??
				(selectedSpanId ? `span:${selectedSpanId}` : ""),
		);
		const resolvedSpanId = activeSpanKey.startsWith("span:")
			? activeSpanKey.slice("span:".length)
			: (rows[0]?.span.spanId ?? "");
		const selectedRow =
			rows.find((r) => r.span.spanId === resolvedSpanId) ?? rows[0] ?? null;
		const rootRow = rows[0] ?? null;
		const totalMs = detail?.totalDurationMs ?? 0;
		const shortTraceId =
			openedTraceId.length > 16
				? `${openedTraceId.slice(0, 8)}…${openedTraceId.slice(-4)}`
				: openedTraceId;

		let body: UiNode;
		if (openedTraceLoading && !detail) {
			body = renderTelemetryLoading("Loading trace spans…");
		} else if (openedTraceError) {
			body = renderTelemetryError(view, openedTraceError, () =>
				loadTraceDetail(openedTraceApp, openedTraceId),
			);
		} else if (!detail || rows.length === 0) {
			body = renderTelemetryEmpty(
				view,
				"No spans found for this trace.",
				"Refresh the trace or pick another trace from the list.",
				false,
			);
		} else {
			const ruler = ui.frame(
				{
					direction: "row",
					w: "full",
					px: 8,
					py: 4,
					align: "center",
					fill: "surface-1",
					border: "border-weak",
					borderWidth: 1,
					radius: 6,
				},
				[
					ui.text("0ms", {
						size: 10,
						mono: true,
						color: "text-weaker",
					}),
					ui.spacer(),
					ui.text(formatDurationMs(totalMs * 0.25), {
						size: 10,
						mono: true,
						color: "text-weaker",
					}),
					ui.spacer(),
					ui.text(formatDurationMs(totalMs * 0.5), {
						size: 10,
						mono: true,
						color: "text-weaker",
					}),
					ui.spacer(),
					ui.text(formatDurationMs(totalMs * 0.75), {
						size: 10,
						mono: true,
						color: "text-weaker",
					}),
					ui.spacer(),
					ui.text(formatDurationMs(totalMs), {
						size: 10,
						mono: true,
						color: "text-weak",
					}),
				],
			);

			const waterfallNodes: UiNode[] = [];
			rows.forEach((row, index) => {
				if (index > 0) {
					waterfallNodes.push(
						ui.divider({ key: `wf-divider-${row.span.spanId}` }),
					);
				}
				const isSelected = selectedRow?.span.spanId === row.span.spanId;
				const navKey = `span:${row.span.spanId}`;
				const barFill = spanBarColor(row);
				const indentPx = Math.min(row.depth, 8) * 12;
				waterfallNodes.push(
					ui.frame(
						{
							key: `wf-${row.span.spanId}`,
							direction: "col",
							w: "full",
							px: 6,
							py: 5,
							gap: 4,
							radius: 4,
							fill: isSelected ? "surface-selected" : undefined,
							hover: isSelected ? undefined : "surface-hover",
							border: isSelected ? "accent" : undefined,
							borderSides: isSelected ? [0, 0, 0, 2] : undefined,
							onPress: view.Handler(() => {
								selectedSpanId = row.span.spanId;
								activeEnvKeys.telemetrySpan = navKey;
								changed.Fire();
								focusTelemetryList();
							}),
						},
						[
							ui.row(
								{
									w: "full",
									pl: indentPx,
									gap: 5,
									align: "center",
								},
								[
									ui.box({
										w: 6,
										h: 6,
										radius: 3,
										fill: barFill,
									}),
									ui.text(row.span.name, {
										size: 11,
										weight: isSelected ? "semibold" : "medium",
										color: row.isError
											? "status-danger"
											: isSelected
												? "text-strong"
												: "text-base",
										truncate: true,
										grow: 1,
										minW: 0,
									}),
									row.span.serviceName
										? ui.text(row.span.serviceName, {
												size: 10,
												color: "text-weaker",
												truncate: true,
											})
										: null,
									row.span.kind
										? ui.badge({
												text: row.span.kind,
												variant: "neutral",
											})
										: null,
									ui.text(formatDurationMs(row.span.durationMs), {
										size: 10,
										mono: true,
										tabular: true,
										color: row.isError ? "status-danger" : "text-weak",
									}),
								],
							),
							ui.frame(
								{
									direction: "row",
									w: "full",
									h: 6,
									radius: 3,
									fill: "bg-base",
									align: "center",
								},
								[
									row.offsetPct > 0
										? ui.box({
												w: `${row.offsetPct}%`,
												h: 6,
											})
										: null,
									ui.box({
										w: `${row.widthPct}%`,
										h: 6,
										radius: 3,
										fill: barFill,
									}),
								],
							),
						],
					),
				);
			});

			const waterfallList = ui.frame(
				{
					key: TELEMETRY_LIST_KEY,
					focusable: true,
					direction: "col",
					w: "full",
					grow: wide ? 1 : undefined,
					minH: wide ? 0 : 120,
					maxH: wide ? undefined : 260,
					gap: 0,
					py: 4,
					fill: "bg-weak",
					border: "border-weak",
					borderWidth: 1,
					radius: 6,
					scrollY: true,
				},
				waterfallNodes,
			);
			const waterfallPanel = ui.col(
				{
					w: wide ? undefined : "full",
					grow: wide ? 1 : undefined,
					minW: 0,
					minH: 0,
					gap: 4,
				},
				[ruler, waterfallList],
			);
			const inspector = selectedRow
				? renderSpanInspector(view, detail, selectedRow, wide)
				: null;
			const panels = inspector ? [waterfallPanel, inspector] : [waterfallPanel];
			body = wide
				? ui.row({ w: "full", grow: 1, minH: 0, gap: 8 }, panels)
				: ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, panels);
		}

		return ui.col({ w: "full", grow: 1, minH: 0, px: 10, py: 8, gap: 8 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.iconButton({
					icon: "arrow-left",
					label: "Back to traces",
					help: "Back to traces (Esc)",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => closeTraceDetail()),
				}),
				ui.col({ grow: 1, minW: 0, gap: 2 }, [
					ui.row({ w: "full", gap: 6, align: "center" }, [
						ui.text(
							rootRow?.span.name ?? `Trace ${openedTraceId.slice(0, 12)}`,
							{
								size: 12,
								weight: "semibold",
								color: "text-strong",
								truncate: true,
								grow: 1,
								minW: 0,
							},
						),
						ui.badge({ text: openedTraceApp, variant: "neutral" }),
						detail
							? ui.badge({
									text: formatDurationMs(detail.totalDurationMs),
									variant: "neutral",
								})
							: null,
						detail && detail.errorCount > 0
							? ui.badge({
									text: `${detail.errorCount} err`,
									variant: "danger",
								})
							: null,
					]),
					ui.row({ w: "full", gap: 6, align: "center" }, [
						ui.text(`trace ${shortTraceId}`, {
							size: 10,
							mono: true,
							color: "text-weaker",
							truncate: true,
							grow: 1,
							minW: 0,
						}),
						detail
							? ui.text(
									`${detail.spanCount} span${detail.spanCount === 1 ? "" : "s"} · ${formatTelemetryTime(detail.startTime)}`,
									{ size: 10, mono: true, color: "text-weaker" },
								)
							: null,
					]),
				]),
				ui.iconButton({
					icon: "copy",
					label: "Copy trace ID",
					help: "Copy trace ID",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						System.CopyText(openedTraceId);
						Toast.Success("Copied", openedTraceId);
					}),
				}),
				ui.iconButton({
					icon: "refresh",
					label: "Refresh trace",
					help: "Refresh trace",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() =>
						loadTraceDetail(openedTraceApp, openedTraceId),
					),
				}),
			]),
			ui.divider(),
			body,
		]);
	}

	function renderSpanInspector(
		view: View,
		detail: TelemetryTraceDetail,
		row: TelemetryWaterfallRow,
		wide: boolean,
	): UiNode {
		const span = row.span;
		const statusLabel = formatSpanStatus(span.status);
		const attrEntries = Object.entries(span.attributes);
		return ui.frame(
			{
				direction: "col",
				w: wide ? undefined : "full",
				grow: 1,
				minW: 0,
				minH: wide ? 0 : 100,
				gap: 6,
				px: 8,
				py: 8,
				fill: "surface-1",
				border: "border-weak",
				borderWidth: 1,
				radius: 6,
				scrollY: true,
			},
			[
				ui.row({ w: "full", gap: 6, align: "center" }, [
					ui.text(span.name, {
						size: 12,
						weight: "semibold",
						color: "text-strong",
						truncate: true,
						grow: 1,
						minW: 0,
					}),
					ui.badge({
						text: statusLabel,
						variant:
							statusLabel === "error"
								? "danger"
								: statusLabel === "ok"
									? "success"
									: "neutral",
					}),
					span.kind ? ui.badge({ text: span.kind, variant: "neutral" }) : null,
					ui.iconButton({
						icon: "copy",
						label: "Copy span ID",
						size: "small",
						variant: "ghost",
						onPress: view.Handler(() => {
							System.CopyText(span.spanId);
							Toast.Success("Copied", `Span ${span.spanId}`);
						}),
					}),
				]),
				span.statusMessage
					? ui.frame(
							{
								direction: "row",
								w: "full",
								px: 8,
								py: 5,
								fill: "status-danger-bg",
								radius: 4,
							},
							[
								ui.text(span.statusMessage, {
									size: 11,
									color: "status-danger",
									wrap: true,
								}),
							],
						)
					: null,
				ui.col({ w: "full", gap: 3 }, [
					ui.row({ w: "full", gap: 8 }, [
						ui.text("Service", { size: 10, color: "text-weaker", w: 82 }),
						ui.text(span.serviceName || detail.app, {
							size: 11,
							mono: true,
							color: "text-base",
							truncate: true,
						}),
					]),
					ui.row({ w: "full", gap: 8 }, [
						ui.text("Started after", {
							size: 10,
							color: "text-weaker",
							w: 82,
						}),
						ui.text(`+${formatDurationMs(row.offsetMs)}`, {
							size: 11,
							mono: true,
							color: "text-base",
						}),
					]),
					ui.row({ w: "full", gap: 8 }, [
						ui.text("Duration", { size: 10, color: "text-weaker", w: 82 }),
						ui.text(
							`${formatDurationMs(span.durationMs)} · ${formatTelemetryTime(span.startTime)} → ${formatTelemetryTime(span.endTime)}`,
							{ size: 11, mono: true, color: "text-base", wrap: true },
						),
					]),
					ui.row({ w: "full", gap: 8 }, [
						ui.text("Span ID", { size: 10, color: "text-weaker", w: 82 }),
						ui.text(
							span.parentSpanId
								? `${span.spanId} (parent ${span.parentSpanId})`
								: `${span.spanId} (root)`,
							{ size: 11, mono: true, color: "text-weak", wrap: true },
						),
					]),
				]),
				ui.divider(),
				ui.text(`Attributes (${attrEntries.length})`, {
					size: 11,
					weight: "semibold",
					color: "text-weak",
				}),
				attrEntries.length === 0
					? ui.text("No span attributes recorded.", {
							size: 11,
							color: "text-weaker",
						})
					: ui.col(
							{ w: "full", gap: 3 },
							attrEntries.map(([k, v]) =>
								ui.row({ w: "full", gap: 8, align: "start" }, [
									ui.text(k, {
										size: 10,
										mono: true,
										color: "text-weak",
										w: 130,
										truncate: true,
									}),
									ui.text(v, {
										size: 10,
										mono: true,
										color: "text-strong",
										grow: 1,
										minW: 0,
										wrap: true,
									}),
								]),
							),
						),
				span.events.length > 0 ? ui.divider() : null,
				span.events.length > 0
					? ui.text(`Events (${span.events.length})`, {
							size: 11,
							weight: "semibold",
							color: "text-weak",
						})
					: null,
				span.events.length > 0
					? ui.col(
							{ w: "full", gap: 4 },
							span.events.map((ev, idx) => {
								const evOffset = Math.max(0, ev.time - detail.startTime);
								const evAttrs = Object.entries(ev.attributes);
								return ui.frame(
									{
										key: `ev-${span.spanId}-${idx}`,
										direction: "col",
										w: "full",
										px: 6,
										py: 4,
										gap: 2,
										fill: "bg-weak",
										radius: 4,
									},
									[
										ui.row({ w: "full", gap: 6, align: "center" }, [
											ui.text(`+${formatDurationMs(evOffset)}`, {
												size: 10,
												mono: true,
												color: "text-weaker",
											}),
											ui.text(ev.name, {
												size: 11,
												weight: "medium",
												color: "text-strong",
												truncate: true,
											}),
										]),
										evAttrs.length > 0
											? ui.text(
													evAttrs.map(([k, v]) => `${k}=${v}`).join("  "),
													{
														size: 10,
														mono: true,
														color: "text-weak",
														wrap: true,
													},
												)
											: null,
									],
								);
							}),
						)
					: null,
			],
		);
	}

	function renderTelemetryFilterBar(
		view: View,
		placeholder: string,
		width: number,
		options?: {
			readonly showErrorsFilter?: boolean;
			readonly errorTraceCount?: number;
		},
	): UiNode {
		const allOptions = telemetryAppOptions();
		const selectedApp = allOptions.some((o) => o.value === telemetryAppFilter)
			? telemetryAppFilter
			: "all";
		const selectedLabel = selectedApp === "all" ? "All apps" : selectedApp;
		const appQuery = telemetryAppFilterEditor.Text();
		const filteredOptions = telemetryAppPickerOpen
			? telemetryAppOptions(appQuery)
			: [];
		const clampedIdx =
			filteredOptions.length > 0
				? Math.max(
						0,
						Math.min(filteredOptions.length - 1, telemetryAppPickerIndex),
					)
				: 0;
		const hasQuery = telemetrySearchEditor.Text().length > 0;
		const errCount = options?.errorTraceCount ?? 0;
		const wide = width >= 420;

		const appPicker = ui.frame(
			{
				direction: "row",
				w: 148,
				h: 28,
				px: 8,
				gap: 5,
				align: "center",
				fill: telemetryAppPickerOpen ? "surface-selected" : "surface-1",
				hover: telemetryAppPickerOpen ? undefined : "surface-hover",
				border: telemetryAppPickerOpen ? "border-strong" : "border-weak",
				borderWidth: 1,
				radius: 6,
				help: "Filter by app (searchable)",
				onPress: view.Handler(() => {
					telemetryAppPickerOpen = !telemetryAppPickerOpen;
					telemetryAppPickerIndex = 0;
					if (telemetryAppPickerOpen) {
						telemetryAppFilterEditor.SetText("");
						cancelEnvPendingFocus();
						changed.Fire();
						task.delay(0.02, () => {
							if (telemetryAppPickerOpen) {
								telemetryAppFilterEditor.Focus();
							}
						});
					} else {
						telemetryAppFilterEditor.SetText("");
						changed.Fire();
						focusTelemetryList();
					}
				}),
			},
			[
				ui.icon("server", {
					size: 12,
					color: selectedApp !== "all" ? "accent" : "icon-weak",
				}),
				ui.text(selectedLabel, {
					size: 11,
					weight: selectedApp !== "all" ? "semibold" : "regular",
					color: selectedApp !== "all" ? "text-strong" : "text-base",
					truncate: true,
					grow: 1,
					minW: 0,
				}),
				ui.text(telemetryAppPickerOpen ? "▴" : "▾", {
					size: 10,
					color: "text-weaker",
				}),
			],
		);

		const searchField = ui.field({
			editor: telemetrySearchEditor,
			placeholder,
			h: 28,
			grow: 1,
			minW: 0,
		});
		const clearSearch = hasQuery
			? ui.iconButton({
					icon: "close",
					label: "Clear search",
					help: "Clear search",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						telemetrySearchEditor.SetText("");
						changed.Fire();
					}),
				})
			: null;
		const errorsChip = options?.showErrorsFilter
			? ui.frame(
					{
						direction: "row",
						h: 28,
						px: 8,
						gap: 5,
						align: "center",
						fill: telemetryErrorsOnly ? "status-danger-bg" : "surface-1",
						hover: telemetryErrorsOnly ? undefined : "surface-hover",
						border: telemetryErrorsOnly ? "status-danger" : "border-weak",
						borderWidth: 1,
						radius: 6,
						help: telemetryErrorsOnly
							? "Showing error traces only (click to show all)"
							: "Show error traces only",
						onPress: view.Handler(() => {
							telemetryErrorsOnly = !telemetryErrorsOnly;
							changed.Fire();
							focusTelemetryList();
						}),
					},
					[
						ui.box({
							w: 6,
							h: 6,
							radius: 3,
							fill:
								telemetryErrorsOnly || errCount > 0
									? "status-danger"
									: "text-weaker",
						}),
						ui.text(errCount > 0 ? `Errors (${errCount})` : "Errors", {
							size: 11,
							weight: telemetryErrorsOnly ? "semibold" : "regular",
							color: telemetryErrorsOnly ? "status-danger" : "text-base",
						}),
					],
				)
			: null;

		return ui.col({ w: "full", gap: 6 }, [
			wide
				? ui.row({ w: "full", gap: 6, align: "center" }, [
						appPicker,
						searchField,
						clearSearch,
						errorsChip,
					])
				: ui.col({ w: "full", gap: 6 }, [
						ui.row({ w: "full", gap: 6, align: "center" }, [
							appPicker,
							errorsChip,
						]),
						ui.row({ w: "full", gap: 6, align: "center" }, [
							searchField,
							clearSearch,
						]),
					]),
			telemetryAppPickerOpen
				? ui.frame(
						{
							direction: "col",
							w: "full",
							px: 8,
							py: 6,
							gap: 6,
							fill: "surface-1",
							border: "border-strong",
							borderWidth: 1,
							radius: 6,
						},
						[
							ui.row({ w: "full", gap: 6, align: "center" }, [
								ui.field({
									editor: telemetryAppFilterEditor,
									placeholder: "Search apps…",
									h: 28,
									grow: 1,
									minW: 0,
								}),
								appQuery.length > 0
									? ui.iconButton({
											icon: "close",
											label: "Clear app filter search",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												telemetryAppFilterEditor.SetText("");
												telemetryAppPickerIndex = 0;
												changed.Fire();
											}),
										})
									: null,
								ui.iconButton({
									icon: "close",
									label: "Close app picker",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => {
										telemetryAppPickerOpen = false;
										telemetryAppFilterEditor.SetText("");
										changed.Fire();
										focusTelemetryList();
									}),
								}),
							]),
							filteredOptions.length === 0
								? ui.text("No matching apps.", {
										size: 11,
										color: "text-weak",
									})
								: ui.frame(
										{
											direction: "col",
											w: "full",
											maxH: 180,
											gap: 2,
											scrollY: true,
										},
										filteredOptions.map((opt, idx) => {
											const isCurrent = opt.value === selectedApp;
											const isFocused = idx === clampedIdx;
											return ui.frame(
												{
													key: `telemetry-app-opt-${opt.value}`,
													direction: "row",
													w: "full",
													px: 8,
													py: 5,
													gap: 6,
													align: "center",
													radius: 4,
													fill: isFocused ? "surface-selected" : undefined,
													hover: isFocused ? undefined : "surface-hover",
													onHover: view.Handler((ev) => {
														if (ev.entered && telemetryAppPickerIndex !== idx) {
															telemetryAppPickerIndex = idx;
															changed.Fire();
														}
													}),
													onPress: view.Handler(() => {
														telemetryAppFilter = opt.value;
														telemetryAppPickerOpen = false;
														telemetryAppFilterEditor.SetText("");
														changed.Fire();
														focusTelemetryList();
													}),
												},
												[
													ui.text(opt.label, {
														size: 11,
														weight: isCurrent ? "semibold" : "regular",
														color: isCurrent
															? "accent"
															: isFocused
																? "text-strong"
																: "text-base",
														truncate: true,
														grow: 1,
														minW: 0,
													}),
													isCurrent
														? ui.text("✓", {
																size: 11,
																color: "accent",
															})
														: null,
												],
											);
										}),
									),
						],
					)
				: null,
		]);
	}

	function renderTelemetryTracesTab(view: View, width: number): UiNode {
		if (openedTraceId) {
			return renderTraceDetailView(view, width);
		}
		const query = telemetrySearchEditor.Text();
		const matchingAppAndQuery = filterTelemetryTraces(
			otelTraces,
			telemetryAppFilter,
			query,
		);
		const errorTraceCount = matchingAppAndQuery.filter(
			(t) => t.errors > 0,
		).length;
		const filtered = telemetryErrorsOnly
			? matchingAppAndQuery.filter((t) => t.errors > 0)
			: matchingAppAndQuery;
		const stats = summarizeTelemetryTraces(otelTraces, telemetryAppFilter);
		const activeFilters =
			telemetryAppFilter !== "all" || query.length > 0 || telemetryErrorsOnly;
		const keys = filtered.map((t) => `trace:${t.app}:${t.traceId}`);
		const activeKey = resolveActiveKey(
			keys,
			activeEnvKeys.telemetryTraces ?? "",
		);
		if (activeKey && !activeEnvKeys.telemetryTraces) {
			activeEnvKeys.telemetryTraces = activeKey;
		}
		const traceNodes: UiNode[] = [];
		filtered.forEach((trace, index) => {
			const navKey = `trace:${trace.app}:${trace.traceId}`;
			const rowKey = `trace-row-${trace.app}-${trace.traceId}`;
			const menuAnchorKey = `${rowKey}:menu`;
			const isActive = activeKey === navKey;
			if (index > 0) {
				traceNodes.push(
					ui.divider({ key: `trace-divider-${trace.app}-${trace.traceId}` }),
				);
			}
			traceNodes.push(
				ui.frame(
					{
						key: rowKey,
						direction: "col",
						w: "full",
						px: 10,
						py: 7,
						gap: 3,
						hoverGroup: true,
						fill: isActive ? "surface-selected" : undefined,
						hover: isActive ? undefined : "surface-hover",
						border: isActive ? "accent" : undefined,
						borderSides: isActive ? [0, 0, 0, 2] : undefined,
						onHover: handleEnvRowHover(view, "telemetryTraces", navKey),
						onPress: view.Handler(() => {
							activeEnvKeys.telemetryTraces = navKey;
							openTraceDetail(trace.app, trace.traceId);
						}),
						onContextMenu: view.Handler((ev) => {
							activeEnvKeys.telemetryTraces = navKey;
							openTraceRowMenu(trace, {
								anchorKey: rowKey,
								x: ev.x,
								y: ev.y,
							});
						}),
					},
					[
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.box({
								w: 6,
								h: 6,
								radius: 3,
								fill: trace.errors > 0 ? "status-danger" : "status-success",
							}),
							ui.text(trace.root, {
								size: 12,
								weight: isActive ? "semibold" : "medium",
								color: "text-strong",
								truncate: true,
								grow: 1,
								minW: 0,
							}),
							trace.errors > 0
								? ui.badge({
										text: `${trace.errors} err`,
										variant: "danger",
									})
								: null,
							ui.text(formatDurationMs(trace.durationMs), {
								size: 11,
								mono: true,
								tabular: true,
								weight: "medium",
								color: "text-strong",
							}),
							renderEnvRowMenuButton(view, menuAnchorKey, isActive, () => {
								activeEnvKeys.telemetryTraces = navKey;
								openTraceRowMenu(trace, {
									anchorKey: menuAnchorKey,
								});
							}),
						]),
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.text(trace.app, {
								size: 10,
								weight: "medium",
								color: "text-weak",
								truncate: true,
							}),
							trace.serviceName && trace.serviceName !== trace.app
								? ui.text(`· ${trace.serviceName}`, {
										size: 10,
										color: "text-weaker",
										truncate: true,
									})
								: null,
							ui.text(
								`· ${trace.spanCount} span${trace.spanCount === 1 ? "" : "s"}`,
								{ size: 10, mono: true, color: "text-weaker" },
							),
							ui.spacer(),
							ui.text(trace.traceId.slice(0, 10), {
								size: 10,
								mono: true,
								color: "text-weaker",
							}),
							ui.text(formatTelemetryTime(trace.startTime), {
								size: 10,
								mono: true,
								color: "text-weaker",
							}),
						]),
					],
				),
			);
		});

		return ui.col({ w: "full", grow: 1, minH: 0, px: 10, py: 8, gap: 8 }, [
			renderTelemetrySummaryRail([
				{ label: "Traces", value: String(stats.total) },
				{
					label: "Errors",
					value: String(stats.errorTraces),
					detail: `· ${formatTelemetryErrorRate(stats.errorRatePct)}`,
				},
				{
					label: "P95",
					value: stats.total > 0 ? formatDurationMs(stats.p95DurationMs) : "—",
				},
			]),
			renderTelemetryFilterBar(view, "Search traces, spans, trace ID…", width, {
				showErrorsFilter: true,
				errorTraceCount,
			}),
			otelLoading && otelTraces.length === 0
				? renderTelemetryLoading("Loading OTel traces…")
				: otelError
					? renderTelemetryError(view, otelError, () => loadOtelTelemetry())
					: filtered.length === 0
						? renderTelemetryEmpty(
								view,
								otelTraces.length === 0
									? otelAppsActive === 0
										? "No active OTel receivers yet."
										: "No OTel traces recorded yet."
									: "No traces match the current filter.",
								otelTraces.length === 0
									? "Start an app with telemetry enabled to capture OTLP traces across all apps."
									: "Try clearing the search query or switching the app filter to All apps.",
								activeFilters,
							)
						: ui.frame(
								{
									key: TELEMETRY_LIST_KEY,
									focusable: true,
									direction: "col",
									w: "full",
									grow: 1,
									minH: 0,
									gap: 0,
									fill: "bg-weak",
									border: "border-weak",
									borderWidth: 1,
									radius: 6,
									scrollY: true,
								},
								traceNodes,
							),
		]);
	}

	function renderTelemetryMetricsTab(view: View, width: number): UiNode {
		const query = telemetrySearchEditor.Text();
		const filtered = filterTelemetryMetrics(
			otelMetrics,
			telemetryAppFilter,
			query,
		);
		const overview = summarizeTelemetryMetrics(otelMetrics, telemetryAppFilter);
		const activeFilters = telemetryAppFilter !== "all" || query.length > 0;
		const keys = filtered.map((m) => `metric:${m.app}:${m.name}`);
		const activeKey = resolveActiveKey(
			keys,
			activeEnvKeys.telemetryMetrics ?? "",
		);
		if (activeKey && !activeEnvKeys.telemetryMetrics) {
			activeEnvKeys.telemetryMetrics = activeKey;
		}
		const metricNodes: UiNode[] = [];
		filtered.forEach((metric, index) => {
			const metricKey = `${metric.app}:${metric.name}`;
			const navKey = `metric:${metricKey}`;
			const rowKey = `metric-row-${metric.app}-${metric.name}`;
			const menuAnchorKey = `${rowKey}:menu`;
			const isActive = activeKey === navKey;
			const isExpanded = expandedMetricKeys.has(metricKey);
			const stats = summarizeTelemetryMetric(metric);
			const headline = formatMetricHeadlineValue(metric);
			const latestMeta = formatMetricLatestMeta(metric);
			const description = metric.description ?? "";
			const metricMeta = [
				metric.app,
				metric.type,
				metric.unit && metric.unit !== "1" ? metric.unit : "",
			]
				.filter(Boolean)
				.join(" · ");
			const recentPoints = [...metric.dataPoints].reverse().slice(0, 8);
			const latestDisplay =
				stats.latestValue !== null
					? formatMetricNumber(stats.latestValue, metric.unit)
					: "—";
			const averageDisplay =
				stats.averageValue !== null
					? formatMetricNumber(stats.averageValue, metric.unit)
					: "—";
			const rangeDisplay =
				stats.minValue !== null && stats.maxValue !== null
					? formatMetricRange(stats.minValue, stats.maxValue, metric.unit)
					: "—";
			const trendLabel =
				metric.type === "histogram" || metric.type === "summary"
					? "avg"
					: "value";
			let expandedNode: UiNode | null = null;
			if (isExpanded) {
				const detailNodes: UiNode[] = [];
				if (stats.seriesValues.length > 0) {
					detailNodes.push(
						ui.chart({
							key: `metric-chart-${metricKey}`,
							kind: "sparkline",
							w: "full",
							h: 36,
							height: 36,
							series: [
								{
									name: trendLabel,
									values: stats.seriesValues,
									color: "accent",
								},
							],
							label: `${metric.name} ${trendLabel} trend`,
						}),
					);
				}
				detailNodes.push(
					ui.text(
						stats.seriesValues.length > 0
							? `${trendLabel} trend · last ${stats.seriesValues.length} point${stats.seriesValues.length === 1 ? "" : "s"}`
							: "No numeric points to chart.",
						{ size: 10, mono: true, color: "text-weaker" },
					),
					ui.text(`Latest: ${latestDisplay} · Avg: ${averageDisplay}`, {
						size: 10,
						mono: true,
						color: "text-base",
						wrap: true,
					}),
					ui.text(
						`Range: ${rangeDisplay} · ${stats.pointCount} point${stats.pointCount === 1 ? "" : "s"}`,
						{ size: 10, mono: true, color: "text-base", wrap: true },
					),
					ui.divider(),
					ui.text(
						`Recent points · ${recentPoints.length} of ${metric.dataPoints.length}`,
						{ size: 10, weight: "semibold", color: "text-weak" },
					),
				);
				recentPoints.forEach((pt, idx) => {
					const attrText = Object.entries(pt.attributes)
						.map(([k, v]) => `${k}=${v}`)
						.join(" ");
					detailNodes.push(
						ui.row(
							{
								key: `pt-${metricKey}-${idx}`,
								w: "full",
								gap: 8,
								align: "center",
							},
							[
								ui.text(formatTelemetryTime(pt.time), {
									size: 10,
									mono: true,
									color: "text-weaker",
								}),
								ui.text(
									formatMetricPointReading(pt, metric.type, metric.unit),
									{
										size: 10,
										mono: true,
										weight: "medium",
										color: "text-strong",
									},
								),
								attrText
									? ui.text(attrText, {
											size: 10,
											mono: true,
											color: "text-weak",
											truncate: true,
											grow: 1,
											minW: 0,
										})
									: null,
							],
						),
					);
				});
				expandedNode = ui.frame(
					{
						key: `metric-detail-${metricKey}`,
						direction: "col",
						w: "full",
						gap: 4,
						pt: 5,
						border: "border-weak",
						borderSides: [1, 0, 0, 0],
					},
					detailNodes,
				);
			}
			if (index > 0) {
				metricNodes.push(
					ui.divider({ key: `metric-divider-${metric.app}-${metric.name}` }),
				);
			}
			metricNodes.push(
				ui.frame(
					{
						key: rowKey,
						direction: "col",
						w: "full",
						px: 10,
						py: 7,
						gap: 3,
						hoverGroup: true,
						fill: isActive ? "surface-selected" : undefined,
						hover: isActive ? undefined : "surface-hover",
						border: isActive ? "accent" : undefined,
						borderSides: isActive ? [0, 0, 0, 2] : undefined,
						onHover: handleEnvRowHover(view, "telemetryMetrics", navKey),
						onPress: view.Handler(() => {
							activeEnvKeys.telemetryMetrics = navKey;
							if (expandedMetricKeys.has(metricKey)) {
								expandedMetricKeys.delete(metricKey);
							} else {
								expandedMetricKeys.add(metricKey);
							}
							changed.Fire();
							focusTelemetryList();
						}),
						onContextMenu: view.Handler((ev) => {
							activeEnvKeys.telemetryMetrics = navKey;
							openMetricRowMenu(metric, {
								anchorKey: rowKey,
								x: ev.x,
								y: ev.y,
							});
						}),
					},
					[
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.text(isExpanded ? "▾" : "▸", {
								size: 10,
								color: "text-weaker",
							}),
							ui.text(metric.name, {
								size: 12,
								mono: true,
								weight: isActive ? "semibold" : "medium",
								color: "text-strong",
								truncate: true,
								grow: 1,
								minW: 0,
							}),
							ui.text(headline, {
								size: 11,
								mono: true,
								tabular: true,
								weight: "semibold",
								color: "text-strong",
								truncate: true,
							}),
							renderEnvRowMenuButton(view, menuAnchorKey, isActive, () => {
								activeEnvKeys.telemetryMetrics = navKey;
								openMetricRowMenu(metric, {
									anchorKey: menuAnchorKey,
								});
							}),
						]),
						description || latestMeta
							? ui.row({ w: "full", gap: 6, align: "center" }, [
									description
										? ui.text(description, {
												size: 11,
												color: "text-weak",
												truncate: true,
												grow: 1,
												minW: 0,
											})
										: ui.spacer(),
									latestMeta
										? ui.text(latestMeta, {
												size: 10,
												mono: true,
												color: "text-weak",
												truncate: true,
											})
										: null,
								])
							: null,
						ui.row({ w: "full", gap: 5, align: "center" }, [
							ui.text(metricMeta, {
								size: 10,
								mono: true,
								color: "text-weaker",
								truncate: true,
								grow: 1,
								minW: 0,
							}),
							ui.text(
								`${stats.pointCount} pt${stats.pointCount === 1 ? "" : "s"}`,
								{ size: 10, mono: true, color: "text-weaker" },
							),
							ui.text(formatTelemetryTime(metric.latestTime), {
								size: 10,
								mono: true,
								color: "text-weaker",
							}),
						]),
						expandedNode,
					],
				),
			);
		});

		return ui.col({ w: "full", grow: 1, minH: 0, px: 10, py: 8, gap: 8 }, [
			renderTelemetrySummaryRail([
				{ label: "Metrics", value: String(overview.total) },
				{ label: "Points", value: String(overview.points) },
				{ label: "Apps", value: String(overview.apps) },
			]),
			renderTelemetryFilterBar(
				view,
				"Search OTel metrics, units, attributes…",
				width,
			),
			otelLoading && otelMetrics.length === 0
				? renderTelemetryLoading("Loading OTel metrics…")
				: otelError
					? renderTelemetryError(view, otelError, () => loadOtelTelemetry())
					: filtered.length === 0
						? renderTelemetryEmpty(
								view,
								otelMetrics.length === 0
									? otelAppsActive === 0
										? "No active OTel receivers yet."
										: "No OTel metrics recorded yet."
									: "No metrics match the current filter.",
								otelMetrics.length === 0
									? "OTLP/HTTP JSON metrics posted to /v1/metrics by running apps appear here."
									: "Try clearing the search query or switching the app filter to All apps.",
								activeFilters,
							)
						: ui.frame(
								{
									key: TELEMETRY_LIST_KEY,
									focusable: true,
									direction: "col",
									w: "full",
									grow: 1,
									minH: 0,
									gap: 0,
									fill: "bg-weak",
									border: "border-weak",
									borderWidth: 1,
									radius: 6,
									scrollY: true,
								},
								metricNodes,
							),
		]);
	}

	function renderTelemetryPanel(view: View, width: number): UiNode {
		const pushOk = isPushHealthy(pushHealth);
		return ui.col({ w: "full", grow: 1, minH: 0 }, [
			ui.row(
				{
					w: "full",
					px: 10,
					pt: 10,
					pb: 0,
					gap: 8,
					align: "center",
				},
				[
					ui.segmented({
						value: telemetryTab,
						items: [
							{ id: "traces", label: "Traces" },
							{ id: "metrics", label: "Metrics" },
						],
						onChange: view.Handler((ev) => {
							const next = ev.value as TelemetryTab | undefined;
							if (next === "traces" || next === "metrics") {
								telemetryTab = next;
								changed.Fire();
								focusTelemetryList();
							}
						}),
					}),
					ui.spacer(),
					!pushOk
						? ui.badge({ text: "Push degraded", variant: "warning" })
						: null,
					ui.iconButton({
						icon: "refresh",
						label: "Refresh telemetry",
						size: "small",
						variant: "ghost",
						onPress: view.Handler(() => {
							loadOtelTelemetry();
							loadPushHealth();
							if (openedTraceId && openedTraceApp) {
								loadTraceDetail(openedTraceApp, openedTraceId);
							}
						}),
					}),
				],
			),
			telemetryTab === "traces"
				? renderTelemetryTracesTab(view, width)
				: renderTelemetryMetricsTab(view, width),
		]);
	}

	interface EnvActiveListContext {
		readonly scope: string;
		readonly keys: readonly string[];
		readonly onSelect?: (activeKey: string) => void;
		readonly onEnter?: (activeKey: string) => void;
		readonly onAction?: (activeKey: string) => void;
	}

	function getEnvActiveListContext(width: number): EnvActiveListContext | null {
		if (activeTab === "apps") {
			const openedApp = findOpenedApp();
			const hasOpenedApp = Boolean(openedApp);
			const split = width >= 720 && hasOpenedApp;
			if (openedApp && !split) {
				if (detailOutputOpen) return null;
				if (appDetailSubTab === "targets") {
					return {
						scope: "app-targets",
						keys: openedApp.targets.map((t) => `target:${t.id}`),
						onSelect: (key) => {
							if (key.startsWith("target:")) {
								selectedTargetId = key.slice("target:".length);
							}
						},
						onEnter: (key) => {
							if (!key.startsWith("target:")) return;
							const id = key.slice("target:".length);
							const target = openedApp.targets.find((t) => t.id === id);
							if (target) {
								selectedTargetId = target.id;
								openTargetContextMenu(openedApp, target, "keyboard");
							}
						},
						onAction: (key) => {
							if (!key.startsWith("target:")) return;
							const id = key.slice("target:".length);
							const target = openedApp.targets.find((t) => t.id === id);
							if (target) {
								selectedTargetId = target.id;
								openTargetContextMenu(openedApp, target, "keyboard");
							}
						},
					};
				}
				if (appDetailSubTab === "endpoints") {
					const allEndpoints = collectAppEndpoints(openedApp);
					return {
						scope: "app-endpoints",
						keys: allEndpoints.map((ep) => `ep:${ep}`),
						onEnter: (key) => {
							if (!key.startsWith("ep:")) return;
							const url = key.slice("ep:".length);
							if (url) openUrlInBrowser(url);
						},
						onAction: (key) => {
							if (!key.startsWith("ep:")) return;
							const url = key.slice("ep:".length);
							if (url) openEndpointContextMenu(url, "keyboard");
						},
					};
				}
				if (appDetailSubTab === "stats") {
					const appStats = containerStats.filter(
						(stat) => stat.app === openedApp.id,
					);
					return {
						scope: "app-stats",
						keys: appStats.map((stat) => `stat:${stat.name}`),
						onEnter: (key) => {
							if (!key.startsWith("stat:")) return;
							const name = key.slice("stat:".length);
							const stat = appStats.find((s) => s.name === name);
							if (stat) openTelemetryStatMenu(stat, "keyboard");
						},
						onAction: (key) => {
							if (!key.startsWith("stat:")) return;
							const name = key.slice("stat:".length);
							const stat = appStats.find((s) => s.name === name);
							if (stat) openTelemetryStatMenu(stat, "keyboard");
						},
					};
				}
				return null;
			}
			const filtered = filterApps(apps, filterEditor.Text());
			return {
				scope: "apps",
				keys: filtered.map((app) => `app:${app.id}`),
				onEnter: (key) => {
					if (!key.startsWith("app:")) return;
					const id = key.slice("app:".length);
					const app = filtered.find((a) => a.id === id);
					if (app) openAppDetail(app);
				},
				onAction: (key) => {
					if (!key.startsWith("app:")) return;
					const id = key.slice("app:".length);
					const app = filtered.find((a) => a.id === id);
					if (app) openAppContextMenu(app, "keyboard");
				},
			};
		}
		if (activeTab === "provider") {
			return {
				scope: "provider",
				keys: providerItems.map((item, idx) => `provider:${item.id || idx}`),
				onEnter: (key) => {
					const idx = providerItems.findIndex(
						(item, i) => `provider:${item.id || i}` === key,
					);
					const item = idx >= 0 ? providerItems[idx] : undefined;
					if (item?.url) System.OpenExternal(item.url);
				},
				onAction: (key) => {
					const idx = providerItems.findIndex(
						(item, i) => `provider:${item.id || i}` === key,
					);
					const item = idx >= 0 ? providerItems[idx] : undefined;
					if (item) openProviderItemMenu(item, "keyboard");
				},
			};
		}
		if (activeTab === "history") {
			return {
				scope: "history",
				keys: historyRows.map((row, idx) => `history:${row.id || idx}`),
				onEnter: (key) => {
					const idx = historyRows.findIndex(
						(row, i) => `history:${row.id || i}` === key,
					);
					const row = idx >= 0 ? historyRows[idx] : undefined;
					if (row) openHistoryRowMenu(row, "keyboard");
				},
				onAction: (key) => {
					const idx = historyRows.findIndex(
						(row, i) => `history:${row.id || i}` === key,
					);
					const row = idx >= 0 ? historyRows[idx] : undefined;
					if (row) openHistoryRowMenu(row, "keyboard");
				},
			};
		}
		return null;
	}

	function handleEnvKeyboardMenuKey(rawKey: string | undefined) {
		if (!envKeyboardMenu) return;
		const key = normalizeGitKeyName(rawKey);
		const panel = envKeyboardMenu.panel;
		if (key === "Escape") {
			envKeyboardMenu = null;
			changed.Fire();
			if (panel === "telemetry") focusTelemetryList();
			else focusEnvActiveList();
			return;
		}
		if (key === "j" || key === "ArrowDown") {
			envKeyboardMenu.selectedIndex = stepMenuIndex(
				envKeyboardMenu.items,
				envKeyboardMenu.selectedIndex,
				1,
			);
			changed.Fire();
			return;
		}
		if (key === "k" || key === "ArrowUp") {
			envKeyboardMenu.selectedIndex = stepMenuIndex(
				envKeyboardMenu.items,
				envKeyboardMenu.selectedIndex,
				-1,
			);
			changed.Fire();
			return;
		}
		if (key === "Enter") {
			const menu = envKeyboardMenu;
			const item = menu.items[menu.selectedIndex];
			envKeyboardMenu = null;
			cancelEnvPendingFocus();
			changed.Fire();
			Layout.Focus(
				panel === "telemetry" ? TELEMETRY_LIST_KEY : resolveEnvActiveListKey(),
			);
			if (item?.id && item.enabled !== false) {
				menu.onPick(item.id);
			}
		}
	}

	function handleTelemetryPanelKey(rawKey: string | undefined) {
		if (envKeyboardMenu?.panel === "telemetry") {
			handleEnvKeyboardMenuKey(rawKey);
			return;
		}
		const key = normalizeGitKeyName(rawKey);
		if (!key) return;
		if (key === "[" || key === "]") {
			telemetryTab = cycleValue(
				TELEMETRY_TABS,
				telemetryTab,
				key === "]" ? 1 : -1,
			);
			changed.Fire();
			focusTelemetryList();
			return;
		}
		if (key === "/" && !(telemetryTab === "traces" && openedTraceId)) {
			cancelEnvPendingFocus();
			telemetrySearchEditor.Focus();
			return;
		}
		if (key === "Escape" || key === "Backspace") {
			if (telemetryAppPickerOpen && key === "Escape") {
				telemetryAppPickerOpen = false;
				telemetryAppFilterEditor.SetText("");
				changed.Fire();
				focusTelemetryList();
				return;
			}
			if (telemetryTab === "traces" && openedTraceId) {
				closeTraceDetail();
				return;
			}
			if (key === "Escape") {
				if (telemetrySearchEditor.Text().length > 0) {
					telemetrySearchEditor.SetText("");
					changed.Fire();
					return;
				}
				cancelEnvPendingFocus();
				Composer.Focus();
			}
			return;
		}
		if (telemetryTab === "traces" && openedTraceId) {
			const rows = openedTraceDetail?.rows ?? [];
			const keys = rows.map((r) => `span:${r.span.spanId}`);
			if (keys.length === 0) return;
			const activeKey = resolveActiveKey(
				keys,
				activeEnvKeys.telemetrySpan ??
					(selectedSpanId ? `span:${selectedSpanId}` : ""),
			);
			if (
				key === "j" ||
				key === "ArrowDown" ||
				key === "k" ||
				key === "ArrowUp"
			) {
				const next = stepListSelection(
					keys,
					activeKey,
					key === "j" || key === "ArrowDown" ? 1 : -1,
				);
				if (next?.startsWith("span:")) {
					activeEnvKeys.telemetrySpan = next;
					selectedSpanId = next.slice("span:".length);
					changed.Fire();
				}
			}
			return;
		}
		if (telemetryTab === "traces") {
			const filtered = filterTelemetryTraces(
				otelTraces,
				telemetryAppFilter,
				telemetrySearchEditor.Text(),
				telemetryErrorsOnly,
			);
			const keys = filtered.map((t) => `trace:${t.app}:${t.traceId}`);
			if (keys.length === 0) return;
			const activeKey = resolveActiveKey(
				keys,
				activeEnvKeys.telemetryTraces ?? "",
			);
			if (
				key === "j" ||
				key === "ArrowDown" ||
				key === "k" ||
				key === "ArrowUp"
			) {
				const next = stepListSelection(
					keys,
					activeKey,
					key === "j" || key === "ArrowDown" ? 1 : -1,
				);
				if (next) {
					activeEnvKeys.telemetryTraces = next;
					changed.Fire();
				}
				return;
			}
			const selected = filtered.find(
				(t) => `trace:${t.app}:${t.traceId}` === activeKey,
			);
			if (!selected) return;
			if (key === "Enter") {
				openTraceDetail(selected.app, selected.traceId);
				return;
			}
			if (key === "a") {
				openTraceRowMenu(selected, "keyboard");
			}
			return;
		}
		const filtered = filterTelemetryMetrics(
			otelMetrics,
			telemetryAppFilter,
			telemetrySearchEditor.Text(),
		);
		const keys = filtered.map((m) => `metric:${m.app}:${m.name}`);
		if (keys.length === 0) return;
		const activeKey = resolveActiveKey(
			keys,
			activeEnvKeys.telemetryMetrics ?? "",
		);
		if (
			key === "j" ||
			key === "ArrowDown" ||
			key === "k" ||
			key === "ArrowUp"
		) {
			const next = stepListSelection(
				keys,
				activeKey,
				key === "j" || key === "ArrowDown" ? 1 : -1,
			);
			if (next) {
				activeEnvKeys.telemetryMetrics = next;
				changed.Fire();
			}
			return;
		}
		const selected = filtered.find(
			(m) => `metric:${m.app}:${m.name}` === activeKey,
		);
		if (!selected) return;
		if (key === "Enter") {
			const metricKey = `${selected.app}:${selected.name}`;
			if (expandedMetricKeys.has(metricKey)) {
				expandedMetricKeys.delete(metricKey);
			} else {
				expandedMetricKeys.add(metricKey);
			}
			changed.Fire();
			return;
		}
		if (key === "a") {
			openMetricRowMenu(selected, "keyboard");
		}
	}

	function handleEnvPanelKey(
		directory: string,
		width: number,
		rawKey: string | undefined,
	) {
		if (envKeyboardMenu?.panel === "main") {
			handleEnvKeyboardMenuKey(rawKey);
			return;
		}
		const key = normalizeGitKeyName(rawKey);
		if (!key) return;

		if (key === "Tab" || key === "shift+Tab") {
			const next = cycleValue(
				ENV_TABS,
				activeTab,
				key === "shift+Tab" ? -1 : 1,
			);
			openTab(next);
			return;
		}

		if (key === "[" || key === "]") {
			const delta = key === "[" ? -1 : 1;
			if (activeTab === "provider") {
				providerSubTab = cycleValue(
					ENV_PROVIDER_SUBTABS,
					providerSubTab,
					delta,
				);
				loadProvider(directory, providerSubTab);
				changed.Fire();
				focusEnvActiveList();
			} else if (activeTab === "apps") {
				const app = findOpenedApp();
				if (app && !detailOutputOpen) {
					const next = cycleValue(
						ENV_APP_DETAIL_SUBTABS,
						appDetailSubTab,
						delta,
					);
					switchAppDetailSubTab(next, app);
				}
			}
			return;
		}

		if (key === "/") {
			if (activeTab === "apps") {
				const hasOpenedApp = Boolean(findOpenedApp());
				const split = width >= 720 && hasOpenedApp;
				if (!hasOpenedApp || split) {
					cancelEnvPendingFocus();
					filterEditor.Focus();
				}
			}
			return;
		}

		if (key === "Escape") {
			if (activeTab === "apps" && detailOutputOpen) {
				detailOutputOpen = false;
				changed.Fire();
				focusEnvActiveList();
				return;
			}
			const openedApp = activeTab === "apps" ? findOpenedApp() : null;
			if (openedApp && width < 720) {
				openedAppId = "";
				changed.Fire();
				focusEnvActiveList();
				return;
			}
			if (activeTab === "apps" && filterEditor.Text().length > 0) {
				filterEditor.SetText("");
				changed.Fire();
				focusEnvActiveList();
				return;
			}
			if (openedApp) {
				openedAppId = "";
				changed.Fire();
				focusEnvActiveList();
				return;
			}
			cancelEnvPendingFocus();
			Composer.Focus();
			return;
		}

		const listCtx = getEnvActiveListContext(width);
		if (!listCtx || listCtx.keys.length === 0) return;
		const activeKey = resolveActiveKey(
			listCtx.keys,
			activeEnvKeys[listCtx.scope] ?? "",
		);

		if (key === "j" || key === "ArrowDown") {
			const nextKey = stepListSelection(listCtx.keys, activeKey, 1);
			activeEnvKeys[listCtx.scope] = nextKey;
			listCtx.onSelect?.(nextKey);
			changed.Fire();
			return;
		}
		if (key === "k" || key === "ArrowUp") {
			const nextKey = stepListSelection(listCtx.keys, activeKey, -1);
			activeEnvKeys[listCtx.scope] = nextKey;
			listCtx.onSelect?.(nextKey);
			changed.Fire();
			return;
		}
		if (key === "Enter") {
			if (activeKey) {
				activeEnvKeys[listCtx.scope] = activeKey;
				listCtx.onEnter?.(activeKey);
			}
			return;
		}
		if (key === "a") {
			if (activeKey) {
				activeEnvKeys[listCtx.scope] = activeKey;
				listCtx.onAction?.(activeKey);
			}
		}
	}

	function renderEnvKeyboardActionMenu(
		view: View,
		panel: "main" | "telemetry",
	): UiNode | null {
		if (!envKeyboardMenu || envKeyboardMenu.panel !== panel) return null;
		const menu = envKeyboardMenu;
		const menuKey = panel === "telemetry" ? TELEMETRY_MENU_KEY : ENV_MENU_KEY;
		return ui.frame(
			{
				key: menuKey,
				focusable: true,
				direction: "col",
				pin: { top: 44, left: 12, right: 12 },
				px: 6,
				py: 6,
				gap: 2,
				fill: "bg-base",
				border: "border-strong",
				borderWidth: 1,
				radius: 8,
				keys: ["j", "k", "ArrowDown", "ArrowUp", "Enter", "Escape"],
				onKey: view.Handler((ev) => handleEnvKeyboardMenuKey(ev.keyName)),
			},
			[
				ui.row({ w: "full", px: 6, py: 4, gap: 6, align: "center" }, [
					ui.text(menu.label, {
						size: 11,
						weight: "semibold",
						color: "text-strong",
						truncate: true,
						grow: 1,
						minW: 0,
					}),
					ui.text("j/k · ↵ · esc", {
						size: 10,
						mono: true,
						color: "text-weaker",
					}),
					ui.iconButton({
						icon: "close",
						label: "Close menu",
						size: "small",
						variant: "ghost",
						onPress: view.Handler(() => {
							envKeyboardMenu = null;
							changed.Fire();
							if (panel === "telemetry") focusTelemetryList();
							else focusEnvActiveList();
						}),
					}),
				]),
				...menu.items.map((item, idx) => {
					if (item.kind === "separator") {
						return ui.frame({
							w: "full",
							h: 1,
							my: 2,
							fill: "border-weak",
						});
					}
					const enabled = item.enabled !== false;
					const isSelected = idx === menu.selectedIndex;
					return ui.frame(
						{
							direction: "row",
							w: "full",
							px: 8,
							py: 5,
							gap: 8,
							align: "center",
							radius: 4,
							fill: isSelected ? "surface-selected" : undefined,
							hover: enabled && !isSelected ? "surface-hover" : undefined,
							opacity: enabled ? 1 : 0.45,
							onPress: view.Handler(() => {
								if (!enabled || !item.id) return;
								const picked = item.id;
								const onPick = menu.onPick;
								envKeyboardMenu = null;
								cancelEnvPendingFocus();
								changed.Fire();
								Layout.Focus(
									panel === "telemetry"
										? TELEMETRY_LIST_KEY
										: resolveEnvActiveListKey(),
								);
								onPick(picked);
							}),
						},
						[
							item.icon
								? ui.icon(item.icon, {
										size: 13,
										color: item.danger
											? "status-danger"
											: isSelected
												? "text-strong"
												: "icon-weak",
									})
								: null,
							ui.text(item.title ?? "", {
								size: 12,
								weight: isSelected ? "semibold" : "regular",
								color: item.danger
									? "status-danger"
									: isSelected
										? "text-strong"
										: "text-base",
								truncate: true,
								grow: 1,
								minW: 0,
							}),
							item.detail
								? ui.text(item.detail, {
										size: 10,
										color: "text-weaker",
									})
								: null,
						],
					);
				}),
			],
		);
	}

	ctx.AddPanel({
		id: "git",
		title: "Git",
		description:
			"Inspect working tree changes, diffs, branches, commits, stashes, and worktrees",
		icon: "branch",
		width: 480,
		launcher: true,
		tabTitle: () => {
			const summary = gitView.summary();
			if (!summary) return "Git";
			return summary.files.length > 0 ? `Git (${summary.files.length})` : "Git";
		},
		onFocus: (props) => {
			if (props.directory) {
				loadGitForSession(props.sessionId, props.directory);
				requestGitWorktreeSelection(props.sessionId, props.directory);
			}
			gitView.focusActiveList();
		},
		render: (view, props) => {
			const directory =
				effectiveGitDirectory(props.sessionId, props.directory) ??
				props.directory;
			syncGitWorktreeContext(props.sessionId, props.directory);
			const gitVersion = gitView.version();
			return view.Memo(
				"env-git-panel",
				`${props.sessionId}:${props.directory}:${directory}:${props.width}:${gitVersion}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", h: "full", fill: "bg-base" }, [
						gitView.render(view, directory, props.width),
					]),
			);
		},
	});

	ctx.AddPanel({
		id: "main",
		title: "Apps",
		description:
			"Inspect and control Environment MCP applications, providers, and history",
		icon: "server",
		wide: true,
		launcher: true,
		onFocus: () => {
			if (activeTab === "apps" && !appsLoading && appsAttempt === 0) {
				loadApps();
			}
			focusEnvActiveList();
		},
		render: (view, props) => {
			if (!appsLoading && appsAttempt === 0) loadApps();
			const pushOk = isPushHealthy(pushHealth);
			const filterVersion = filterEditor.Version();
			const activeKeyForTab = activeEnvKeys[activeTab] ?? "";
			const activeDetailKey =
				appDetailSubTab === "targets"
					? (activeEnvKeys["app-targets"] ?? "")
					: appDetailSubTab === "endpoints"
						? (activeEnvKeys["app-endpoints"] ?? "")
						: appDetailSubTab === "stats"
							? (activeEnvKeys["app-stats"] ?? "")
							: "";
			const menuVersion =
				envKeyboardMenu?.panel === "main"
					? `m:${envKeyboardMenu.selectedIndex}`
					: "";
			return view.Memo(
				"env-panel",
				`${props.sessionId}:${props.directory}:${props.width}:${activeTab}:${providerSubTab}:${selectedAppId}:${openedAppId}:${selectedTargetId}:${appDetailSubTab}:${detailOutputOpen}:${activeKeyForTab}:${activeDetailKey}:${menuVersion}:${appsLoading}:${apps.length}:${actionBusy}:${actionOutput.length}:${appLogsLoading}:${appLogsContent.length}:${appLogsError}:${providerLoading}:${historyLoading}:${telemetryLoading}:${telemetryLoaded}:${containerStats.length}:${pushOk}:${filterVersion}:${changed.Version()}`,
				() => {
					envActiveListMounted = false;
					const content =
						activeTab === "apps"
							? renderAppsTab(view, props.width)
							: activeTab === "provider"
								? renderProviderTab(view, props.directory)
								: renderHistoryTab(view);
					return ui.frame(
						{
							key: ENV_ROOT_KEY,
							focusable: true,
							direction: "col",
							w: "full",
							h: "full",
							fill: "bg-base",
							keys: ENV_PANEL_KEYS,
							onKey: view.Handler((ev) =>
								handleEnvPanelKey(props.directory, props.width, ev.keyName),
							),
						},
						[
							ui.row(
								{
									w: "full",
									px: 10,
									pt: 10,
									pb: 0,
									gap: 8,
									align: "center",
								},
								[
									ui.segmented({
										value: activeTab,
										items: [
											{ id: "apps", label: "Apps" },
											{ id: "provider", label: "Provider" },
											{ id: "history", label: "History" },
										],
										onChange: view.Handler((ev) => {
											const next = ev.value as EnvTab | undefined;
											if (
												next === "apps" ||
												next === "provider" ||
												next === "history"
											) {
												openTab(next);
											}
										}),
									}),
									ui.spacer(),
									!pushOk
										? ui.badge({ text: "Push degraded", variant: "warning" })
										: null,
									ui.iconButton({
										icon: "refresh",
										label: "Refresh current tab",
										size: "small",
										variant: "ghost",
										onPress: view.Handler(() => openTab(activeTab)),
									}),
								],
							),
							content,
							renderEnvKeyboardActionMenu(view, "main"),
						],
					);
				},
			);
		},
	});

	ctx.AddPanel({
		id: "telemetry",
		title: "Telemetry",
		description: "Inspect OTel traces and recorded metrics across all apps",
		icon: "waveform",
		width: 480,
		launcher: true,
		onFocus: () => {
			if (!otelLoading) loadOtelTelemetry();
			loadPushHealth();
			focusTelemetryList();
		},
		render: (view, props) => {
			if (!otelLoading && !otelLoaded) loadOtelTelemetry();
			const pushOk = isPushHealthy(pushHealth);
			const activeKey =
				telemetryTab === "traces"
					? openedTraceId
						? (activeEnvKeys.telemetrySpan ?? "")
						: (activeEnvKeys.telemetryTraces ?? "")
					: (activeEnvKeys.telemetryMetrics ?? "");
			const menuVersion =
				envKeyboardMenu?.panel === "telemetry"
					? `m:${envKeyboardMenu.selectedIndex}`
					: "";
			const searchVersion = telemetrySearchEditor.Version();
			const appFilterSearchVersion = telemetryAppFilterEditor.Version();
			return view.Memo(
				"env-telemetry-panel",
				`${props.sessionId}:${props.width}:${telemetryTab}:${telemetryAppFilter}:${telemetryErrorsOnly}:${telemetryAppPickerOpen}:${telemetryAppPickerIndex}:${appFilterSearchVersion}:${searchVersion}:${activeKey}:${menuVersion}:${otelLoading}:${otelLoaded}:${otelError}:${otelTraces.length}:${otelMetrics.length}:${openedTraceApp}:${openedTraceId}:${openedTraceLoading}:${openedTraceError}:${selectedSpanId}:${expandedMetricKeys.size}:${pushOk}:${changed.Version()}`,
				() =>
					ui.frame(
						{
							key: TELEMETRY_ROOT_KEY,
							focusable: true,
							direction: "col",
							w: "full",
							h: "full",
							fill: "bg-base",
							keys: TELEMETRY_PANEL_KEYS,
							onKey: view.Handler((ev) => handleTelemetryPanelKey(ev.keyName)),
						},
						[
							renderTelemetryPanel(view, props.width),
							renderEnvKeyboardActionMenu(view, "telemetry"),
						],
					),
			);
		},
	});
});
