import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	cycleValue,
	ENV_PROVIDER_SUBTABS,
	ENV_TABS,
	firstSelectableMenuIndex,
	type KeyboardMenuItem,
	normalizeGitKeyName,
	resolveActiveKey,
	stepListSelection,
	stepMenuIndex,
} from "./git-keyboard";
import { createGitView } from "./git-view";
import {
	type AppSummary,
	applyOwnedStatus,
	type ContainerStatRow,
	type EnvTab,
	filterApps,
	firstOpenUrlForApp,
	formatBytes,
	formatOutputText,
	formatUrlPortLabel,
	type HistoryRow,
	isPushHealthy,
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
	statusBadgeVariant,
	summarizeWorkloads,
} from "./model";

const UI_RPC = "environment-ui-v1";
const PUSH_RPC = "environment-push-v1";

const ENV_ROOT_KEY = "env-panel-root";
const ENV_LIST_KEY = "env-active-list";
const ENV_MENU_KEY = "env-keyboard-menu";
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

type EnvMenuPosition = {
	readonly anchorKey?: string;
	readonly x?: number;
	readonly y?: number;
};

interface EnvKeyboardMenuState {
	readonly label: string;
	readonly items: readonly KeyboardMenuItem[];
	readonly onPick: (id: string) => void;
	selectedIndex: number;
}

