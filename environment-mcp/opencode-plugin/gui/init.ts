import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	type AppSummary,
	applyOwnedStatus,
	type ContainerStatRow,
	type EnvTab,
	filterApps,
	formatBytes,
	formatOutputText,
	type GitStatusSummary,
	type HistoryRow,
	isPushHealthy,
	type ProviderItem,
	type ProviderMatch,
	type ProviderSubTab,
	type PushHealthSnapshot,
	parseContainerStats,
	parseGitStatus,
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

export default plugin.defineWindow((ctx) => {
	const Layout = ctx.GetService("Layout");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const System = ctx.GetService("System");
	const Toast = ctx.GetService("Toast");
	const changed = ctx.CreateSignal();

	const filterEditor = ctx.CreateEditor("");

	let collapsed = false;
	let activeTab: EnvTab = "apps";
	let providerSubTab: ProviderSubTab = "issues";
	let selectedAppId = "";
	let selectedTargetId = "";
	let requestCounter = 0;

	let capabilities = new Set<string>();
	let apps: AppSummary[] = [];
	let appsLoading = false;
	let appsError = "";
	let appsAttempt = 0;

	let actionBusy = false;
	let actionOutputTitle = "";
	let actionOutput = "";

	let gitSummary: GitStatusSummary | null = null;
	let gitLoading = false;
	let gitError = "";
	let gitAttempt = 0;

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

	function loadCapabilities() {
		if (!Server.IsLive()) return;
		task.spawn(async () => {
			const res = await Server.RpcAsync(UI_RPC, "list", {}, rpcOptions());
			if (!res.ok) return;
			const body = unwrapRpcOutput(res.json) as
				| { capabilities?: unknown[] }
				| undefined;
			const next = new Set<string>();
			for (const entry of body?.capabilities ?? []) {
				if (entry && typeof entry === "object" && "name" in entry) {
					const name = (entry as { name?: unknown }).name;
					if (typeof name === "string") next.add(name);
				}
			}
			capabilities = next;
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
			const owned = statusRes.ok ? parseOwnedFromStatus(statusRes.result) : [];
			apps = applyOwnedStatus(collected, owned);
			if (!selectedAppId || !apps.some((app) => app.id === selectedAppId)) {
				selectedAppId = apps[0]?.id ?? "";
				selectedTargetId = apps[0]?.targets[0]?.id ?? "";
			}
			changed.Fire();
		});
	}

	function loadGit(directory: string) {
		const attempt = ++gitAttempt;
		gitLoading = true;
		gitError = "";
		changed.Fire();
		task.spawn(async () => {
			const [changesRes, branchesRes] = await Promise.all([
				invokeCapability("env_git_changes", {
					repository: directory,
					session: true,
				}),
				invokeCapability("env_git_branches", {
					repository: directory,
					session: true,
				}),
			]);
			if (attempt !== gitAttempt) return;
			gitLoading = false;
			if (!changesRes.ok) {
				gitError = changesRes.error;
				changed.Fire();
				return;
			}
			gitSummary = parseGitStatus(
				directory,
				changesRes.result,
				branchesRes.ok ? branchesRes.result : undefined,
			);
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
			else if (refresh === "git" && directory) loadGit(directory);
			changed.Fire();
		});
	}

	function openTab(tab: EnvTab, subTab?: ProviderSubTab) {
		activeTab = tab;
		if (subTab) providerSubTab = subTab;
		const routed = Sessions.Routed();
		if (routed) {
			Layout.OpenPanel("main", { sessionId: routed.id });
			if (tab === "apps") loadApps();
			else if (tab === "git") loadGit(routed.directory);
			else if (tab === "provider") {
				loadProvider(routed.directory, providerSubTab);
			} else if (tab === "history") loadHistory();
			else if (tab === "telemetry") {
				loadTelemetry();
				loadPushHealth();
			}
		}
		changed.Fire();
	}

	Server.OnEvent("rpc.environment-push-v1.changed").Connect(() => {
		loadPushHealth();
	});

	Server.Connected.Connect((connected) => {
		if (connected) {
			loadCapabilities();
			loadPushHealth();
			loadApps();
		}
		changed.Fire();
	});

	Sessions.RoutedChanged.Connect((session) => {
		if (session && activeTab === "git") loadGit(session.directory);
		if (session && activeTab === "provider") {
			loadProvider(session.directory, providerSubTab);
		}
		changed.Fire();
	});

	loadCapabilities();
	loadPushHealth();

	ctx.AddCommand({
		id: "open",
		title: "Environment",
		description: "Browse and run Environment MCP capabilities",
		group: "Environment",
		bind: "mod+shift+e",
		slash: { name: "environment" },
		requiresSession: true,
		run: () => openTab("apps"),
	});

	ctx.AddCommand({
		id: "git",
		title: "Git actions for current directory",
		description: "Open Git branches and status for the current workspace",
		group: "Environment",
		bind: "mod+shift+g",
		slash: { name: "git" },
		requiresSession: true,
		run: () => openTab("git"),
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
		id: "workloads",
		at: "sidebar.section",
		order: 10,
		render: (view) => {
			const routed = Sessions.Routed();
			if (!routed) return null;
			if (!appsLoading && appsAttempt === 0) loadApps();
			const summary = summarizeWorkloads(apps);
			const pushOk = isPushHealthy(pushHealth);
			const activeApps = apps
				.filter((app) => app.status.toLowerCase() === "running")
				.slice(0, 5);
			return view.Memo(
				"env-sidebar",
				`${routed.id}:${collapsed}:${appsLoading}:${summary.total}:${summary.running}:${summary.ownedResources}:${pushOk}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", px: 10, py: 6, gap: 6 }, [
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.button({
								text: `${collapsed ? "▸" : "▾"} Environment`,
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
														`${summary.total} configured · none running`,
														{ size: 11, color: "text-weak" },
													)
												: ui.col(
														{ w: "full", gap: 4 },
														activeApps.map((app) =>
															ui.frame(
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
																	onPress: view.Handler(() => {
																		selectedAppId = app.id;
																		selectedTargetId = app.targets[0]?.id ?? "";
																		openTab("apps");
																	}),
																},
																[
																	ui.text(app.id, {
																		size: 12,
																		color: "text-strong",
																		truncate: true,
																		grow: 1,
																		minW: 0,
																	}),
																	ui.badge({
																		text: app.status,
																		variant: statusBadgeVariant(app.status),
																	}),
																],
															),
														),
													),
									ui.button({
										text: "Open Dashboard",
										size: "small",
										variant: "ghost",
										onPress: view.Handler(() => openTab("apps")),
									}),
								]),
					]),
			);
		},
	});

	function renderAppsTab(view: View, width: number): UiNode {
		const filtered = filterApps(apps, filterEditor.Text());
		const selected =
			filtered.find((app) => app.id === selectedAppId) ?? filtered[0];
		const target =
			selected?.targets.find((t) => t.id === selectedTargetId) ??
			selected?.targets[0];
		const narrow = width < 680;
		const canExecute =
			capabilities.size === 0 || capabilities.has("env_execute");
		const canLaunch = capabilities.size === 0 || capabilities.has("env_launch");
		const canStop = capabilities.size === 0 || capabilities.has("env_stop");
		const canLogs = capabilities.size === 0 || capabilities.has("env_logs");
		const canStatus = capabilities.size === 0 || capabilities.has("env_status");

		const listPane = ui.col(
			{
				w: narrow ? "full" : 250,
				h: narrow ? 180 : "full",
				gap: 6,
				pad: 10,
				fill: "bg-weak",
				scrollY: true,
			},
			[
				ui.field({
					editor: filterEditor,
					placeholder: "Filter apps…",
					w: "full",
				}),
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
							: ui.col(
									{ w: "full", gap: 4 },
									filtered.map((app) => {
										const isSelected = app.id === selected?.id;
										return ui.frame(
											{
												direction: "col",
												w: "full",
												px: 8,
												py: 6,
												gap: 3,
												fill: isSelected ? "surface-selected" : "surface-1",
												border: isSelected ? "border-strong" : "border-weak",
												borderWidth: 1,
												radius: 6,
												onPress: view.Handler(() => {
													selectedAppId = app.id;
													selectedTargetId = app.targets[0]?.id ?? "";
													changed.Fire();
												}),
											},
											[
												ui.row({ w: "full", gap: 6, align: "center" }, [
													ui.text(app.id, {
														size: 12,
														weight: isSelected ? "semibold" : "medium",
														color: "text-strong",
														truncate: true,
														grow: 1,
														minW: 0,
													}),
													ui.badge({
														text: app.status,
														variant: statusBadgeVariant(app.status),
													}),
												]),
												ui.text(`${app.kind} · ${app.targets.length} targets`, {
													size: 11,
													color: "text-weaker",
													truncate: true,
												}),
											],
										);
									}),
								),
			],
		);

		const detailPane = ui.col(
			{
				w: "full",
				grow: 1,
				minW: 0,
				h: "full",
				pad: 12,
				gap: 10,
				scrollY: true,
			},
			selected
				? [
						ui.row({ w: "full", gap: 8, align: "center" }, [
							ui.text(selected.id, {
								size: 15,
								weight: "semibold",
								color: "text-strong",
							}),
							ui.badge({
								text: selected.status,
								variant: statusBadgeVariant(selected.status),
							}),
							ui.badge({
								text: selected.kind,
								variant: "neutral",
							}),
							selected.ownedCount > 0
								? ui.badge({
										text: `${selected.ownedCount} owned`,
										variant: "accent",
									})
								: null,
						]),
						selected.repository
							? ui.text(selected.repository, {
									size: 11,
									mono: true,
									color: "text-weak",
									truncate: true,
								})
							: null,
						selected.targets.length > 0
							? ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
									ui.text("Targets:", { size: 12, color: "text-weak" }),
									...selected.targets.map((t) =>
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
										size: "small",
										variant: "primary",
										disabled: actionBusy,
										onPress: view.Handler(() =>
											runAppAction(
												`Execute ${selected.id}:${target.id}`,
												"env_execute",
												{
													app: selected.id,
													target: target.id,
													...(selected.repository
														? { repository: selected.repository }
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
										size: "small",
										variant: "ghost",
										disabled: actionBusy,
										onPress: view.Handler(() =>
											runAppAction(
												`Launch ${selected.id}:${target.id}`,
												"env_launch",
												{
													app: selected.id,
													target: target.id,
													...(selected.repository
														? { repository: selected.repository }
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
										size: "small",
										variant: "ghost",
										disabled: actionBusy,
										onPress: view.Handler(() =>
											runAppAction(
												`Stop ${selected.id}`,
												"env_stop",
												{
													app: selected.id,
													...(selected.repository
														? { repository: selected.repository }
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
										size: "small",
										variant: "ghost",
										disabled: actionBusy,
										onPress: view.Handler(() =>
											runAppAction(
												`Logs · ${selected.id}`,
												"env_logs",
												{
													app: selected.id,
													tail: 100,
													...(selected.repository
														? { repository: selected.repository }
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
						selected.endpoints.length > 0
							? ui.col({ w: "full", gap: 4 }, [
									ui.text("Endpoints", {
										size: 12,
										weight: "semibold",
										color: "text-strong",
									}),
									...selected.endpoints.map((ep) =>
										ui.button({
											text: ep,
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
										fill: "surface-1",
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
					]
				: [
						ui.text(
							"Select an application to inspect its targets and actions.",
							{
								size: 12,
								color: "text-weak",
							},
						),
					],
		);

		return narrow
			? ui.col({ w: "full", grow: 1, minH: 0 }, [listPane, detailPane])
			: ui.row({ w: "full", grow: 1, minH: 0 }, [listPane, detailPane]);
	}

	function renderGitTab(view: View, directory: string): UiNode {
		return ui.col({ w: "full", grow: 1, pad: 12, gap: 10, scrollY: true }, [
			ui.row({ w: "full", gap: 8, align: "center" }, [
				ui.text(directory, {
					size: 12,
					mono: true,
					color: "text-weak",
					truncate: true,
					grow: 1,
					minW: 0,
				}),
				ui.button({
					text: "Fetch",
					size: "small",
					variant: "ghost",
					disabled: gitLoading || actionBusy,
					onPress: view.Handler(() =>
						runAppAction(
							"Git fetch",
							"env_git_action",
							{ repository: directory, session: true, action: "fetch" },
							"git",
							directory,
						),
					),
				}),
				ui.button({
					text: "Refresh",
					icon: "refresh",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => loadGit(directory)),
				}),
			]),
			gitLoading
				? ui.row({ gap: 6, align: "center" }, [
						ui.loader({ size: 12 }),
						ui.text("Loading Git status…", { size: 12, color: "text-weak" }),
					])
				: gitError
					? ui.text(gitError, { size: 12, color: "status-danger", wrap: true })
					: gitSummary
						? ui.col({ w: "full", gap: 10 }, [
								ui.row({ w: "full", gap: 8, align: "center" }, [
									ui.badge({ text: gitSummary.branch, variant: "accent" }),
									gitSummary.clean
										? ui.badge({ text: "clean", variant: "success" })
										: ui.badge({
												text: `${gitSummary.files.length} changed`,
												variant: "warning",
											}),
									gitSummary.ahead > 0
										? ui.badge({
												text: `↑${gitSummary.ahead}`,
												variant: "neutral",
											})
										: null,
									gitSummary.behind > 0
										? ui.badge({
												text: `↓${gitSummary.behind}`,
												variant: "warning",
											})
										: null,
								]),
								gitSummary.files.length > 0
									? ui.col({ w: "full", gap: 4 }, [
											ui.text("Working Tree Changes", {
												size: 12,
												weight: "semibold",
												color: "text-strong",
											}),
											...gitSummary.files.slice(0, 40).map((file) =>
												ui.row({ w: "full", gap: 8, align: "center" }, [
													ui.badge({ text: file.status, variant: "neutral" }),
													file.staged
														? ui.badge({ text: "staged", variant: "success" })
														: null,
													ui.text(file.path, {
														size: 12,
														mono: true,
														color: "text-base",
														truncate: true,
													}),
												]),
											),
										])
									: null,
								gitSummary.branches.length > 0
									? ui.col({ w: "full", gap: 4 }, [
											ui.text("Branches", {
												size: 12,
												weight: "semibold",
												color: "text-strong",
											}),
											...gitSummary.branches.slice(0, 20).map((b) =>
												ui.text(
													b === gitSummary?.branch ? `● ${b}` : `  ${b}`,
													{
														size: 12,
														mono: true,
														color:
															b === gitSummary?.branch
																? "text-strong"
																: "text-weak",
													},
												),
											),
										])
									: null,
							])
						: ui.text("Click Refresh to inspect Git status.", {
								size: 12,
								color: "text-weak",
							}),
		]);
	}

	function renderProviderTab(view: View, directory: string): UiNode {
		return ui.col({ w: "full", grow: 1, pad: 12, gap: 10, scrollY: true }, [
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
					}),
				}),
				providerMatch
					? ui.badge({
							text: `${providerMatch.provider}:${providerMatch.reference}`,
							variant: "neutral",
						})
					: null,
				ui.spacer(),
				ui.button({
					text: "Refresh",
					icon: "refresh",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => loadProvider(directory, providerSubTab)),
				}),
			]),
			providerLoading
				? ui.row({ gap: 6, align: "center" }, [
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
						: ui.col(
								{ w: "full", gap: 6 },
								providerItems.map((item) =>
									ui.frame(
										{
											direction: "col",
											w: "full",
											px: 10,
											py: 8,
											gap: 4,
											fill: "surface-1",
											border: "border-weak",
											borderWidth: 1,
											radius: 6,
											onPress: item.url
												? view.Handler(() => System.OpenExternal(item.url))
												: undefined,
										},
										[
											ui.row({ w: "full", gap: 6, align: "center" }, [
												item.id
													? ui.text(`#${item.id}`, {
															size: 11,
															mono: true,
															color: "text-weaker",
														})
													: null,
												ui.text(item.title, {
													size: 12,
													weight: "medium",
													color: "text-strong",
													truncate: true,
													grow: 1,
													minW: 0,
												}),
												ui.badge({
													text: item.state,
													variant: statusBadgeVariant(item.state),
												}),
											]),
											item.author || item.subtitle
												? ui.text(
														[item.author, item.subtitle]
															.filter(Boolean)
															.join(" · "),
														{ size: 11, color: "text-weaker", truncate: true },
													)
												: null,
										],
									),
								),
							),
		]);
	}

	function renderHistoryTab(view: View): UiNode {
		return ui.col({ w: "full", grow: 1, pad: 12, gap: 8, scrollY: true }, [
			ui.row({ w: "full", align: "center" }, [
				ui.text("Operation Receipts", {
					size: 13,
					weight: "semibold",
					color: "text-strong",
				}),
				ui.spacer(),
				ui.button({
					text: "Refresh",
					icon: "refresh",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => loadHistory()),
				}),
			]),
			historyLoading
				? ui.row({ gap: 6, align: "center" }, [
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
						: ui.col(
								{ w: "full", gap: 6 },
								historyRows.map((row) =>
									ui.frame(
										{
											direction: "col",
											w: "full",
											px: 10,
											py: 7,
											gap: 3,
											fill: "surface-1",
											border: "border-weak",
											borderWidth: 1,
											radius: 6,
										},
										[
											ui.row({ w: "full", gap: 6, align: "center" }, [
												ui.badge({
													text: row.status,
													variant: statusBadgeVariant(row.status),
												}),
												ui.text(`${row.action} · ${row.target}`, {
													size: 12,
													weight: "medium",
													color: "text-strong",
													truncate: true,
													grow: 1,
													minW: 0,
												}),
												row.startedAt
													? ui.text(row.startedAt, {
															size: 11,
															color: "text-weaker",
														})
													: null,
											]),
											row.summary
												? ui.text(row.summary, {
														size: 11,
														color: "text-weak",
														wrap: true,
													})
												: null,
										],
									),
								),
							),
		]);
	}

	function renderTelemetryTab(view: View): UiNode {
		return ui.col({ w: "full", grow: 1, pad: 12, gap: 10, scrollY: true }, [
			ui.row({ w: "full", align: "center" }, [
				ui.text("Telemetry & Push Health", {
					size: 13,
					weight: "semibold",
					color: "text-strong",
				}),
				ui.spacer(),
				ui.button({
					text: "Refresh",
					icon: "refresh",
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
							px: 10,
							py: 8,
							gap: 10,
							align: "center",
							fill: "surface-1",
							border: "border-weak",
							borderWidth: 1,
							radius: 6,
						},
						[
							ui.text("Push Streams:", {
								size: 12,
								weight: "medium",
								color: "text-strong",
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
				? ui.row({ gap: 6, align: "center" }, [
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
						: ui.col(
								{ w: "full", gap: 6 },
								containerStats.map((stat) => {
									const memRatio =
										stat.memoryLimitBytes > 0
											? Math.min(
													100,
													(stat.memoryBytes / stat.memoryLimitBytes) * 100,
												)
											: 0;
									return ui.frame(
										{
											direction: "col",
											w: "full",
											px: 10,
											py: 8,
											gap: 5,
											fill: "surface-1",
											border: "border-weak",
											borderWidth: 1,
											radius: 6,
										},
										[
											ui.row({ w: "full", gap: 6, align: "center" }, [
												ui.text(stat.name, {
													size: 12,
													weight: "medium",
													color: "text-strong",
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
											]),
											ui.row({ w: "full", gap: 12, align: "center" }, [
												ui.text(`CPU ${stat.cpuPercent.toFixed(1)}%`, {
													size: 11,
													mono: true,
													color: "text-weak",
												}),
												ui.text(
													stat.memoryLimitBytes > 0
														? `MEM ${formatBytes(stat.memoryBytes)} / ${formatBytes(stat.memoryLimitBytes)}`
														: `MEM ${formatBytes(stat.memoryBytes)}`,
													{ size: 11, mono: true, color: "text-weak" },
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
														height: 5,
													})
												: null,
										],
									);
								}),
							),
		]);
	}

	ctx.AddPanel({
		id: "main",
		title: "Environment",
		description:
			"Environment MCP dashboard for apps, Git, provider, history, and telemetry",
		icon: "server",
		wide: true,
		launcher: true,
		render: (view, props) => {
			if (!appsLoading && appsAttempt === 0) loadApps();
			const pushOk = isPushHealthy(pushHealth);
			const filterVersion = filterEditor.Version();
			return view.Memo(
				"env-panel",
				`${props.sessionId}:${props.directory}:${props.width}:${activeTab}:${providerSubTab}:${selectedAppId}:${selectedTargetId}:${appsLoading}:${apps.length}:${actionBusy}:${actionOutput.length}:${gitLoading}:${providerLoading}:${historyLoading}:${telemetryLoading}:${pushOk}:${filterVersion}:${changed.Version()}`,
				() =>
					ui.col({ w: "full", h: "full", fill: "bg-base" }, [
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
						activeTab === "apps"
							? renderAppsTab(view, props.width)
							: activeTab === "git"
								? renderGitTab(view, props.directory)
								: activeTab === "provider"
									? renderProviderTab(view, props.directory)
									: activeTab === "history"
										? renderHistoryTab(view)
										: renderTelemetryTab(view),
					]),
			);
		},
	});
});