export default plugin.defineWindow((ctx) => {
	const Composer = ctx.GetService("Composer");
	const Contracts = ctx.GetService("Contracts");
	const Layout = ctx.GetService("Layout");
	const Menu = ctx.GetService("Menu");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const System = ctx.GetService("System");
	const Toast = ctx.GetService("Toast");
	const browserContract = Contracts.Use("browser");
	const changed = ctx.CreateSignal();

	const filterEditor = ctx.CreateEditor("");

	let collapsed = false;
	let activeTab: EnvTab = "apps";
	let providerSubTab: ProviderSubTab = "issues";
	let selectedAppId = "";
	let openedAppId = "";
	let selectedTargetId = "";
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
	let telemetryError = "";

	let pushHealth: PushHealthSnapshot | null = null;

	function cancelEnvPendingFocus() {
		envFocusGen += 1;
	}

	function resolveEnvActiveListKey(): string {
		if (envKeyboardMenu) return ENV_MENU_KEY;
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
		if (activeTab === "git") {
			cancelEnvPendingFocus();
			gitView.focusActiveList();
			return;
		}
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

	function handleEnvRowClick(
		scope: string,
		rowKey: string,
		resolvedActiveKey: string,
		onOpen?: () => void,
	) {
		if (resolvedActiveKey !== rowKey) {
			activeEnvKeys[scope] = rowKey;
			changed.Fire();
			focusEnvActiveList();
			return;
		}
		activeEnvKeys[scope] = rowKey;
		onOpen?.();
	}

	function envMenuPlacement(pos: EnvMenuPosition) {
		if (typeof pos.x === "number" && typeof pos.y === "number") {
			return { x: pos.x, y: pos.y };
		}
		return pos.anchorKey ? { anchorKey: pos.anchorKey } : {};
	}

	function openEnvKeyboardActionMenu(
		label: string,
		items: readonly KeyboardMenuItem[],
		onPick: (id: string) => void,
	) {
		const selectedIndex = firstSelectableMenuIndex(items);
		if (selectedIndex < 0) return;
		envKeyboardMenu = { label, items, onPick, selectedIndex };
		changed.Fire();
		focusEnvKey(() => ENV_MENU_KEY);
	}

	function openEnvMenuWithMode(
		pos: EnvMenuPosition | "keyboard",
		label: string,
		items: MenuEntry[],
		onPick: (picked: string) => void | Promise<void>,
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

	function openAppDetail(app: AppSummary) {
		openedAppId = app.id;
		selectedAppId = app.id;
		activeEnvKeys.apps = `app:${app.id}`;
		if (!app.targets.some((t) => t.id === selectedTargetId)) {
			selectedTargetId = app.targets[0]?.id ?? "";
		}
		changed.Fire();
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

	const gitView = createGitView({
		ctx,
		changed,
		invokeCapability,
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
			const statusRes = await invokeCapability("env_status", {});
			if (attempt !== appsAttempt) return;
			appsLoading = false;
			mcpConnected = true;
			const owned = statusRes.ok ? parseOwnedFromStatus(statusRes.result) : [];
			apps = applyOwnedStatus(collected, owned);
			if (openedAppId && !apps.some((app) => app.id === openedAppId)) {
				openedAppId = "";
			}
			if (!selectedAppId || !apps.some((app) => app.id === selectedAppId)) {
				selectedAppId = apps[0]?.id ?? "";
				selectedTargetId = apps[0]?.targets[0]?.id ?? "";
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
			if (!res.ok) {
				telemetryError = res.error;
				changed.Fire();
				return;
			}
			containerStats = parseContainerStats(res.result);
			changed.Fire();
		});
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
			else if (refresh === "git" && directory)
				gitView.loadForDirectory(directory);
			changed.Fire();
		});
	}

	function openGitPanel(directory?: string, sessionId?: string) {
		const routed = Sessions.Routed();
		const targetSessionId = sessionId ?? routed?.id;
		const targetDirectory = directory ?? routed?.directory;
		if (!targetSessionId) return;
		Layout.OpenPanel("git", { sessionId: targetSessionId });
		if (targetDirectory) {
			gitView.loadForDirectory(targetDirectory);
		}
		gitView.focusActiveList();
		changed.Fire();
	}

	function openTab(tab: EnvTab, subTab?: ProviderSubTab) {
		activeTab = tab;
		if (subTab) providerSubTab = subTab;
		envKeyboardMenu = null;
		const routed = Sessions.Routed();
		if (routed) {
			Layout.OpenPanel("main", { sessionId: routed.id });
			if (tab === "apps") loadApps();
			else if (tab === "git") gitView.loadForDirectory(routed.directory);
			else if (tab === "provider") {
				loadProvider(routed.directory, providerSubTab);
			} else if (tab === "history") loadHistory();
			else if (tab === "telemetry") {
				loadTelemetry();
				loadPushHealth();
			}
		}
		changed.Fire();
		focusEnvActiveList();
	}

	function openEnvPanel() {
		openTab(activeTab);
	}

	function openAppInBrowser(app: AppSummary, sessionId?: string) {
		const url = firstOpenUrlForApp(app);
		if (!url) {
			openAppDetail(app);
			openTab("apps");
			return;
		}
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

	Server.OnEvent("rpc.environment-push-v1.changed").Connect(() => {
		loadPushHealth();
		loadApps();
	});

	Server.Connected.Connect((connected) => {
		if (connected) {
			loadCapabilities();
			loadPushHealth();
			loadApps();
		} else {
			mcpConnected = false;
		}
		changed.Fire();
	});

	Sessions.RoutedChanged.Connect((session) => {
		if (session) {
			if (!mcpConnected && !appsLoading) {
				loadCapabilities();
				loadApps();
			}
			if (
				activeTab === "git" ||
				Layout.PanelState("git", session.id) === "visible"
			) {
				gitView.loadForDirectory(session.directory);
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

	ctx.AddCommand({
		id: "open",
		title: "Environment",
		description: "Browse and run Environment MCP capabilities",
		group: "Environment",
		bind: "mod+e",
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

	ctx.AddSlot({
		id: "git-button",
		at: "composer.toolbar",
		order: 10,
		render: (view, props) => {
			const routed = Sessions.Routed();
			const sessionId = props.sessionId ?? routed?.id;
			const directory = props.directory ?? routed?.directory;
			if (!sessionId || !directory) return null;
			const isVisible = Layout.PanelState("git", sessionId) === "visible";
			return view.Memo(
				"env-git-toolbar-btn",
				`${sessionId}:${directory}:${isVisible}:${changed.Version()}`,
				() =>
					ui.iconButton({
						icon: "branch",
						label: "Git changes",
						help: "Open Git changes in sidebar",
						keybind: "git",
						size: "small",
						variant: "ghost",
						pressed: isVisible,
						onPress: view.Handler(() => {
							const wasVisible =
								Layout.PanelState("git", sessionId) === "visible";
							Layout.TogglePanel("git", { sessionId });
							if (!wasVisible) {
								gitView.loadForDirectory(directory, "changes");
							}
							changed.Fire();
						}),
					}),
			);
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
										ui.button({
											text: "Open Dashboard",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => openTab("apps")),
										}),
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
				selectedAppId = app.id;
				selectedTargetId = targetId;
				runAppAction(
					`Execute ${app.id}:${targetId}`,
					"env_execute",
					{
						app: app.id,
						target: targetId,
						...(app.repository ? { repository: app.repository } : {}),
						requestId: nextRequestId(),
					},
					"apps",
				);
			} else if (picked.startsWith("launch:")) {
				const targetId = picked.slice("launch:".length);
				selectedAppId = app.id;
				selectedTargetId = targetId;
				runAppAction(
					`Launch ${app.id}:${targetId}`,
					"env_launch",
					{
						app: app.id,
						target: targetId,
						...(app.repository ? { repository: app.repository } : {}),
						requestId: nextRequestId(),
					},
					"apps",
				);
			} else if (picked === "logs") {
				openAppDetail(app);
				runAppAction(
					`Logs · ${app.id}`,
					"env_logs",
					{
						app: app.id,
						tail: 100,
						...(app.repository ? { repository: app.repository } : {}),
					},
					"none",
				);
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
	) {
		const items: MenuEntry[] = [
			{ id: "copy-name", title: "Copy container name", icon: "copy" },
			{ id: "refresh", title: "Refresh telemetry", icon: "refresh" },
		];
		openEnvMenuWithMode(pos, stat.name, items, (picked) => {
			if (picked === "copy-name") {
				System.CopyText(stat.name);
				Toast.Success("Environment", `Copied ${stat.name}`);
			} else if (picked === "refresh") {
				loadTelemetry();
				loadPushHealth();
			}
		});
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
		const canLaunch = capabilities.size === 0 || capabilities.has("env_launch");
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
												px: 8,
												py: 5,
												gap: 6,
												align: "center",
												radius: 4,
												fill: isActive ? "surface-selected" : undefined,
												hover: isActive ? undefined : "surface-hover",
												help: `${app.id} · ${app.kind} · ${app.targets.length} targets (right-click or press a for actions)`,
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
											],
										);
									}),
								),
			],
		);

		const detailColumn = openedApp
			? (() => {
					const openUrl = firstOpenUrlForApp(openedApp);
					return ui.col(
						{
							w: "full",
							grow: 1,
							minW: 0,
							minH: 0,
							gap: 8,
							scrollY: true,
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
													changed.Fire();
													focusEnvActiveList();
												}),
											})
										: null,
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
									split
										? ui.iconButton({
												icon: "close",
												label: "Close detail",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() => {
													openedAppId = "";
													changed.Fire();
													focusEnvActiveList();
												}),
											})
										: null,
								],
							),
							openedApp.repository
								? ui.text(openedApp.repository, {
										size: 11,
										mono: true,
										color: "text-weak",
										truncate: true,
									})
								: null,
							openedApp.targets.length > 0
								? ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
										ui.text("Targets:", { size: 12, color: "text-weak" }),
										...openedApp.targets.map((t) =>
											ui.button({
												text: `${t.id} (${t.action})`,
												size: "small",
												variant: t.id === target?.id ? "primary" : "ghost",
												onPress: view.Handler(() => {
													selectedTargetId = t.id;
													changed.Fire();
												}),
											}),
										),
									])
								: null,
							ui.row({ w: "full", gap: 6, wrap: true }, [
								canExecute && target
									? ui.button({
											text: `Execute (${target.id})`,
											icon: "terminal",
											size: "small",
											variant: "primary",
											disabled: actionBusy,
											onPress: view.Handler(() =>
												runAppAction(
													`Execute ${openedApp.id}:${target.id}`,
													"env_execute",
													{
														app: openedApp.id,
														target: target.id,
														...(openedApp.repository
															? { repository: openedApp.repository }
															: {}),
														requestId: nextRequestId(),
													},
													"apps",
												),
											),
										})
									: null,
								canLaunch && target && target.action === "run"
									? ui.button({
											text: "Launch",
											icon: "terminal",
											size: "small",
											variant: "ghost",
											disabled: actionBusy,
											onPress: view.Handler(() =>
												runAppAction(
													`Launch ${openedApp.id}:${target.id}`,
													"env_launch",
													{
														app: openedApp.id,
														target: target.id,
														...(openedApp.repository
															? { repository: openedApp.repository }
															: {}),
														requestId: nextRequestId(),
													},
													"apps",
												),
											),
										})
									: null,
								canStop
									? ui.button({
											text: "Stop",
											icon: "stop",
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
								canLogs
									? ui.button({
											text: "Logs",
											icon: "file",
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
								canStatus
									? ui.button({
											text: "Status",
											icon: "refresh",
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
							]),
							openedApp.endpoints.length > 0
								? ui.col({ w: "full", gap: 4 }, [
										ui.text("Endpoints", {
											size: 12,
											weight: "semibold",
											color: "text-strong",
										}),
										...openedApp.endpoints.map((ep) =>
											ui.button({
												text: ep,
												icon: "square-arrow-top-right",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() => System.OpenExternal(ep)),
											}),
										),
									])
								: null,
							actionOutput
								? ui.frame(
										{
											direction: "col",
											w: "full",
											pad: 10,
											gap: 6,
											fill: "bg-weak",
											border: "border-weak",
											borderWidth: 1,
											radius: 6,
										},
										[
											ui.row({ w: "full", align: "center", gap: 6 }, [
												ui.text(actionOutputTitle || "Output", {
													size: 12,
													weight: "semibold",
													color: "text-strong",
												}),
												ui.spacer(),
												ui.button({
													text: "Clear",
													size: "small",
													variant: "ghost",
													onPress: view.Handler(() => {
														actionOutput = "";
														actionOutputTitle = "";
														changed.Fire();
													}),
												}),
											]),
											ui.code({
												content: actionOutput.slice(0, 8000),
												language: "text",
												wrap: true,
												w: "full",
											}),
										],
									)
								: null,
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
				providerMatch
					? ui.badge({
							text: `${providerMatch.provider}:${providerMatch.reference}`,
							variant: "neutral",
						})
					: null,
				ui.spacer(),
				ui.iconButton({
					icon: "refresh",
					label: "Refresh provider",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => loadProvider(directory, providerSubTab)),
				}),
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
									const meta = [item.author, item.subtitle]
										.filter(Boolean)
										.join(" · ");
									return ui.frame(
										{
											key: rowKey,
											direction: "row",
											w: "full",
											px: 8,
											py: 5,
											gap: 6,
											align: "center",
											radius: 4,
											fill: isActive ? "surface-selected" : undefined,
											hover: isActive ? undefined : "surface-hover",
											help: meta
												? `${item.title} (${meta})`
												: `${item.title} (right-click or press a for actions)`,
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
				ui.spacer(),
				ui.iconButton({
					icon: "refresh",
					label: "Refresh history",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => loadHistory()),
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
									return ui.frame(
										{
											key: rowKey,
											direction: "row",
											w: "full",
											px: 8,
											py: 5,
											gap: 6,
											align: "center",
											radius: 4,
											fill: isActive ? "surface-selected" : undefined,
											hover: isActive ? undefined : "surface-hover",
											help: row.summary
												? `${row.action} · ${row.target}\n${row.summary}`
												: `${row.action} · ${row.target}`,
											onPress: view.Handler(() => {
												handleEnvRowClick("history", navKey, activeKey, () =>
													openHistoryRowMenu(row, "keyboard"),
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
										],
									);
								}),
							),
		]);
	}

	function renderTelemetryTab(view: View): UiNode {
		const activeKey = resolveActiveKey(
			containerStats.map((stat) => `stat:${stat.name}`),
			activeEnvKeys.telemetry ?? "",
		);
		if (activeKey && !activeEnvKeys.telemetry) {
			activeEnvKeys.telemetry = activeKey;
		}
		if (!telemetryLoading && !telemetryError && containerStats.length > 0) {
			envActiveListMounted = true;
		}
		return ui.col({ w: "full", grow: 1, minH: 0, pad: 10, gap: 8 }, [
			ui.row({ w: "full", align: "center" }, [
				ui.text("Telemetry & Push Health", {
					size: 12,
					weight: "semibold",
					color: "text-strong",
				}),
				ui.spacer(),
				ui.iconButton({
					icon: "refresh",
					label: "Refresh telemetry",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						loadTelemetry();
						loadPushHealth();
					}),
				}),
			]),
			pushHealth
				? ui.frame(
						{
							direction: "row",
							w: "full",
							px: 8,
							py: 6,
							gap: 8,
							align: "center",
							fill: "bg-weak",
							border: "border-weak",
							borderWidth: 1,
							radius: 6,
						},
						[
							ui.text("Push Streams:", {
								size: 11,
								weight: "medium",
								color: "text-weak",
							}),
							ui.badge({
								text: `completion: ${pushHealth.completion.lifecycle}`,
								variant: statusBadgeVariant(pushHealth.completion.lifecycle),
							}),
							ui.badge({
								text: `runtime: ${pushHealth.runtimeExit.lifecycle}`,
								variant: statusBadgeVariant(pushHealth.runtimeExit.lifecycle),
							}),
						],
					)
				: null,
			telemetryLoading
				? ui.row({ gap: 6, align: "center", py: 8 }, [
						ui.loader({ size: 12 }),
						ui.text("Loading container stats…", {
							size: 12,
							color: "text-weak",
						}),
					])
				: telemetryError
					? ui.text(telemetryError, { size: 12, color: "status-warning" })
					: containerStats.length === 0
						? ui.text("No running containers reported.", {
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
									gap: 2,
									px: 6,
									py: 6,
									fill: "bg-weak",
									border: "border-weak",
									borderWidth: 1,
									radius: 6,
									scrollY: true,
								},
								containerStats.map((stat) => {
									const navKey = `stat:${stat.name}`;
									const isActive = navKey === activeKey;
									const rowKey = `env-stat:${stat.name}`;
									const memRatio =
										stat.memoryLimitBytes > 0
											? Math.min(
													100,
													(stat.memoryBytes / stat.memoryLimitBytes) * 100,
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
											fill: isActive ? "surface-selected" : undefined,
											hover: isActive ? undefined : "surface-hover",
											onPress: view.Handler(() => {
												handleEnvRowClick("telemetry", navKey, activeKey, () =>
													openTelemetryStatMenu(stat, "keyboard"),
												);
											}),
											onContextMenu: view.Handler((ev) => {
												activeEnvKeys.telemetry = navKey;
												openTelemetryStatMenu(stat, {
													anchorKey: rowKey,
													x: ev.x,
													y: ev.y,
												});
											}),
										},
										[
											ui.row({ w: "full", gap: 6, align: "center" }, [
												ui.text(stat.name, {
													size: 12,
													weight: isActive ? "semibold" : "regular",
													color: isActive ? "text-strong" : "text-base",
													truncate: true,
													grow: 1,
													minW: 0,
												}),
												stat.app
													? ui.badge({
															text: stat.app,
															variant: "neutral",
														})
													: null,
												ui.text(`CPU ${stat.cpuPercent.toFixed(1)}%`, {
													size: 10,
													mono: true,
													color: "text-weaker",
												}),
												ui.text(
													stat.memoryLimitBytes > 0
														? `${formatBytes(stat.memoryBytes)} / ${formatBytes(stat.memoryLimitBytes)}`
														: formatBytes(stat.memoryBytes),
													{ size: 10, mono: true, color: "text-weaker" },
												),
											]),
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
							),
		]);
	}

	interface EnvActiveListContext {
		readonly scope: string;
		readonly keys: readonly string[];
		readonly onEnter?: (activeKey: string) => void;
		readonly onAction?: (activeKey: string) => void;
	}

	function getEnvActiveListContext(width: number): EnvActiveListContext | null {
		if (activeTab === "apps") {
			const hasOpenedApp = Boolean(findOpenedApp());
			const split = width >= 720 && hasOpenedApp;
			if (hasOpenedApp && !split) return null;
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
		if (activeTab === "telemetry") {
			return {
				scope: "telemetry",
				keys: containerStats.map((stat) => `stat:${stat.name}`),
				onEnter: (key) => {
					if (!key.startsWith("stat:")) return;
					const name = key.slice("stat:".length);
					const stat = containerStats.find((s) => s.name === name);
					if (stat) openTelemetryStatMenu(stat, "keyboard");
				},
				onAction: (key) => {
					if (!key.startsWith("stat:")) return;
					const name = key.slice("stat:".length);
					const stat = containerStats.find((s) => s.name === name);
					if (stat) openTelemetryStatMenu(stat, "keyboard");
				},
			};
		}
		return null;
	}

	function handleEnvKeyboardMenuKey(rawKey: string | undefined) {
		if (!envKeyboardMenu) return;
		const key = normalizeGitKeyName(rawKey);
		if (key === "Escape") {
			envKeyboardMenu = null;
			changed.Fire();
			focusEnvActiveList();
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
			Layout.Focus(resolveEnvActiveListKey());
			if (item?.id && item.enabled !== false) {
				menu.onPick(item.id);
			}
		}
	}

	function handleEnvPanelKey(
		directory: string,
		width: number,
		rawKey: string | undefined,
	) {
		if (envKeyboardMenu) {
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
			} else if (activeTab === "apps" && openedAppId) {
				const app = apps.find((a) => a.id === openedAppId);
				if (app && app.targets.length > 1) {
					const targetIds = app.targets.map((t) => t.id);
					selectedTargetId = cycleValue(
						targetIds,
						selectedTargetId || (targetIds[0] ?? ""),
						delta,
					);
					changed.Fire();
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
			if (activeTab === "apps" && filterEditor.Text().length > 0) {
				filterEditor.SetText("");
				changed.Fire();
				focusEnvActiveList();
				return;
			}
			if (activeTab === "apps" && findOpenedApp()) {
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
			activeEnvKeys[listCtx.scope] = stepListSelection(
				listCtx.keys,
				activeKey,
				1,
			);
			changed.Fire();
			return;
		}
		if (key === "k" || key === "ArrowUp") {
			activeEnvKeys[listCtx.scope] = stepListSelection(
				listCtx.keys,
				activeKey,
				-1,
			);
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

	function renderEnvKeyboardActionMenu(view: View): UiNode | null {
		if (!envKeyboardMenu) return null;
		const menu = envKeyboardMenu;
		return ui.frame(
			{
				key: ENV_MENU_KEY,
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
							focusEnvActiveList();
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
								Layout.Focus(resolveEnvActiveListKey());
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
				gitView.loadForDirectory(props.directory);
			}
			gitView.focusActiveList();
		},
		render: (view, props) => {
			const gitVersion = gitView.version();
			return view.Memo(
				"env-git-panel",
				`${props.sessionId}:${props.directory}:${props.width}:${gitVersion}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", h: "full", fill: "bg-base" }, [
						gitView.render(view, props.directory, props.width),
					]),
			);
		},
	});

	ctx.AddPanel({
		id: "main",
		title: "Environment",
		description:
			"Environment MCP dashboard for apps, Git, provider, history, and telemetry",
		icon: "server",
		wide: true,
		launcher: true,
		onFocus: (props) => {
			if (activeTab === "apps" && !appsLoading && appsAttempt === 0) {
				loadApps();
			} else if (activeTab === "git" && props.directory) {
				gitView.loadForDirectory(props.directory);
			}
			focusEnvActiveList();
		},
		render: (view, props) => {
			if (!appsLoading && appsAttempt === 0) loadApps();
			const pushOk = isPushHealthy(pushHealth);
			const filterVersion = filterEditor.Version();
			const gitVersion = gitView.version();
			const activeKeyForTab = activeEnvKeys[activeTab] ?? "";
			const menuVersion = envKeyboardMenu
				? `m:${envKeyboardMenu.selectedIndex}`
				: "";
			return view.Memo(
				"env-panel",
				`${props.sessionId}:${props.directory}:${props.width}:${activeTab}:${providerSubTab}:${selectedAppId}:${openedAppId}:${selectedTargetId}:${activeKeyForTab}:${menuVersion}:${appsLoading}:${apps.length}:${actionBusy}:${actionOutput.length}:${providerLoading}:${historyLoading}:${telemetryLoading}:${pushOk}:${filterVersion}:${gitVersion}:${changed.Version()}`,
				() => {
					envActiveListMounted = false;
					const content =
						activeTab === "apps"
							? renderAppsTab(view, props.width)
							: activeTab === "git"
								? gitView.render(view, props.directory, props.width)
								: activeTab === "provider"
									? renderProviderTab(view, props.directory)
									: activeTab === "history"
										? renderHistoryTab(view)
										: renderTelemetryTab(view);
					return ui.frame(
						{
							key: ENV_ROOT_KEY,
							focusable: true,
							direction: "col",
							w: "full",
							h: "full",
							fill: "bg-base",
							...(activeTab === "git"
								? {}
								: {
										keys: ENV_PANEL_KEYS,
										onKey: view.Handler((ev) =>
											handleEnvPanelKey(
												props.directory,
												props.width,
												ev.keyName,
											),
										),
									}),
						},
						[
							ui.frame(
								{
									direction: "row",
									w: "full",
									px: 12,
									py: 6,
									gap: 8,
									align: "center",
									fill: "surface-1",
									border: "border-weak",
									borderSides: [0, 0, 1, 0],
								},
								[
									ui.tabs({
										value: activeTab,
										variant: "underline",
										items: [
											{ id: "apps", label: "Apps" },
											{ id: "git", label: "Git" },
											{ id: "provider", label: "Provider" },
											{ id: "history", label: "History" },
											{ id: "telemetry", label: "Telemetry" },
										],
										onChange: view.Handler((ev) => {
											const next = ev.value as EnvTab | undefined;
											if (
												next === "apps" ||
												next === "git" ||
												next === "provider" ||
												next === "history" ||
												next === "telemetry"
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
							renderEnvKeyboardActionMenu(view),
						],
					);
				},
			);
		},
	});
});
