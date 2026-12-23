import ui from "@opencode/ui";
import {
	cycleValue,
	findTreeParentKey,
	firstSelectableMenuIndex,
	GIT_BRANCH_SUBTABS,
	GIT_HISTORY_SUBTABS,
	GIT_TABS,
	GIT_WORKTREE_SUBTABS,
	type GitWorktreeSubTab,
	type KeyboardMenuItem,
	type KeyboardTreeItem,
	normalizeGitKeyName,
	resolveActiveKey,
	stepListSelection,
	stepMenuIndex,
} from "./git-keyboard";
import {
	buildGitGraphRows,
	buildPathTree,
	classifyGitRef,
	collectLinearRebaseRange,
	extractFileDiffFromPatch,
	filesInFolder,
	filterGitBranches,
	filterGitFiles,
	type GitBranchInfo,
	type GitBranchSubTab,
	type GitCherryPlan,
	type GitCommitDetail,
	type GitCommitSummary,
	type GitDiffPayload,
	type GitDiffSide,
	type GitFileChange,
	type GitGraphRow,
	type GitHistorySubTab,
	type GitOperationInfo,
	type GitRebaseAction,
	type GitRebasePlanItem,
	type GitRemoteInfo,
	type GitStashInfo,
	type GitStatusSummary,
	type GitSubTab,
	type GitTagInfo,
	type GitWorktreeInfo,
	gitKindGlyph,
	gitWriteNeedsConfirmation,
	orderedCherryPickShas,
	parseGitCherryPlan,
	parseGitCommitDetail,
	parseGitDiff,
	parseGitLog,
	parseGitOperation,
	parseGitRemotes,
	parseGitStashes,
	parseGitStatus,
	parseGitTags,
	parseGitWorktrees,
	parseGitWriteOutcome,
	validateRebasePlan,
} from "./model";
import {
	buildWorktreeSelectorOptions,
	filterWorktreeSelectorOptions,
	initialWorktreeSelectorValue,
	SESSION_WORKTREE_VALUE,
	sameWorktreePath,
	type WorktreeSelectorOption,
	worktreeReason,
} from "./worktree-selector";

export interface GitWorktreeContext {
	readonly sessionID: string;
	readonly sessionDirectory: string;
	readonly worktree: string | null;
	readonly recent: readonly string[];
}

export interface GitViewDeps {
	readonly ctx: WindowContext;
	readonly changed: ReturnType<WindowContext["CreateSignal"]>;
	readonly invokeCapability: (
		name: string,
		input?: Record<string, unknown>,
		directory?: string,
	) => Promise<{ ok: true; result: unknown } | { ok: false; error: string }>;
	readonly selectWorktree: (
		sessionID: string,
		path: string | null,
		directory?: string,
	) => Promise<{ ok: true } | { ok: false; error: string }>;
	readonly pruneWorktrees: (
		sessionID: string,
		directory?: string,
	) => Promise<{ ok: true } | { ok: false; error: string }>;
	readonly nextRequestId: () => string;
}

interface PendingConfirmation {
	readonly label: string;
	readonly directory: string;
	readonly payload: Record<string, unknown>;
	readonly digest: string;
	readonly action: string;
	readonly target: string;
}

export interface GitViewController {
	loadForDirectory(directory: string, tab?: GitSubTab): void;
	setSubTab(tab: GitSubTab, directory: string): void;
	setWorktreeContext(context: GitWorktreeContext | null): void;
	setExternalGitBusy(label: string | null): void;
	focusActiveList(): void;
	summary(): GitStatusSummary | null;
	version(): string;
	render(view: View, directory: string, width: number): UiNode;
}

const GIT_ROOT_KEY = "git-panel-root";
const GIT_LIST_KEY = "git-active-list";
const GIT_MENU_KEY = "git-keyboard-menu";
const GIT_PANEL_KEYS = [
	"j",
	"k",
	"h",
	"a",
	"/",
	"[",
	"]",
	" ",
	"Space",
	"Tab",
	"shift+Tab",
	"Shift+Tab",
	"Enter",
	"Escape",
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
];

interface KeyboardActionMenu {
	readonly label: string;
	readonly items: readonly KeyboardMenuItem[];
	readonly onPick: (id: string) => void;
	selectedIndex: number;
}

interface WorktreeSelectorState {
	readonly sessionID: string;
	readonly sessionDirectory: string;
	readonly options: readonly WorktreeSelectorOption[];
	readonly initialSelected: string | null;
	active: string;
}

type WorktreeSelectorRow =
	| { readonly kind: "header"; readonly key: string; readonly label: string }
	| {
			readonly kind: "option";
			readonly key: string;
			readonly option: WorktreeSelectorOption;
	  }
	| { readonly kind: "empty"; readonly key: string };

function worktreeDisplayName(value: string | null | undefined): string {
	const target = value?.trim() ?? "";
	if (!target) return "Session";
	const parts = target.split(/[\\/]/).filter(Boolean);
	return parts.at(-1) ?? target;
}

function sameSelectedWorktree(
	left: string | null | undefined,
	right: string | null | undefined,
): boolean {
	if (!left || !right) return !left && !right;
	return sameWorktreePath(left, right);
}

export function createGitView(deps: GitViewDeps): GitViewController {
	const {
		ctx,
		changed,
		invokeCapability: invokeCapabilityAt,
		selectWorktree,
		pruneWorktrees,
		nextRequestId,
	} = deps;
	const Composer = ctx.GetService("Composer");
	const Dialog = ctx.GetService("Dialog");
	const Diff = ctx.GetService("Diff");
	const Layout = ctx.GetService("Layout");
	const Menu = ctx.GetService("Menu");
	const System = ctx.GetService("System");
	const Toast = ctx.GetService("Toast");

	const fileFilterEditor = ctx.CreateEditor("");
	const branchFilterEditor = ctx.CreateEditor("");
	const worktreeSearchEditor = ctx.CreateEditor("");
	const rebaseMsgEditor = ctx.CreateEditor("");

	let loadedDirectory = "";
	let subTab: GitSubTab = "changes";
	let branchSubTab: GitBranchSubTab = "local";
	let historySubTab: GitHistorySubTab = "commits";
	let worktreeSubTab: GitWorktreeSubTab = "worktrees";
	let worktreeSessionID = "";
	let worktreeSessionDirectory = "";
	let worktreeSelected: string | null = null;
	let worktreeRecent: readonly string[] = [];
	let worktreeSelector: WorktreeSelectorState | null = null;
	let worktreeSelectorAttempt = 0;
	let worktreeSelecting = false;
	let worktreeSelectorCommitting = false;
	let worktreePruning = false;

	const invokeCapability: GitViewDeps["invokeCapability"] = (
		name,
		input,
		directory,
	) => invokeCapabilityAt(name, input, worktreeSessionDirectory || directory);

	const activeItemKeys: Record<string, string> = {};
	let keyboardMenu: KeyboardActionMenu | null = null;
	let activeListMounted = false;

	let statusSummary: GitStatusSummary | null = null;
	let operationInfo: GitOperationInfo | null = null;
	let statusLoading = false;
	let statusError = "";
	let statusAttempt = 0;

	let selectedFilePath = "";
	let diffSide: GitDiffSide = "all";
	let fileDiff: GitDiffPayload | null = null;
	let fileDiffDoc: DiffDocument | null = null;
	let fileDiffLoading = false;
	let fileDiffError = "";
	let fileDiffAttempt = 0;

	let tags: GitTagInfo[] = [];
	let tagsLoading = false;
	let tagsLoaded = false;
	let tagsError = "";
	let tagsAttempt = 0;

	let commits: GitCommitSummary[] = [];
	let commitsLoading = false;
	let commitsLoaded = false;
	let commitsError = "";
	let commitsAttempt = 0;

	let selectedCommitSha = "";
	let commitDetail: GitCommitDetail | null = null;
	let selectedCommitFilePath = "";
	let commitFileDiffDoc: DiffDocument | null = null;
	const collapsedCommitDirs = new Set<string>();
	let commitDetailLoading = false;
	let commitDetailError = "";
	let commitDetailAttempt = 0;

	let stashes: GitStashInfo[] = [];
	let stashesLoading = false;
	let stashesLoaded = false;
	let stashesError = "";
	let stashesAttempt = 0;

	let worktrees: GitWorktreeInfo[] = [];
	let remotes: GitRemoteInfo[] = [];
	let worktreesLoading = false;
	let worktreesLoaded = false;
	let worktreesError = "";
	let worktreesAttempt = 0;

	let localBusy = false;
	let externalBusyLabel = "";
	let busy = false;
	let activeLoadingToast: ToastHandle | null = null;
	let activeLoadingTitle = "";

	function syncBusy() {
		busy = localBusy || externalBusyLabel.length > 0;
	}

	function showLoadingToast(title: string, description: string) {
		if (activeLoadingToast && activeLoadingTitle === title) return;
		activeLoadingTitle = title;
		const spec: ToastSpec = {
			title,
			description,
			variant: "loading",
			persistent: true,
		};
		if (activeLoadingToast) {
			activeLoadingToast.Update(spec);
		} else {
			activeLoadingToast = Toast.Show(spec);
		}
	}

	function clearLoadingToast() {
		if (activeLoadingToast) {
			activeLoadingToast.Dismiss();
			activeLoadingToast = null;
		}
		activeLoadingTitle = "";
	}

	function startLocalGitOp(label: string) {
		localBusy = true;
		syncBusy();
		keyboardMenu = null;
		showLoadingToast(
			`Git: ${label}`,
			"Running Git operation — other Git actions are paused.",
		);
		changed.Fire();
	}

	function finishLocalGitOp(outcome?: { ok: boolean; message: string }) {
		localBusy = false;
		syncBusy();
		if (activeLoadingToast) {
			const handle = activeLoadingToast;
			activeLoadingToast = null;
			activeLoadingTitle = "";
			if (outcome) {
				handle.Update({
					title: "Git",
					description: outcome.message,
					variant: outcome.ok ? "success" : "error",
					persistent: false,
					duration: 4,
				});
			} else {
				handle.Dismiss();
			}
		} else if (outcome) {
			if (outcome.ok) Toast.Success("Git", outcome.message);
			else Toast.Error("Git", outcome.message);
		}
		if (externalBusyLabel) {
			showLoadingToast(
				externalBusyLabel,
				"Running Git operation — other Git actions are paused.",
			);
		}
		changed.Fire();
	}

	function setExternalGitBusy(label: string | null) {
		const next = label?.trim() ?? "";
		if (next === externalBusyLabel) return;
		const wasExternalBusy = externalBusyLabel.length > 0;
		externalBusyLabel = next;
		syncBusy();
		if (externalBusyLabel) {
			keyboardMenu = null;
			if (!localBusy) {
				showLoadingToast(
					externalBusyLabel,
					"Running Git operation — other Git actions are paused.",
				);
			}
		} else if (wasExternalBusy && !localBusy) {
			clearLoadingToast();
			if (loadedDirectory) {
				refreshCurrentTab(loadedDirectory);
			}
		}
		changed.Fire();
	}

	let pendingConfirm: PendingConfirmation | null = null;
	const collapsedChangeDirs = new Set<string>();
	const markedChangePaths = new Set<string>();
	const collapsedLocalBranchDirs = new Set<string>();
	const collapsedRemoteBranchDirs = new Set<string>();

	let cherryDirectory = "";
	let cherrySource = "";
	let cherryPlan: GitCherryPlan | null = null;
	let rebaseDirectory = "";
	let rebaseOnto = "";
	let rebaseItems: GitRebasePlanItem[] = [];
	let rebaseEditingSha = "";
	let cherryLoading = false;
	let cherryError = "";
	let cherryAttempt = 0;
	const cherryMarked = new Set<string>();

	let focusGen = 0;

	function cancelPendingFocus() {
		focusGen += 1;
	}

	function resolveActiveListKey(): string {
		if (keyboardMenu) return GIT_MENU_KEY;
		return activeListMounted ? GIT_LIST_KEY : GIT_ROOT_KEY;
	}

	function focusKey(resolveKey: () => string) {
		const gen = ++focusGen;
		Layout.Focus(resolveKey());
		task.delay(0.03, () => {
			if (gen !== focusGen) return;
			Layout.Focus(resolveKey());
		});
	}

	function focusActiveList() {
		focusKey(resolveActiveListKey);
	}

	function handleRowClick(
		scope: string,
		rowKey: string,
		_resolvedActiveKey: string,
		onOpen?: () => void,
	) {
		activeItemKeys[scope] = rowKey;
		if (onOpen) {
			onOpen();
			return;
		}
		changed.Fire();
		focusActiveList();
	}

	function handleRowHover(view: View, scope: string, rowKey: string) {
		return view.Handler((ev) => {
			if (ev.entered && activeItemKeys[scope] !== rowKey) {
				activeItemKeys[scope] = rowKey;
				changed.Fire();
			}
		});
	}

	function renderRowMenuButton(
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

	function openKeyboardActionMenu(
		label: string,
		items: readonly KeyboardMenuItem[],
		onPick: (id: string) => void,
	) {
		const selectedIndex = firstSelectableMenuIndex(items);
		if (selectedIndex < 0) return;
		keyboardMenu = { label, items, onPick, selectedIndex };
		changed.Fire();
		focusKey(() => GIT_MENU_KEY);
	}

	function isReadOnlyGitMenuItem(id: string): boolean {
		return id === "view" || id.startsWith("copy-");
	}

	function openMenuWithMode(
		pos: MenuPosition | "keyboard",
		label: string,
		items: MenuEntry[],
		onPick: (picked: string) => void | Promise<void>,
	) {
		const effectiveItems: MenuEntry[] = busy
			? items.map((entry) =>
					"kind" in entry && entry.kind === "separator"
						? entry
						: {
								...entry,
								enabled:
									entry.enabled !== false &&
									isReadOnlyGitMenuItem(entry.id ?? ""),
							},
				)
			: items;
		if (pos === "keyboard") {
			openKeyboardActionMenu(
				label,
				effectiveItems as readonly KeyboardMenuItem[],
				(picked) => {
					if (busy && !isReadOnlyGitMenuItem(picked)) return;
					task.spawn(async () => {
						await onPick(picked);
					});
				},
			);
			return;
		}
		task.spawn(async () => {
			const picked = await Menu.OpenAsync({
				...menuPlacement(pos),
				label,
				items: effectiveItems,
			});
			if (!picked) return;
			if (busy && !isReadOnlyGitMenuItem(picked)) return;
			await onPick(picked);
		});
	}

	fileFilterEditor.KeyPressed.Connect((key) => {
		if (key === "Escape") {
			fileFilterEditor.SetText("");
			changed.Fire();
			focusActiveList();
		}
	});

	branchFilterEditor.KeyPressed.Connect((key) => {
		if (key === "Escape") {
			branchFilterEditor.SetText("");
			changed.Fire();
			focusActiveList();
		}
	});

	worktreeSearchEditor.Changed.Connect(() => {
		if (!worktreeSelector) return;
		resolveWorktreeSelectorActive();
		changed.Fire();
	});

	worktreeSearchEditor.KeyPressed.Connect((key) => {
		if (!worktreeSelector) return;
		const normalized = normalizeGitKeyName(key);
		if (normalized === "ArrowDown" || normalized === "ArrowUp") {
			moveWorktreeSelectorActive(normalized === "ArrowDown" ? 1 : -1);
			changed.Fire();
			return;
		}
		if (normalized === "Escape") closeWorktreeSelector();
	});

	function resetCherryPick() {
		cherryAttempt += 1;
		cherryDirectory = "";
		cherrySource = "";
		cherryPlan = null;
		cherryLoading = false;
		cherryError = "";
		cherryMarked.clear();
	}

	function resetForDirectory(directory: string) {
		if (loadedDirectory === directory) return;
		loadedDirectory = directory;
		resetCherryPick();
		collapsedChangeDirs.clear();
		markedChangePaths.clear();
		collapsedLocalBranchDirs.clear();
		collapsedRemoteBranchDirs.clear();
		for (const key of Object.keys(activeItemKeys)) {
			delete activeItemKeys[key];
		}
		keyboardMenu = null;
		statusAttempt += 1;
		statusLoading = false;
		statusSummary = null;
		operationInfo = null;
		statusError = "";
		fileDiffAttempt += 1;
		fileDiffLoading = false;
		selectedFilePath = "";
		fileDiff = null;
		fileDiffDoc = null;
		fileDiffError = "";
		tagsAttempt += 1;
		tagsLoading = false;
		tagsLoaded = false;
		tags = [];
		tagsError = "";
		commitsAttempt += 1;
		commitsLoading = false;
		commitsLoaded = false;
		commits = [];
		commitsError = "";
		commitDetailAttempt += 1;
		commitDetailLoading = false;
		selectedCommitSha = "";
		commitDetail = null;
		selectedCommitFilePath = "";
		commitFileDiffDoc = null;
		collapsedCommitDirs.clear();
		commitDetailError = "";
		stashesAttempt += 1;
		stashesLoading = false;
		stashesLoaded = false;
		stashes = [];
		stashesError = "";
		worktreesAttempt += 1;
		worktreesLoading = false;
		worktreesLoaded = false;
		worktrees = [];
		remotes = [];
		worktreesError = "";
		pendingConfirm = null;
	}

	function loadStatus(directory: string) {
		resetForDirectory(directory);
		const attempt = ++statusAttempt;
		statusLoading = true;
		statusError = "";
		changed.Fire();
		task.spawn(async () => {
			const [changesRes, branchesRes, opRes] = await Promise.all([
				invokeCapability(
					"env_git_changes",
					{ repository: directory, session: true },
					directory,
				),
				invokeCapability(
					"env_git_branches",
					{ repository: directory, session: true },
					directory,
				),
				invokeCapability(
					"env_git_operation",
					{ repository: directory, session: true },
					directory,
				),
			]);
			if (attempt !== statusAttempt) return;
			statusLoading = false;
			if (!changesRes.ok) {
				statusError = changesRes.error;
				changed.Fire();
				return;
			}
			statusSummary = parseGitStatus(
				directory,
				changesRes.result,
				branchesRes.ok ? branchesRes.result : undefined,
			);
			operationInfo = opRes.ok ? parseGitOperation(opRes.result) : null;
			const currentFilePaths = new Set(statusSummary.files.map((f) => f.path));
			for (const p of markedChangePaths) {
				if (!currentFilePaths.has(p)) {
					markedChangePaths.delete(p);
				}
			}
			if (selectedFilePath && !currentFilePaths.has(selectedFilePath)) {
				selectedFilePath = "";
				fileDiff = null;
				fileDiffDoc = null;
			}
			changed.Fire();
		});
	}

	function loadFileDiff(directory: string, path: string, side: GitDiffSide) {
		selectedFilePath = path;
		diffSide = side;
		const attempt = ++fileDiffAttempt;
		fileDiffLoading = true;
		fileDiffError = "";
		fileDiff = null;
		fileDiffDoc = null;
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability(
				"env_git_diff",
				{ repository: directory, session: true, path, side },
				directory,
			);
			if (attempt !== fileDiffAttempt) return;
			fileDiffLoading = false;
			if (!res.ok) {
				fileDiffError = res.error;
				changed.Fire();
				return;
			}
			const parsed = parseGitDiff(res.result);
			fileDiff = parsed;
			fileDiffDoc =
				parsed && !parsed.binary && parsed.diff.trim().length > 0
					? Diff.FromPatch(parsed.diff)
					: null;
			changed.Fire();
		});
	}

	function loadTags(directory: string) {
		const attempt = ++tagsAttempt;
		tagsLoading = true;
		tagsError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability(
				"env_git_tags",
				{ repository: directory, session: true },
				directory,
			);
			if (attempt !== tagsAttempt) return;
			tagsLoading = false;
			tagsLoaded = true;
			if (!res.ok) {
				tagsError = res.error;
				changed.Fire();
				return;
			}
			tags = parseGitTags(res.result);
			changed.Fire();
		});
	}

	function loadCommits(directory: string) {
		const attempt = ++commitsAttempt;
		commitsLoading = true;
		commitsError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability(
				"env_git_log",
				{ repository: directory, session: true },
				directory,
			);
			if (attempt !== commitsAttempt) return;
			commitsLoading = false;
			commitsLoaded = true;
			if (!res.ok) {
				commitsError = res.error;
				changed.Fire();
				return;
			}
			commits = parseGitLog(res.result);
			changed.Fire();
		});
	}

	function loadCommitDetail(directory: string, sha: string) {
		selectedCommitSha = sha;
		const attempt = ++commitDetailAttempt;
		commitDetailLoading = true;
		commitDetailError = "";
		commitDetail = null;
		selectedCommitFilePath = "";
		commitFileDiffDoc = null;
		collapsedCommitDirs.clear();
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability(
				"env_git_commit",
				{ repository: directory, session: true, sha },
				directory,
			);
			if (attempt !== commitDetailAttempt) return;
			commitDetailLoading = false;
			if (!res.ok) {
				commitDetailError = res.error;
				changed.Fire();
				return;
			}
			commitDetail = parseGitCommitDetail(res.result);
			changed.Fire();
		});
	}

	function loadStashes(directory: string) {
		const attempt = ++stashesAttempt;
		stashesLoading = true;
		stashesError = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await invokeCapability(
				"env_git_stashes",
				{ repository: directory, session: true },
				directory,
			);
			if (attempt !== stashesAttempt) return;
			stashesLoading = false;
			stashesLoaded = true;
			if (!res.ok) {
				stashesError = res.error;
				changed.Fire();
				return;
			}
			stashes = parseGitStashes(res.result);
			changed.Fire();
		});
	}

	function loadWorktrees(directory: string) {
		const attempt = ++worktreesAttempt;
		worktreesLoading = true;
		worktreesError = "";
		changed.Fire();
		task.spawn(async () => {
			const [wtRes, remRes] = await Promise.all([
				invokeCapability(
					"env_git_worktrees",
					{ repository: directory, session: true },
					directory,
				),
				invokeCapability(
					"env_git_remotes",
					{ repository: directory, session: true },
					directory,
				),
			]);
			if (attempt !== worktreesAttempt) return;
			worktreesLoading = false;
			worktreesLoaded = true;
			if (!wtRes.ok && !remRes.ok) {
				worktreesError = wtRes.error;
				changed.Fire();
				return;
			}
			worktrees = wtRes.ok ? parseGitWorktrees(wtRes.result) : [];
			remotes = remRes.ok ? parseGitRemotes(remRes.result) : [];
			changed.Fire();
		});
	}

	function refreshCurrentTab(directory: string) {
		loadStatus(directory);
		if (subTab === "branches" && branchSubTab === "tags") {
			loadTags(directory);
		} else if (subTab === "history") {
			if (historySubTab === "commits") loadCommits(directory);
			else loadStashes(directory);
		} else if (subTab === "worktrees") {
			loadWorktrees(directory);
		}
		if (selectedFilePath) {
			loadFileDiff(directory, selectedFilePath, diffSide);
		}
	}

	function worktreeSelectorVisible(): WorktreeSelectorOption[] {
		const selector = worktreeSelector;
		if (!selector) return [];
		return filterWorktreeSelectorOptions(
			selector.options,
			worktreeSearchEditor.Text(),
		);
	}

	function resolveWorktreeSelectorActive() {
		const selector = worktreeSelector;
		if (!selector) return;
		const visible = worktreeSelectorVisible();
		if (visible.length === 0) {
			selector.active = "";
			return;
		}
		if (!visible.some((option) => option.value === selector.active))
			selector.active = visible[0]?.value ?? "";
	}

	function moveWorktreeSelectorActive(delta: 1 | -1) {
		const selector = worktreeSelector;
		if (!selector) return;
		const values = worktreeSelectorVisible().map((option) => option.value);
		if (values.length === 0) {
			selector.active = "";
			return;
		}
		selector.active = stepListSelection(values, selector.active, delta);
	}

	function resetWorktreeSelectorState() {
		worktreeSelector = null;
		worktreeSearchEditor.SetText("");
		worktreeSelectorAttempt += 1;
	}

	function dismissWorktreeSelector() {
		resetWorktreeSelectorState();
		if (!worktreeSelectorCommitting) worktreeSelecting = false;
		changed.Fire();
	}

	function closeWorktreeSelector() {
		resetWorktreeSelectorState();
		if (Dialog.IsOpen("worktree-selector")) Dialog.Close();
		if (!worktreeSelectorCommitting) worktreeSelecting = false;
		changed.Fire();
	}

	function commitWorktreeSelector(value: string) {
		const selector = worktreeSelector;
		if (!selector || worktreeSelectorCommitting) return;
		if (worktreeSessionID !== selector.sessionID) {
			closeWorktreeSelector();
			return;
		}
		const liveSessionDirectory = worktreeSessionDirectory;
		if (
			!liveSessionDirectory ||
			!sameWorktreePath(liveSessionDirectory, selector.sessionDirectory)
		) {
			closeWorktreeSelector();
			return;
		}
		const nextPath = value === SESSION_WORKTREE_VALUE ? null : value;
		if (sameSelectedWorktree(nextPath, worktreeSelected)) {
			closeWorktreeSelector();
			return;
		}
		worktreeSelectorCommitting = true;
		resetWorktreeSelectorState();
		if (Dialog.IsOpen("worktree-selector")) Dialog.Close();
		task.spawn(async () => {
			try {
				const result = await selectWorktree(
					selector.sessionID,
					nextPath,
					liveSessionDirectory,
				);
				if (!result.ok) {
					Toast.Error(
						"Git",
						result.error || "Could not select the Git worktree.",
					);
					return;
				}
				Toast.Success(
					"Git",
					nextPath
						? `Git view switched to ${nextPath}.`
						: "Git view switched to the session directory.",
				);
				focusActiveList();
			} finally {
				worktreeSelectorCommitting = false;
				worktreeSelecting = false;
				changed.Fire();
			}
		});
	}

	function openWorktreeSelector(directory: string) {
		if (busy || worktreeSelecting) return;
		const sessionID = worktreeSessionID;
		const sessionDirectory = worktreeSessionDirectory || directory;
		if (!sessionID || !sessionDirectory) return;
		worktreeSelecting = true;
		const attempt = ++worktreeSelectorAttempt;
		task.spawn(async () => {
			let opened = false;
			try {
				const res = await invokeCapability(
					"env_git_worktrees",
					{ repository: sessionDirectory, session: true },
					sessionDirectory,
				);
				if (attempt !== worktreeSelectorAttempt) return;
				if (!res.ok) {
					Toast.Error("Git", res.error || "Could not load worktrees.");
					return;
				}
				if (worktreeSessionID !== sessionID) return;
				const liveSessionDirectory = worktreeSessionDirectory || directory;
				if (
					!liveSessionDirectory ||
					!sameWorktreePath(liveSessionDirectory, sessionDirectory)
				)
					return;
				const options = buildWorktreeSelectorOptions({
					worktrees: parseGitWorktrees(res.result),
					recent: worktreeRecent,
					sessionDirectory: liveSessionDirectory,
				});
				const openedSelector: WorktreeSelectorState = {
					sessionID,
					sessionDirectory: liveSessionDirectory,
					options,
					initialSelected: worktreeSelected,
					active: initialWorktreeSelectorValue(
						options,
						worktreeSelected,
						liveSessionDirectory,
					),
				};
				worktreeSelector = openedSelector;
				worktreeSearchEditor.SetText("");
				opened = true;
				changed.Fire();
				Dialog.Open("worktree-selector");
				task.delay(0.03, () => {
					if (
						worktreeSelector === openedSelector &&
						Dialog.IsOpen("worktree-selector")
					)
						worktreeSearchEditor.Focus();
				});
			} finally {
				if (!opened && attempt === worktreeSelectorAttempt) {
					worktreeSelecting = false;
					changed.Fire();
				}
			}
		});
	}

	function renderWorktreeSelectorDialog(view: View): UiNode {
		const selector = worktreeSelector;
		if (!selector) return ui.col({ w: "full", h: "full" });
		const query = worktreeSearchEditor.Text();
		const visible = filterWorktreeSelectorOptions(selector.options, query);
		if (visible.length === 0) selector.active = "";
		else resolveWorktreeSelectorActive();
		const liveSelected =
			worktreeSessionID === selector.sessionID
				? worktreeSelected
				: selector.initialSelected;
		const hasRecent = visible.some((option) => option.group === "recent");
		const rows: WorktreeSelectorRow[] = [];
		let lastGroup = "";
		for (const option of visible) {
			if (option.group !== "session" && option.group !== lastGroup) {
				rows.push({
					kind: "header",
					key: `header:${option.group}`,
					label:
						option.group === "recent"
							? "Recent"
							: hasRecent
								? "Other worktrees"
								: "Worktrees",
				});
			}
			rows.push({
				kind: "option",
				key: `option:${option.value}`,
				option,
			});
			lastGroup = option.group;
		}
		if (rows.length === 0) rows.push({ kind: "empty", key: "empty" });
		const activeRowIndex = rows.findIndex(
			(row) => row.kind === "option" && row.option.value === selector.active,
		);
		const listVersion = `${worktreeSearchEditor.Version()}:${selector.active}:${liveSelected ?? ""}:${worktreeSessionID}:${changed.Version()}`;
		return ui.col({ w: "full", h: "full", minH: 0, gap: 8, px: 14, py: 14 }, [
			ui.field({
				key: "git-worktree-search",
				editor: worktreeSearchEditor,
				label: "Search worktrees",
				placeholder: "Search worktrees by branch, path, or reason…",
				icon: "magnifying-glass",
				clearable: query.length > 0,
				w: "full",
				keys: ["ArrowUp", "ArrowDown", "Escape"],
				onSubmit: view.Handler(() => {
					const active = worktreeSelector?.active;
					if (active) commitWorktreeSelector(active);
				}),
			}),
			ui.listbox(
				{
					key: "git-worktree-listbox",
					label: "Git worktrees",
					direction: "col",
					w: "full",
					grow: 1,
					minH: 0,
					px: 4,
					py: 4,
					fill: "bg-weak",
					border: "border-weak",
					borderWidth: 1,
					radius: 6,
					clip: true,
				},
				[
					ui.virtualList({
						key: "git-worktree-selector-list",
						w: "full",
						grow: 1,
						minH: 0,
						count: rows.length,
						estimatedRowHeight: 24,
						version: listVersion,
						rowKey: (index) => rows[index]?.key ?? String(index),
						scrollToIndex: activeRowIndex >= 0 ? activeRowIndex : undefined,
						renderRow: (index) => {
							const row = rows[index];
							if (!row) return ui.row({});
							if (row.kind === "header") {
								return ui.text(row.label, {
									key: `git-wt-header-${row.key}`,
									role: "heading",
									size: 10,
									weight: "semibold",
									color: "text-weaker",
									px: 6,
									pt: 4,
									pb: 1,
								});
							}
							if (row.kind === "empty") {
								return ui.row({ w: "full", py: 12, justify: "center" }, [
									ui.text(
										query.trim()
											? "No matching worktrees."
											: "No worktrees found.",
										{ size: 12, color: "text-weak" },
									),
								]);
							}
							const option = row.option;
							const isSession = option.path === null;
							const isActive = option.value === selector.active;
							const selectedNow = isSession
								? !liveSelected ||
									sameWorktreePath(liveSelected, selector.sessionDirectory)
								: Boolean(
										liveSelected &&
											option.path &&
											sameWorktreePath(option.path, liveSelected),
									);
							const tags: string[] = [];
							if (selectedNow) tags.push("selected");
							if (option.current) tags.push("current");
							if (option.main) tags.push("main");
							const accessible = [
								option.label,
								option.detail,
								option.reason,
								...tags,
							]
								.filter(Boolean)
								.join(" · ");
							return ui.option(
								{
									key: `git-wt-option-${option.value}`,
									w: "full",
									px: 6,
									py: 2,
									direction: "row",
									align: "center",
									gap: 6,
									radius: 4,
									selected: isActive,
									fill: isActive ? "surface-selected" : undefined,
									hover: isActive ? undefined : "surface-hover",
									label: accessible,
									help: accessible,
									onPress: view.Handler(() =>
										commitWorktreeSelector(option.value),
									),
								},
								[
									ui.icon(isSession ? "folder" : "git-worktree", {
										size: 12,
										color: selectedNow
											? "accent"
											: isActive
												? "text-strong"
												: "icon-weak",
									}),
									ui.text(option.label, {
										size: 12,
										weight: isActive || selectedNow ? "semibold" : "regular",
										color:
											isActive || selectedNow ? "text-strong" : "text-base",
										truncate: true,
										maxW: 150,
									}),
									ui.text(option.detail, {
										size: 10,
										mono: true,
										color: "text-weaker",
										truncate: true,
										grow: 1,
										minW: 0,
									}),
									option.reason
										? ui.text(option.reason, {
												size: 10,
												color: option.merged ? "status-success" : "text-weaker",
												truncate: true,
												maxW: 190,
											})
										: null,
									tags.length > 0
										? ui.text(tags.join(" · "), {
												size: 10,
												color: selectedNow ? "accent" : "text-weak",
												noWrap: true,
											})
										: null,
								],
							);
						},
					}),
				],
			),
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.text(
					query.trim().length > 0
						? `${visible.length} of ${selector.options.length} results`
						: `${selector.options.length} options`,
					{ size: 10, color: "text-weaker" },
				),
				ui.spacer(),
				ui.text("↑↓ move · ↵ select · esc close", {
					size: 10,
					mono: true,
					color: "text-weaker",
				}),
			]),
		]);
	}

	async function promptPassphrase(
		label: string,
		retry: boolean,
	): Promise<string | null> {
		const entered = await Dialog.PromptAsync({
			title: "SSH key passphrase",
			body: retry
				? `Passphrase was rejected for ${label}. Enter your SSH key passphrase to retry.`
				: `${label} requires your SSH key passphrase. It is used once and never stored.`,
			placeholder: "Passphrase",
			confirmLabel: "Continue",
			secret: true,
		});
		return entered ? entered : null;
	}

	function runGitAction(
		label: string,
		directory: string,
		payload: Record<string, unknown>,
		refreshDiffPath?: string,
		onSuccess?: () => void,
	) {
		if (busy) return;
		startLocalGitOp(label);
		const actionName = typeof payload.action === "string" ? payload.action : "";
		const supportsPassphrase = actionName === "fetch" || actionName === "pull";
		task.spawn(async () => {
			let passphrase: string | undefined;
			let attempt = 0;
			while (true) {
				const res = await invokeCapability(
					"env_git_action",
					{
						repository: directory,
						session: true,
						...payload,
						...(passphrase ? { passphrase } : {}),
					},
					directory,
				);
				if (!res.ok) {
					finishLocalGitOp({ ok: false, message: res.error });
					return;
				}
				const rec =
					res.result && typeof res.result === "object"
						? (res.result as Record<string, unknown>)
						: undefined;
				const status =
					typeof rec?.status === "string" ? rec.status : "completed";
				const output = typeof rec?.output === "string" ? rec.output.trim() : "";
				const reason = typeof rec?.reason === "string" ? rec.reason : "";
				if (
					supportsPassphrase &&
					(status === "refused" || status === "failed") &&
					reason === "passphrase-required" &&
					attempt < 3 &&
					directory === loadedDirectory
				) {
					const nextPassphrase = await promptPassphrase(label, attempt > 0);
					if (!nextPassphrase || directory !== loadedDirectory) {
						finishLocalGitOp();
						return;
					}
					passphrase = nextPassphrase;
					attempt += 1;
					continue;
				}
				const failed = status === "refused" || status === "failed";
				if (!failed && directory === loadedDirectory) {
					onSuccess?.();
				}
				finishLocalGitOp(
					failed
						? {
								ok: false,
								message: output || reason || `${label} ${status}.`,
							}
						: { ok: true, message: `${label} completed.` },
				);
				if (directory === loadedDirectory) {
					refreshCurrentTab(directory);
					if (refreshDiffPath && refreshDiffPath === selectedFilePath) {
						loadFileDiff(directory, refreshDiffPath, diffSide);
					}
				}
				return;
			}
		});
	}

	function executeGitWrite(
		label: string,
		directory: string,
		payload: Record<string, unknown>,
		confirmDigest?: string,
		onSuccess?: () => void,
		skipConfirmBanner?: boolean,
	) {
		if (busy) return;
		startLocalGitOp(label);
		const payloadAction =
			typeof payload.action === "string" ? payload.action : "";
		const supportsPassphrase =
			payloadAction === "push" ||
			payloadAction === "push-force" ||
			payloadAction === "push-tag";
		task.spawn(async () => {
			let requestId = nextRequestId();
			let activeDigest = confirmDigest;
			const input: Record<string, unknown> = {
				repository: directory,
				session: true,
				requestId,
				...payload,
				...(activeDigest ? { confirm: activeDigest } : {}),
			};
			const res = await invokeCapability("env_git_write", input, directory);
			if (!res.ok) {
				finishLocalGitOp({ ok: false, message: res.error });
				return;
			}
			let parsed = parseGitWriteOutcome(res.result);
			if (parsed && parsed.status === "confirmation-required") {
				const actionName = payloadAction || parsed.action;
				if (
					!activeDigest &&
					(skipConfirmBanner || !gitWriteNeedsConfirmation(actionName))
				) {
					activeDigest = parsed.digest;
					const applyRes = await invokeCapability(
						"env_git_write",
						{
							repository: directory,
							session: true,
							requestId,
							...payload,
							confirm: activeDigest,
						},
						directory,
					);
					if (!applyRes.ok) {
						finishLocalGitOp({ ok: false, message: applyRes.error });
						return;
					}
					parsed = parseGitWriteOutcome(applyRes.result);
				} else {
					if (directory === loadedDirectory) {
						pendingConfirm = {
							label,
							directory,
							payload,
							digest: parsed.digest,
							action: parsed.action || actionName,
							target: parsed.target,
						};
					}
					finishLocalGitOp();
					return;
				}
			}
			if (directory === loadedDirectory) {
				pendingConfirm = null;
			}
			let attempt = 0;
			while (
				supportsPassphrase &&
				activeDigest &&
				parsed &&
				parsed.status !== "confirmation-required" &&
				(parsed.outcomeStatus === "refused" ||
					parsed.outcomeStatus === "failed") &&
				parsed.reason === "passphrase-required" &&
				attempt < 3 &&
				directory === loadedDirectory
			) {
				const nextPassphrase = await promptPassphrase(label, attempt > 0);
				if (!nextPassphrase || directory !== loadedDirectory) {
					finishLocalGitOp();
					return;
				}
				requestId = nextRequestId();
				const retryRes = await invokeCapability(
					"env_git_write",
					{
						repository: directory,
						session: true,
						requestId,
						...payload,
						passphrase: nextPassphrase,
						confirm: activeDigest,
					},
					directory,
				);
				if (!retryRes.ok) {
					finishLocalGitOp({ ok: false, message: retryRes.error });
					return;
				}
				parsed = parseGitWriteOutcome(retryRes.result);
				attempt += 1;
			}
			if (parsed && parsed.status === "confirmation-required") {
				if (directory === loadedDirectory) {
					pendingConfirm = {
						label,
						directory,
						payload,
						digest: parsed.digest,
						action: parsed.action || payloadAction,
						target: parsed.target,
					};
				}
				finishLocalGitOp({
					ok: false,
					message: `${label} requires fresh confirmation.`,
				});
			} else if (
				parsed &&
				(parsed.outcomeStatus === "refused" ||
					parsed.outcomeStatus === "failed")
			) {
				finishLocalGitOp({
					ok: false,
					message:
						parsed.output.trim() ||
						parsed.reason ||
						`${label} ${parsed.outcomeStatus}.`,
				});
			} else {
				if (directory === loadedDirectory) {
					onSuccess?.();
				}
				finishLocalGitOp({ ok: true, message: `${label} completed.` });
			}
			if (directory === loadedDirectory) {
				refreshCurrentTab(directory);
			}
		});
	}

	function inferPushRemote(): string {
		const upstream = statusSummary?.upstream;
		if (upstream?.includes("/")) {
			return upstream.split("/")[0] || "origin";
		}
		return remotes[0]?.name || "origin";
	}

	function gitMarkerColor(kind: string): Color {
		switch (kind) {
			case "added":
			case "untracked":
				return "status-success";
			case "deleted":
			case "conflicted":
				return "status-danger";
			case "modified":
			case "renamed":
			case "copied":
				return "status-warning";
			default:
				return "text-weak";
		}
	}

	function runBatchGitStageAction(
		action: "stage" | "unstage",
		label: string,
		directory: string,
		paths: readonly string[],
		onSuccess?: () => void,
	) {
		if (busy || paths.length === 0) return;
		if (paths.length === 1) {
			const only = paths[0];
			if (only) {
				runGitAction(label, directory, { action, path: only }, only, onSuccess);
			}
			return;
		}
		startLocalGitOp(label);
		task.spawn(async () => {
			let failedError = "";
			for (const filePath of paths) {
				if (directory !== loadedDirectory) {
					finishLocalGitOp();
					return;
				}
				const res = await invokeCapability(
					"env_git_action",
					{ repository: directory, session: true, action, path: filePath },
					directory,
				);
				if (!res.ok) {
					failedError = res.error;
					break;
				}
				const data = res.result as Record<string, unknown> | undefined;
				const outcomeStatus =
					typeof data?.status === "string" ? data.status : "";
				if (outcomeStatus === "refused" || outcomeStatus === "failed") {
					failedError =
						(typeof data?.output === "string" && data.output.trim()) ||
						(typeof data?.reason === "string" && data.reason) ||
						`${label} ${outcomeStatus}.`;
					break;
				}
			}
			if (!failedError && directory === loadedDirectory) {
				onSuccess?.();
			}
			finishLocalGitOp(
				failedError
					? { ok: false, message: failedError }
					: { ok: true, message: `${label} completed.` },
			);
			if (directory === loadedDirectory) {
				loadStatus(directory);
				if (selectedFilePath && paths.includes(selectedFilePath)) {
					loadFileDiff(directory, selectedFilePath, diffSide);
				}
			}
		});
	}

	function promptCommitPaths(
		directory: string,
		targetLabel: string,
		paths: readonly string[],
		onSuccess?: () => void,
	) {
		if (busy || paths.length === 0) return;
		task.spawn(async () => {
			const entered = await Dialog.PromptAsync({
				title: "Commit changes",
				body: `Commit ${targetLabel} (${paths.length} file${paths.length === 1 ? "" : "s"}).`,
				placeholder: "Commit message…",
				confirmLabel: "Commit",
			});
			const message = entered?.trim();
			if (!message || directory !== loadedDirectory) return;
			executeGitWrite(
				`Commit ${targetLabel}`,
				directory,
				{ action: "commit-paths", paths, message },
				undefined,
				() => {
					onSuccess?.();
					if (selectedFilePath && paths.includes(selectedFilePath)) {
						selectedFilePath = "";
						fileDiff = null;
						fileDiffDoc = null;
					}
				},
			);
		});
	}

	function promptDiscardPaths(
		directory: string,
		targetLabel: string,
		paths: readonly string[],
	) {
		if (busy || paths.length === 0) return;
		task.spawn(async () => {
			const confirmed = await Dialog.ConfirmAsync({
				title: "Discard changes",
				body: `Permanently discard uncommitted changes in ${targetLabel} (${paths.length} file${paths.length === 1 ? "" : "s"})? This cannot be undone.`,
				confirmLabel: "Discard",
				destructive: true,
			});
			if (!confirmed || directory !== loadedDirectory) return;
			executeGitWrite(
				`Discard ${targetLabel}`,
				directory,
				{ action: "discard-paths", paths },
				undefined,
				() => {
					if (selectedFilePath && paths.includes(selectedFilePath)) {
						selectedFilePath = "";
						fileDiff = null;
						fileDiffDoc = null;
					}
				},
				true,
			);
		});
	}

	interface MenuPosition {
		readonly anchorKey: string;
		readonly x?: number;
		readonly y?: number;
	}

	function menuPlacement(
		pos: MenuPosition,
	): Pick<MenuOpenSpec, "anchorKey" | "x" | "y" | "side" | "align"> {
		if (typeof pos.x === "number" && typeof pos.y === "number") {
			return { x: pos.x, y: pos.y };
		}
		return { anchorKey: pos.anchorKey, side: "bottom", align: "end" };
	}

	function openChangesItemMenu(
		directory: string,
		targetLabel: string,
		targetFiles: readonly GitFileChange[],
		isFolder: boolean,
		pos: MenuPosition | "keyboard",
	) {
		if (busy || targetFiles.length === 0) return;
		const unstaged = targetFiles.filter((f) => f.worktree || !f.staged);
		const staged = targetFiles.filter((f) => f.staged);
		const paths = targetFiles.map((f) => f.path);
		const overLimit = paths.length > 256;
		const items: MenuEntry[] = [];
		if (unstaged.length > 0) {
			items.push({
				id: "stage",
				title: isFolder ? `Stage folder (${unstaged.length})` : "Stage",
				icon: "plus",
			});
		}
		if (staged.length > 0) {
			items.push({
				id: "unstage",
				title: isFolder ? `Unstage folder (${staged.length})` : "Unstage",
				icon: "minus",
			});
		}
		if (items.length > 0) {
			items.push({ kind: "separator" });
		}
		items.push(
			{
				id: "commit",
				title: isFolder ? `Commit folder (${paths.length})…` : "Commit file…",
				icon: "git-commit",
				enabled: !overLimit,
				detail: overLimit ? "Max 256 files" : undefined,
			},
			{
				id: "stash",
				title: isFolder ? `Stash folder (${paths.length})` : "Stash file",
				icon: "git-stash",
				enabled: !overLimit,
				detail: overLimit ? "Max 256 files" : undefined,
			},
			{ kind: "separator" },
			{
				id: "discard",
				title: isFolder
					? `Discard folder (${paths.length})…`
					: "Discard changes…",
				icon: "trash",
				danger: true,
				enabled: !overLimit,
				detail: overLimit ? "Max 256 files" : undefined,
			},
		);
		openMenuWithMode(pos, targetLabel, items, (picked) => {
			if (directory !== loadedDirectory) return;
			switch (picked) {
				case "stage":
					runBatchGitStageAction(
						"stage",
						`Stage ${targetLabel}`,
						directory,
						unstaged.map((f) => f.path),
					);
					break;
				case "unstage":
					runBatchGitStageAction(
						"unstage",
						`Unstage ${targetLabel}`,
						directory,
						staged.map((f) => f.path),
					);
					break;
				case "commit":
					promptCommitPaths(directory, targetLabel, paths);
					break;
				case "stash":
					executeGitWrite(
						`Stash ${targetLabel}`,
						directory,
						{ action: "stash", paths },
						undefined,
						() => {
							if (selectedFilePath && paths.includes(selectedFilePath)) {
								selectedFilePath = "";
								fileDiff = null;
								fileDiffDoc = null;
							}
						},
					);
					break;
				case "discard":
					promptDiscardPaths(directory, targetLabel, paths);
					break;
			}
		});
	}

	function renderTreeFolderRow(
		view: View,
		entry: {
			readonly id: string;
			readonly name: string;
			readonly depth: number;
			readonly collapsed: boolean;
			readonly count: number;
		},
		collapsedSet: Set<string>,
		options?: {
			readonly key?: string;
			readonly active?: boolean;
			readonly onPress?: UiHandler;
			readonly onHover?: UiHandler;
			readonly onContextMenu?: UiHandler;
			readonly onMenu?: () => void;
			readonly selection?: {
				readonly checked: boolean;
				readonly indeterminate: boolean;
				readonly onToggle: (checked: boolean) => void;
			};
		},
	): UiNode {
		const toggleCollapse =
			options?.onPress ??
			view.Handler(() => {
				if (collapsedSet.has(entry.id)) {
					collapsedSet.delete(entry.id);
				} else {
					collapsedSet.add(entry.id);
				}
				changed.Fire();
			});
		const isActive = Boolean(options?.active);
		const menuAnchorKey = options?.key
			? `${options.key}:menu`
			: `folder:${entry.id}:menu`;
		const menuButton = options?.onMenu
			? renderRowMenuButton(view, menuAnchorKey, isActive, options.onMenu)
			: null;
		const labelRow = [
			ui.text(entry.collapsed ? "▸" : "▾", {
				size: 11,
				color: isActive ? "text-strong" : "text-weaker",
			}),
			ui.text(entry.name, {
				size: 12,
				weight: isActive ? "semibold" : "medium",
				color: isActive ? "text-strong" : "text-weak",
				truncate: true,
				grow: 1,
				minW: 0,
			}),
			ui.text(String(entry.count), {
				size: 10,
				mono: true,
				color: "text-weaker",
			}),
		];
		return ui.frame(
			{
				...(options?.key ? { key: options.key } : {}),
				direction: "row",
				w: "full",
				pl: 6 + entry.depth * 14,
				pr: 6,
				py: 4,
				gap: 5,
				align: "center",
				radius: 4,
				hoverGroup: true,
				fill: isActive ? "surface-selected" : undefined,
				hover: isActive ? undefined : "surface-hover",
				help: entry.id,
				...(options?.selection ? {} : { onPress: toggleCollapse }),
				...(options?.onHover ? { onHover: options.onHover } : {}),
				...(options?.onContextMenu
					? { onContextMenu: options.onContextMenu }
					: {}),
			},
			options?.selection
				? [
						ui.checkbox({
							text: "",
							label: `Mark folder ${entry.id}`,
							checked: options.selection.checked,
							indeterminate: options.selection.indeterminate,
							onChange: view.Handler((ev) => {
								options.selection?.onToggle(Boolean(ev.checked));
							}),
						}),
						ui.frame(
							{
								direction: "row",
								grow: 1,
								minW: 0,
								gap: 5,
								align: "center",
								onPress: toggleCollapse,
							},
							labelRow,
						),
						menuButton,
					]
				: [...labelRow, menuButton],
		);
	}

	function renderFileTreeLeaf(
		view: View,
		directory: string,
		entry: {
			readonly name: string;
			readonly depth: number;
			readonly item: GitFileChange;
		},
		activeKey: string,
	): UiNode {
		const file = entry.item;
		const navKey = `file:${file.path}`;
		const isSelected = navKey === activeKey;
		const isMarked = markedChangePaths.has(file.path);
		const rowKey = `git-change-file:${file.path}`;
		const menuAnchorKey = `${rowKey}:menu`;
		return ui.frame(
			{
				key: rowKey,
				direction: "row",
				w: "full",
				pl: 8 + entry.depth * 14,
				pr: 6,
				py: 4,
				gap: 6,
				align: "center",
				radius: 4,
				hoverGroup: true,
				fill: isSelected ? "surface-selected" : undefined,
				hover: isSelected ? undefined : "surface-hover",
				help: file.originalPath
					? `${file.originalPath} → ${file.path}`
					: file.path,
				onHover: handleRowHover(view, "changes", navKey),
				onContextMenu: view.Handler((ev) => {
					activeItemKeys.changes = navKey;
					openChangesItemMenu(directory, entry.name, [file], false, {
						anchorKey: rowKey,
						x: ev.x,
						y: ev.y,
					});
				}),
			},
			[
				ui.checkbox({
					text: "",
					label: `Mark ${file.path}`,
					checked: isMarked,
					onChange: view.Handler((ev) => {
						if (ev.checked) markedChangePaths.add(file.path);
						else markedChangePaths.delete(file.path);
						changed.Fire();
					}),
				}),
				ui.frame(
					{
						direction: "row",
						grow: 1,
						minW: 0,
						gap: 6,
						align: "center",
						onPress: view.Handler(() => {
							handleRowClick("changes", navKey, activeKey, () => {
								const defaultSide: GitDiffSide =
									file.staged && !file.worktree
										? "staged"
										: !file.staged && file.worktree
											? "worktree"
											: "all";
								loadFileDiff(directory, file.path, defaultSide);
							});
						}),
					},
					[
						ui.text(gitKindGlyph(file.status), {
							size: 11,
							mono: true,
							weight: "semibold",
							color: gitMarkerColor(file.status),
						}),
						ui.text(entry.name, {
							size: 12,
							weight: isSelected ? "semibold" : "regular",
							color: isSelected ? "text-strong" : "text-base",
							truncate: true,
							grow: 1,
							minW: 0,
						}),
					],
				),
				typeof file.additions === "number" && file.additions > 0
					? ui.text(`+${file.additions}`, {
							size: 10,
							mono: true,
							color: "status-success",
						})
					: null,
				typeof file.deletions === "number" && file.deletions > 0
					? ui.text(`-${file.deletions}`, {
							size: 10,
							mono: true,
							color: "status-danger",
						})
					: null,
				file.staged ? ui.badge({ text: "staged", variant: "success" }) : null,
				renderRowMenuButton(view, menuAnchorKey, isSelected, () => {
					activeItemKeys.changes = navKey;
					openChangesItemMenu(directory, entry.name, [file], false, {
						anchorKey: menuAnchorKey,
					});
				}),
			],
		);
	}

	function renderDiffPane(view: View, directory: string): UiNode {
		return ui.col({ w: "full", grow: 1, minW: 0, minH: 0, gap: 6 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.text(selectedFilePath, {
					size: 12,
					mono: true,
					weight: "semibold",
					color: "text-strong",
					truncate: true,
					grow: 1,
					minW: 0,
				}),
				ui.segmented({
					value: diffSide,
					items: [
						{ id: "all", label: "All" },
						{ id: "staged", label: "Staged" },
						{ id: "worktree", label: "Worktree" },
					],
					onChange: view.Handler((ev) => {
						const next: GitDiffSide =
							ev.value === "staged" || ev.value === "worktree"
								? ev.value
								: "all";
						loadFileDiff(directory, selectedFilePath, next);
					}),
				}),
				ui.iconButton({
					icon: "close",
					label: "Close diff",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						selectedFilePath = "";
						fileDiff = null;
						fileDiffDoc = null;
						changed.Fire();
					}),
				}),
			]),
			fileDiffLoading
				? ui.row({ gap: 6, align: "center", py: 12 }, [
						ui.loader({ size: 12 }),
						ui.text("Loading diff…", { size: 12, color: "text-weak" }),
					])
				: fileDiffError
					? ui.text(fileDiffError, {
							size: 12,
							color: "status-danger",
							wrap: true,
						})
					: fileDiff?.binary
						? ui.text(fileDiff.note || "Binary file — diff not shown.", {
								size: 12,
								color: "text-weak",
							})
						: fileDiffDoc
							? ui.col({ w: "full", grow: 1, minH: 0, gap: 4 }, [
									fileDiff?.truncated
										? ui.text(
												fileDiff.note || "Diff truncated to bounded size.",
												{ size: 11, color: "status-warning" },
											)
										: null,
									ui.diffView({
										diff: fileDiffDoc,
										mode: "unified",
										w: "full",
										grow: 1,
										minH: 180,
									}),
								])
							: ui.text(
									fileDiff?.note || `No ${diffSide} diff for this file.`,
									{ size: 12, color: "text-weak" },
								),
		]);
	}

	function promptCommit(
		directory: string,
		stagedCount: number,
		totalCount: number,
	) {
		if (busy || totalCount === 0) return;
		const commitStaged = stagedCount > 0;
		task.spawn(async () => {
			const entered = await Dialog.PromptAsync({
				title: commitStaged ? "Commit staged changes" : "Commit all changes",
				body: commitStaged
					? `${stagedCount} staged file${stagedCount === 1 ? "" : "s"} (${totalCount} total).`
					: `No files are staged. Commit all ${totalCount} changed file${totalCount === 1 ? "" : "s"}?`,
				placeholder: "Commit message…",
				confirmLabel: commitStaged ? "Commit" : "Commit all",
			});
			const message = entered?.trim();
			if (!message || directory !== loadedDirectory) return;
			executeGitWrite(
				commitStaged ? "Commit staged" : "Commit all",
				directory,
				{ action: commitStaged ? "commit" : "commit-all", message },
			);
		});
	}

	function renderChangesSubTab(
		view: View,
		directory: string,
		width: number,
	): UiNode {
		const files = statusSummary?.files ?? [];
		const filtered = filterGitFiles(files, fileFilterEditor.Text());
		const stagedCount = files.filter((f) => f.staged).length;
		const unstagedCount = files.filter((f) => f.worktree || !f.staged).length;
		const markedFiles = files.filter((f) => markedChangePaths.has(f.path));
		const hasMarked = markedFiles.length > 0;
		const markedPaths = markedFiles.map((f) => f.path);
		const markedUnstagedPaths = markedFiles
			.filter((f) => f.worktree || !f.staged)
			.map((f) => f.path);
		const markedStagedPaths = markedFiles
			.filter((f) => f.staged)
			.map((f) => f.path);
		const markedOverLimit = markedPaths.length > 256;
		const clearMarked = (acted: readonly string[]) => {
			for (const p of acted) markedChangePaths.delete(p);
		};
		const split = width >= 720 && Boolean(selectedFilePath);

		if (selectedFilePath && !split) {
			return renderDiffPane(view, directory);
		}

		const treeEntries = buildPathTree(
			filtered,
			(file) => file.path,
			collapsedChangeDirs,
		);
		const activeKey = resolveActiveKey(
			treeEntries.map((e) =>
				e.kind === "folder" ? `folder:${e.id}` : `file:${e.item.path}`,
			),
			activeItemKeys.changes ?? "",
		);
		if (activeKey && !activeItemKeys.changes) {
			activeItemKeys.changes = activeKey;
		}
		if (filtered.length > 0) {
			activeListMounted = true;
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
						editor: fileFilterEditor,
						placeholder: "Filter files…",
						grow: 1,
						minW: 120,
						keys: ["Escape"],
						onSubmit: view.Handler(() => focusActiveList()),
					}),
					fileFilterEditor.Text().length > 0
						? ui.iconButton({
								icon: "close",
								label: "Clear filter",
								help: "Clear filter",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									fileFilterEditor.SetText("");
									changed.Fire();
									focusActiveList();
								}),
							})
						: null,
					(hasMarked ? markedUnstagedPaths.length > 0 : unstagedCount > 0)
						? ui.iconButton({
								icon: "plus",
								label: hasMarked ? "Stage marked" : "Stage all",
								help: hasMarked
									? `Stage ${markedUnstagedPaths.length} marked file${markedUnstagedPaths.length === 1 ? "" : "s"}`
									: "Stage all changes",
								size: "small",
								variant: "ghost",
								disabled: busy,
								onPress: view.Handler(() => {
									if (hasMarked) {
										runBatchGitStageAction(
											"stage",
											`Stage ${markedUnstagedPaths.length} marked file${markedUnstagedPaths.length === 1 ? "" : "s"}`,
											directory,
											markedUnstagedPaths,
											() => clearMarked(markedUnstagedPaths),
										);
									} else {
										runGitAction("Stage all", directory, {
											action: "stage-all",
										});
									}
								}),
							})
						: null,
					(hasMarked ? markedStagedPaths.length > 0 : stagedCount > 0)
						? ui.iconButton({
								icon: "minus",
								label: hasMarked ? "Unstage marked" : "Unstage all",
								help: hasMarked
									? `Unstage ${markedStagedPaths.length} marked file${markedStagedPaths.length === 1 ? "" : "s"}`
									: "Unstage all changes",
								size: "small",
								variant: "ghost",
								disabled: busy,
								onPress: view.Handler(() => {
									if (hasMarked) {
										runBatchGitStageAction(
											"unstage",
											`Unstage ${markedStagedPaths.length} marked file${markedStagedPaths.length === 1 ? "" : "s"}`,
											directory,
											markedStagedPaths,
											() => clearMarked(markedStagedPaths),
										);
									} else {
										runGitAction("Unstage all", directory, {
											action: "unstage-all",
										});
									}
								}),
							})
						: null,
					files.length > 0
						? ui.iconButton({
								icon: "git-commit",
								label: hasMarked ? "Commit marked" : "Commit",
								help: hasMarked
									? markedOverLimit
										? "Max 256 marked files"
										: `Commit ${markedPaths.length} marked file${markedPaths.length === 1 ? "" : "s"}`
									: stagedCount > 0
										? `Commit ${stagedCount} staged file${stagedCount === 1 ? "" : "s"}`
										: "Commit all changes",
								size: "small",
								variant: "ghost",
								disabled: busy || (hasMarked && markedOverLimit),
								onPress: view.Handler(() => {
									if (hasMarked) {
										promptCommitPaths(
											directory,
											`${markedPaths.length} marked file${markedPaths.length === 1 ? "" : "s"}`,
											markedPaths,
											() => clearMarked(markedPaths),
										);
									} else {
										promptCommit(directory, stagedCount, files.length);
									}
								}),
							})
						: null,
					files.length > 0
						? ui.iconButton({
								icon: "git-stash",
								label: hasMarked ? "Stash marked" : "Stash",
								help: hasMarked
									? markedOverLimit
										? "Max 256 marked files"
										: `Stash ${markedPaths.length} marked file${markedPaths.length === 1 ? "" : "s"}`
									: "Stash changes",
								size: "small",
								variant: "ghost",
								disabled: busy || (hasMarked && markedOverLimit),
								onPress: view.Handler(() => {
									if (hasMarked) {
										executeGitWrite(
											`Stash ${markedPaths.length} marked file${markedPaths.length === 1 ? "" : "s"}`,
											directory,
											{ action: "stash", paths: markedPaths },
											undefined,
											() => {
												clearMarked(markedPaths);
												if (
													selectedFilePath &&
													markedPaths.includes(selectedFilePath)
												) {
													selectedFilePath = "";
													fileDiff = null;
													fileDiffDoc = null;
												}
											},
										);
									} else {
										executeGitWrite("Stash changes", directory, {
											action: "stash",
										});
									}
								}),
							})
						: null,
				]),
				filtered.length === 0
					? ui.text(
							files.length === 0
								? "Working tree is clean."
								: "No changed files match the filter.",
							{ size: 12, color: "text-weak" },
						)
					: ui.frame(
							{
								key: GIT_LIST_KEY,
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
							treeEntries.map((entry) => {
								if (entry.kind === "folder") {
									const folderKey = `git-change-folder:${entry.id}`;
									const navKey = `folder:${entry.id}`;
									const folderFiles = filesInFolder(
										filtered,
										(file) => file.path,
										entry.id,
									);
									const markedInFolder = folderFiles.filter((f) =>
										markedChangePaths.has(f.path),
									).length;
									const allMarked =
										folderFiles.length > 0 &&
										markedInFolder === folderFiles.length;
									const someMarked =
										markedInFolder > 0 && markedInFolder < folderFiles.length;
									return renderTreeFolderRow(view, entry, collapsedChangeDirs, {
										key: folderKey,
										active: navKey === activeKey,
										onHover: handleRowHover(view, "changes", navKey),
										onPress: view.Handler(() => {
											handleRowClick("changes", navKey, activeKey, () => {
												if (collapsedChangeDirs.has(entry.id)) {
													collapsedChangeDirs.delete(entry.id);
												} else {
													collapsedChangeDirs.add(entry.id);
												}
												changed.Fire();
											});
										}),
										selection: {
											checked: allMarked,
											indeterminate: someMarked,
											onToggle: (checked) => {
												for (const f of folderFiles) {
													if (checked) markedChangePaths.add(f.path);
													else markedChangePaths.delete(f.path);
												}
												changed.Fire();
											},
										},
										onMenu: () => {
											activeItemKeys.changes = navKey;
											openChangesItemMenu(
												directory,
												entry.id,
												folderFiles,
												true,
												{ anchorKey: `${folderKey}:menu` },
											);
										},
										onContextMenu: view.Handler((ev) => {
											activeItemKeys.changes = navKey;
											openChangesItemMenu(
												directory,
												entry.id,
												folderFiles,
												true,
												{
													anchorKey: folderKey,
													x: ev.x,
													y: ev.y,
												},
											);
										}),
									});
								}
								return renderFileTreeLeaf(view, directory, entry, activeKey);
							}),
						),
			],
		);

		if (!selectedFilePath) {
			return listColumn;
		}
		return ui.row({ w: "full", grow: 1, minH: 0, gap: 10 }, [
			listColumn,
			renderDiffPane(view, directory),
		]);
	}

	function remoteForBranch(branch: GitBranchInfo): string {
		if (branch.upstream) {
			const idx = branch.upstream.indexOf("/");
			if (idx > 0) return branch.upstream.slice(0, idx);
		}
		return inferPushRemote();
	}

	function openCherryPick(directory: string, source: string) {
		if (busy) return;
		const attempt = ++cherryAttempt;
		cherryDirectory = directory;
		cherrySource = source;
		cherryPlan = null;
		cherryLoading = true;
		cherryError = "";
		cherryMarked.clear();
		changed.Fire();
		Dialog.Open("cherry-pick");
		task.spawn(async () => {
			const res = await invokeCapability(
				"env_git_cherry_plan",
				{ repository: directory, session: true, source },
				directory,
			);
			if (attempt !== cherryAttempt || directory !== loadedDirectory) return;
			cherryLoading = false;
			if (!res.ok) {
				cherryError = res.error;
			} else {
				const parsed = parseGitCherryPlan(res.result);
				if (!parsed || parsed.note === "unavailable") {
					cherryError = "Cherry-pick plan is unavailable for this branch.";
				} else {
					cherryPlan = parsed;
				}
			}
			changed.Fire();
		});
	}

	function applyCherryPick() {
		const plan = cherryPlan;
		const directory = cherryDirectory;
		if (busy || !plan || !directory || directory !== loadedDirectory) return;
		const commits = orderedCherryPickShas(plan, cherryMarked);
		if (commits.length === 0) return;
		Dialog.Close();
		runGitAction(
			`Cherry-pick ${commits.length} commit${commits.length === 1 ? "" : "s"} from ${plan.source}`,
			directory,
			{ action: "cherry-pick", branch: plan.source, commits },
		);
	}

	function renderCherryCommitRow(
		view: View,
		commit: GitCommitSummary,
		opts: {
			readonly isSource: boolean;
			readonly missing: ReadonlySet<string>;
			readonly merges: ReadonlySet<string>;
			readonly targetOnly: ReadonlySet<string>;
		},
	): UiNode {
		const isMerge = opts.isSource && opts.merges.has(commit.sha);
		const isMissing = opts.isSource && opts.missing.has(commit.sha);
		const canMark = isMissing && !isMerge;
		const isMarked = canMark && cherryMarked.has(commit.sha);
		const isTargetOnly = !opts.isSource && opts.targetOnly.has(commit.sha);
		const isPresent = opts.isSource && !isMissing && !isMerge;

		return ui.frame(
			{
				direction: "row",
				w: "full",
				px: 8,
				py: 5,
				gap: 6,
				align: "center",
				radius: 4,
				fill: isMarked ? "surface-selected" : undefined,
				hover: canMark ? "surface-hover" : undefined,
				help: `${commit.sha} — ${commit.subject}`,
				...(canMark
					? {
							onPress: view.Handler(() => {
								if (cherryMarked.has(commit.sha)) {
									cherryMarked.delete(commit.sha);
								} else {
									cherryMarked.add(commit.sha);
								}
								changed.Fire();
							}),
						}
					: {}),
			},
			[
				opts.isSource
					? ui.text(canMark ? (isMarked ? "☑" : "☐") : "·", {
							size: 12,
							mono: true,
							color: isMarked
								? "accent"
								: canMark
									? "text-weak"
									: "text-weaker",
						})
					: ui.text("◦", { size: 10, color: "text-weaker" }),
				ui.badge({ text: commit.shortSha, variant: "neutral" }),
				ui.text(commit.subject, {
					size: 12,
					weight: isMarked ? "semibold" : "regular",
					color: isMarked
						? "text-strong"
						: isPresent
							? "text-weak"
							: "text-base",
					truncate: true,
					grow: 1,
					minW: 0,
				}),
				commit.author
					? ui.text(commit.author, {
							size: 10,
							color: "text-weaker",
							truncate: true,
						})
					: null,
				isTargetOnly
					? ui.badge({ text: "only current", variant: "success" })
					: null,
				isMerge ? ui.badge({ text: "merge", variant: "warning" }) : null,
				canMark ? ui.badge({ text: "missing", variant: "warning" }) : null,
				isPresent ? ui.badge({ text: "present", variant: "neutral" }) : null,
			],
		);
	}

	function renderCherryPickDialog(view: View): UiNode {
		const plan = cherryPlan;
		const missingSet = new Set(plan?.missing ?? []);
		const mergesSet = new Set(plan?.merges ?? []);
		const targetOnlySet = new Set(plan?.targetOnly ?? []);
		const pickable = (plan?.sourceCommits ?? []).filter(
			(c) => missingSet.has(c.sha) && !mergesSet.has(c.sha),
		);
		const markedCount = plan
			? orderedCherryPickShas(plan, cherryMarked).length
			: 0;

		return ui.col({ w: "full", h: "full", minH: 0, gap: 10, px: 14, py: 14 }, [
			ui.row({ w: "full", gap: 8, align: "center" }, [
				ui.text(
					plan
						? `Cherry-pick from ${plan.source} → ${plan.target}`
						: `Cherry-pick from ${cherrySource}`,
					{
						size: 13,
						weight: "semibold",
						color: "text-strong",
						truncate: true,
						grow: 1,
						minW: 0,
					},
				),
				plan
					? ui.badge({
							text: `${pickable.length} missing · ${markedCount} marked`,
							variant: markedCount > 0 ? "accent" : "neutral",
						})
					: null,
			]),
			cherryLoading
				? ui.row({ gap: 8, align: "center", py: 16, grow: 1 }, [
						ui.loader({ size: 14 }),
						ui.text(`Loading cherry-pick plan for ${cherrySource}…`, {
							size: 12,
							color: "text-weak",
						}),
					])
				: cherryError || !plan
					? ui.col({ grow: 1, minH: 0, py: 12 }, [
							ui.text(cherryError || "Unable to load cherry-pick plan.", {
								size: 12,
								color: "status-danger",
								wrap: true,
							}),
						])
					: ui.col({ w: "full", grow: 1, minH: 0, gap: 10 }, [
							ui.col({ w: "full", grow: 1, minH: 0, gap: 4 }, [
								ui.row({ w: "full", gap: 6, align: "center" }, [
									ui.text(`Current · ${plan.target}`, {
										size: 12,
										weight: "semibold",
										color: "text-strong",
										truncate: true,
										grow: 1,
										minW: 0,
									}),
									ui.badge({
										text: String(plan.targetCommits.length),
										variant: "neutral",
									}),
								]),
								ui.frame(
									{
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
									plan.targetCommits.length === 0
										? [
												ui.text("No commits on current branch.", {
													size: 12,
													color: "text-weak",
												}),
											]
										: plan.targetCommits.map((commit) =>
												renderCherryCommitRow(view, commit, {
													isSource: false,
													missing: missingSet,
													merges: mergesSet,
													targetOnly: targetOnlySet,
												}),
											),
								),
							]),
							ui.col({ w: "full", grow: 1, minH: 0, gap: 4 }, [
								ui.row({ w: "full", gap: 6, align: "center" }, [
									ui.text(`Selected · ${plan.source}`, {
										size: 12,
										weight: "semibold",
										color: "text-strong",
										truncate: true,
										grow: 1,
										minW: 0,
									}),
									ui.text("Click missing commits to mark", {
										size: 11,
										color: "text-weaker",
									}),
									ui.badge({
										text: String(plan.sourceCommits.length),
										variant: "neutral",
									}),
								]),
								ui.frame(
									{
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
									plan.sourceCommits.length === 0
										? [
												ui.text("No commits on source branch.", {
													size: 12,
													color: "text-weak",
												}),
											]
										: plan.sourceCommits.map((commit) =>
												renderCherryCommitRow(view, commit, {
													isSource: true,
													missing: missingSet,
													merges: mergesSet,
													targetOnly: targetOnlySet,
												}),
											),
								),
							]),
						]),
			ui.row({ w: "full", gap: 6, align: "center" }, [
				pickable.length > 0
					? ui.button({
							text: "Mark all missing",
							size: "small",
							variant: "ghost",
							disabled: busy,
							onPress: view.Handler(() => {
								for (const c of pickable) cherryMarked.add(c.sha);
								changed.Fire();
							}),
						})
					: null,
				markedCount > 0
					? ui.button({
							text: "Clear",
							size: "small",
							variant: "ghost",
							disabled: busy,
							onPress: view.Handler(() => {
								cherryMarked.clear();
								changed.Fire();
							}),
						})
					: null,
				ui.spacer(),
				ui.button({
					text: "Cancel",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						Dialog.Close();
						resetCherryPick();
					}),
				}),
				ui.button({
					text:
						markedCount > 0
							? `Apply cherry-pick (${markedCount})`
							: "Apply cherry-pick",
					size: "small",
					variant: "primary",
					disabled: busy || markedCount === 0,
					onPress: view.Handler(() => applyCherryPick()),
				}),
			]),
		]);
	}

	ctx.AddDialog({
		id: "cherry-pick",
		title: "Cherry-pick commits",
		size: "large",
		render: (view) =>
			view.Memo(
				"env-git-cherry-pick-dialog",
				`${cherryDirectory}:${cherrySource}:${cherryLoading}:${cherryError}:${cherryMarked.size}:${busy}:${changed.Version()}`,
				() => renderCherryPickDialog(view),
			),
		onDismiss: () => {
			resetCherryPick();
		},
	});

	function resetInteractiveRebase() {
		rebaseDirectory = "";
		rebaseOnto = "";
		rebaseItems = [];
		rebaseEditingSha = "";
		rebaseMsgEditor.SetText("");
	}

	function flushRebaseMessageEdit() {
		if (!rebaseEditingSha) return;
		const text = rebaseMsgEditor.Text().trim();
		rebaseItems = rebaseItems.map((item) => {
			if (item.sha !== rebaseEditingSha) return item;
			const { message: _old, ...rest } = item;
			return text ? { ...rest, message: text } : rest;
		});
		rebaseEditingSha = "";
	}

	function openInteractiveRebaseDialog(
		directory: string,
		onto: string,
		rangeCommits: readonly GitCommitSummary[],
	) {
		rebaseDirectory = directory;
		rebaseOnto = onto;
		rebaseItems = rangeCommits.map((c) => ({
			sha: c.sha,
			shortSha: c.shortSha,
			subject: c.subject,
			author: c.author,
			action: "pick",
		}));
		rebaseEditingSha = "";
		rebaseMsgEditor.SetText("");
		changed.Fire();
		Dialog.Open("interactive-rebase");
	}

	function applyInteractiveRebase() {
		flushRebaseMessageEdit();
		const error = validateRebasePlan(rebaseOnto, rebaseItems);
		if (error || !rebaseDirectory || busy) return;
		const dir = rebaseDirectory;
		const onto = rebaseOnto;
		const entries = rebaseItems.map((item) => ({
			action: item.action,
			sha: item.sha,
			...(item.message?.trim() ? { message: item.message.trim() } : {}),
		}));
		Dialog.Close();
		resetInteractiveRebase();
		executeGitWrite(
			`Interactive rebase (${entries.length} ${entries.length === 1 ? "commit" : "commits"})`,
			dir,
			{
				action: "rebase-interactive",
				onto,
				entries,
			},
		);
	}

	function renderInteractiveRebaseDialog(view: View): UiNode {
		const editingItem = rebaseEditingSha
			? rebaseItems.find((i) => i.sha === rebaseEditingSha)
			: undefined;
		const editorText = editingItem ? rebaseMsgEditor.Text().trim() : "";
		const effectiveItems = editingItem
			? rebaseItems.map((i) => {
					if (i.sha !== editingItem.sha) return i;
					const { message: _old, ...rest } = i;
					return editorText ? { ...rest, message: editorText } : rest;
				})
			: rebaseItems;
		const validationError = validateRebasePlan(rebaseOnto, effectiveItems);
		const actionOptions: UiSelectOption[] = [
			{ value: "pick", label: "pick" },
			{ value: "reword", label: "reword" },
			{ value: "squash", label: "squash" },
			{ value: "fixup", label: "fixup" },
			{ value: "drop", label: "drop" },
		];
		const ontoLabel = rebaseOnto === "--root" ? "root" : rebaseOnto.slice(0, 7);
		const keptCount = rebaseItems.filter((i) => i.action !== "drop").length;
		const droppedCount = rebaseItems.length - keptCount;
		return ui.col({ w: "full", h: 520, minH: 0, gap: 10 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.text(`Interactive rebase onto ${ontoLabel}`, {
					size: 13,
					weight: "semibold",
					color: "text-strong",
					truncate: true,
					grow: 1,
					minW: 0,
				}),
				ui.badge({
					text:
						droppedCount > 0
							? `${keptCount} kept · ${droppedCount} dropped`
							: `${rebaseItems.length} ${rebaseItems.length === 1 ? "commit" : "commits"}`,
					variant: droppedCount > 0 ? "warning" : "accent",
				}),
			]),
			ui.text(
				"Oldest (top) → Newest (bottom). Choose an action or reorder commits before rebasing.",
				{ size: 11, color: "text-weaker" },
			),
			ui.frame(
				{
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
				rebaseItems.map((item, idx) => {
					const isDrop = item.action === "drop";
					const isReword = item.action === "reword";
					const isSquash = item.action === "squash";
					const isEditing = item.sha === rebaseEditingSha;
					const displaySubject =
						(isReword || isSquash) && item.message?.trim()
							? item.message.trim().split("\n")[0] || item.subject
							: item.subject;
					return ui.frame(
						{
							direction: "row",
							w: "full",
							px: 6,
							py: 4,
							gap: 6,
							align: "center",
							radius: 4,
							fill: isEditing ? "surface-selected" : undefined,
							hover: isEditing ? undefined : "surface-hover",
						},
						[
							ui.select({
								value: item.action,
								options: actionOptions,
								w: 96,
								disabled: busy,
								onChange: view.Handler((ev) => {
									const next = ev.value as GitRebaseAction;
									if (
										next !== "pick" &&
										next !== "reword" &&
										next !== "squash" &&
										next !== "fixup" &&
										next !== "drop"
									) {
										return;
									}
									flushRebaseMessageEdit();
									rebaseItems = rebaseItems.map((entry, i) =>
										i === idx
											? {
													...entry,
													action: next,
													...(next === "reword" && !entry.message
														? { message: entry.subject }
														: {}),
												}
											: entry,
									);
									if (next === "reword") {
										rebaseEditingSha = item.sha;
										rebaseMsgEditor.SetText(item.message ?? item.subject);
									}
									changed.Fire();
								}),
							}),
							ui.text(item.shortSha, {
								size: 11,
								mono: true,
								color: isDrop ? "text-weaker" : "text-weak",
							}),
							ui.text(displaySubject, {
								size: 12,
								weight: isReword ? "semibold" : "regular",
								color: isDrop
									? "text-weaker"
									: isReword
										? "accent"
										: "text-base",
								truncate: true,
								grow: 1,
								minW: 0,
							}),
							isReword || isSquash
								? ui.iconButton({
										icon: "pencil-line",
										label: "Edit commit message",
										size: "small",
										variant: isEditing ? "primary" : "ghost",
										disabled: busy,
										onPress: view.Handler(() => {
											if (isEditing) {
												flushRebaseMessageEdit();
											} else {
												flushRebaseMessageEdit();
												rebaseEditingSha = item.sha;
												rebaseMsgEditor.SetText(item.message ?? item.subject);
											}
											changed.Fire();
										}),
									})
								: null,
							ui.iconButton({
								icon: "arrow-up",
								label: "Move commit up",
								size: "small",
								variant: "ghost",
								disabled: busy || idx === 0,
								onPress: view.Handler(() => {
									if (idx <= 0) return;
									const copy = [...rebaseItems];
									const prev = copy[idx - 1];
									const curr = copy[idx];
									if (!prev || !curr) return;
									copy[idx - 1] = curr;
									copy[idx] = prev;
									rebaseItems = copy;
									changed.Fire();
								}),
							}),
							ui.iconButton({
								icon: "arrow-down",
								label: "Move commit down",
								size: "small",
								variant: "ghost",
								disabled: busy || idx >= rebaseItems.length - 1,
								onPress: view.Handler(() => {
									if (idx >= rebaseItems.length - 1) return;
									const copy = [...rebaseItems];
									const curr = copy[idx];
									const next = copy[idx + 1];
									if (!curr || !next) return;
									copy[idx] = next;
									copy[idx + 1] = curr;
									rebaseItems = copy;
									changed.Fire();
								}),
							}),
						],
					);
				}),
			),
			editingItem
				? ui.frame(
						{
							direction: "col",
							w: "full",
							px: 8,
							py: 6,
							gap: 6,
							fill: "surface-1",
							border: "border-weak",
							borderWidth: 1,
							radius: 6,
						},
						[
							ui.row({ w: "full", gap: 6, align: "center" }, [
								ui.text(`Message for ${editingItem.shortSha}`, {
									size: 11,
									weight: "semibold",
									color: "text-strong",
									grow: 1,
								}),
								ui.button({
									text: "Save message",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => {
										flushRebaseMessageEdit();
										changed.Fire();
									}),
								}),
							]),
							ui.field({
								editor: rebaseMsgEditor,
								placeholder: "Commit message",
								w: "full",
								multiline: true,
							}),
						],
					)
				: null,
			ui.row({ w: "full", gap: 8, align: "center" }, [
				validationError
					? ui.text(validationError, {
							size: 11,
							color: "status-danger",
							truncate: true,
							grow: 1,
							minW: 0,
						})
					: ui.spacer(),
				ui.button({
					text: "Cancel",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						Dialog.Close();
						resetInteractiveRebase();
					}),
				}),
				ui.button({
					text: "Start rebase",
					size: "small",
					variant: "primary",
					disabled: busy || Boolean(validationError),
					onPress: view.Handler(() => applyInteractiveRebase()),
				}),
			]),
		]);
	}

	ctx.AddDialog({
		id: "interactive-rebase",
		title: "Interactive rebase",
		size: "large",
		render: (view) =>
			view.Memo(
				"env-git-interactive-rebase-dialog",
				`${rebaseDirectory}:${rebaseOnto}:${rebaseItems.length}:${rebaseEditingSha}:${rebaseMsgEditor.Version()}:${busy}:${changed.Version()}`,
				() => renderInteractiveRebaseDialog(view),
			),
		onDismiss: () => {
			resetInteractiveRebase();
		},
	});

	ctx.AddDialog({
		id: "worktree-selector",
		title: "Select Git worktree",
		size: "x-large",
		render: (view) =>
			view.Memo(
				"env-git-worktree-selector-dialog",
				`${worktreeSearchEditor.Version()}:${worktreeSelector?.active ?? ""}:${worktreeSelector?.options.length ?? 0}:${worktreeSelected ?? ""}:${worktreeSessionID}:${changed.Version()}`,
				() => renderWorktreeSelectorDialog(view),
			),
		onDismiss: () => {
			dismissWorktreeSelector();
		},
	});

	function openLocalBranchMenu(
		directory: string,
		branch: GitBranchInfo,
		pos: MenuPosition | "keyboard",
	) {
		if (busy) return;
		const currentBranch = statusSummary?.branch ?? "current";
		const remoteName = remoteForBranch(branch);
		const items: MenuEntry[] = [];
		if (!branch.current) {
			items.push({ id: "checkout", title: "Checkout", icon: "branch" });
		}
		items.push(
			{
				id: "pull",
				title: "Pull",
				icon: "git-pull",
				enabled: branch.current,
				detail: branch.current
					? branch.upstream || remoteName
					: "Checkout first",
			},
			{
				id: "push",
				title: "Push",
				icon: "git-push",
				detail: branch.upstream || remoteName,
			},
		);
		if (!branch.current) {
			items.push(
				{
					id: "cherry-pick",
					title: "Cherry-pick…",
					icon: "git-cherry-pick",
					detail: `into ${currentBranch}`,
				},
				{ kind: "separator" },
				{
					id: "merge",
					title: `Merge into ${currentBranch}`,
					icon: "git-merge",
				},
				{
					id: "rebase",
					title: `Rebase ${currentBranch} onto ${branch.name}`,
					icon: "git-rebase",
				},
				{ kind: "separator" },
				{
					id: "delete",
					title: "Delete branch",
					icon: "trash",
					danger: true,
				},
			);
		}
		openMenuWithMode(pos, branch.name, items, (picked) => {
			if (directory !== loadedDirectory) return;
			switch (picked) {
				case "checkout":
					runGitAction(`Checkout ${branch.name}`, directory, {
						action: "checkout",
						branch: branch.name,
					});
					break;
				case "pull":
					runGitAction("Pull", directory, { action: "pull" });
					break;
				case "push":
					executeGitWrite(`Push ${branch.name}`, directory, {
						action: "push",
						branch: branch.name,
						remote: remoteName,
						setUpstream: !branch.upstream,
					});
					break;
				case "cherry-pick":
					openCherryPick(directory, branch.name);
					break;
				case "merge":
					executeGitWrite(`Merge ${branch.name}`, directory, {
						action: "merge",
						branch: branch.name,
					});
					break;
				case "rebase":
					executeGitWrite(`Rebase onto ${branch.name}`, directory, {
						action: "rebase",
						branch: branch.name,
					});
					break;
				case "delete":
					runGitAction(`Delete branch ${branch.name}`, directory, {
						action: "branch-delete",
						branch: branch.name,
					});
					break;
			}
		});
	}

	function openRemoteBranchMenu(
		directory: string,
		branchName: string,
		pos: MenuPosition | "keyboard",
	) {
		if (busy) return;
		openMenuWithMode(
			pos,
			branchName,
			[{ id: "checkout-remote", title: "Checkout", icon: "branch" }],
			(picked) => {
				if (directory !== loadedDirectory) return;
				if (picked === "checkout-remote") {
					runGitAction(`Checkout ${branchName}`, directory, {
						action: "checkout-remote",
						branch: branchName,
					});
				}
			},
		);
	}

	function promptCreateBranch(directory: string) {
		if (busy) return;
		task.spawn(async () => {
			const entered = await Dialog.PromptAsync({
				title: "Create branch",
				body: `Create a new branch from ${statusSummary?.branch ?? "HEAD"}.`,
				placeholder: "feat/branch-name",
				confirmLabel: "Create",
			});
			const name = entered?.trim();
			if (!name || directory !== loadedDirectory) return;
			executeGitWrite(`Create branch ${name}`, directory, {
				action: "branch-create",
				name,
			});
		});
	}

	function renderBranchesSubTab(view: View, directory: string): UiNode {
		const query = branchFilterEditor.Text();
		const local = filterGitBranches(statusSummary?.localBranches ?? [], query);
		const remote = filterGitBranches(
			statusSummary?.remoteBranches ?? [],
			query,
		);
		const filteredTags = filterGitBranches(tags, query);

		return ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.segmented({
					value: branchSubTab,
					items: [
						{
							id: "local",
							label: `Local (${statusSummary?.localBranches.length ?? 0})`,
						},
						{
							id: "remote",
							label: `Remote (${statusSummary?.remoteBranches.length ?? 0})`,
						},
						{ id: "tags", label: "Tags" },
					],
					onChange: view.Handler((ev) => {
						const next: GitBranchSubTab =
							ev.value === "remote" || ev.value === "tags" ? ev.value : "local";
						branchSubTab = next;
						if (next === "tags" && !tagsLoaded && !tagsLoading) {
							loadTags(directory);
						}
						changed.Fire();
					}),
				}),
			]),
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.field({
					editor: branchFilterEditor,
					placeholder:
						branchSubTab === "tags" ? "Search tags…" : "Search branches…",
					grow: 1,
					minW: 120,
					keys: ["Escape"],
					onSubmit: view.Handler(() => focusActiveList()),
				}),
				branchFilterEditor.Text().length > 0
					? ui.iconButton({
							icon: "close",
							label: "Clear filter",
							help: "Clear filter",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => {
								branchFilterEditor.SetText("");
								changed.Fire();
								focusActiveList();
							}),
						})
					: null,
				ui.iconButton({
					icon: "git-branch-new",
					label: "Create branch",
					help: "Create new branch",
					size: "small",
					variant: "ghost",
					disabled: busy,
					onPress: view.Handler(() => promptCreateBranch(directory)),
				}),
			]),
			branchSubTab === "local"
				? local.length === 0
					? ui.text("No matching local branches.", {
							size: 12,
							color: "text-weak",
						})
					: (() => {
							activeListMounted = true;
							const localTree = buildPathTree(
								local,
								(b) => b.name,
								collapsedLocalBranchDirs,
							);
							const activeKey = resolveActiveKey(
								localTree.map((e) =>
									e.kind === "folder"
										? `folder:${e.id}`
										: `branch:${e.item.name}`,
								),
								activeItemKeys["branches-local"] ?? "",
							);
							return ui.frame(
								{
									key: GIT_LIST_KEY,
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
								localTree.map((entry) => {
									if (entry.kind === "folder") {
										const navKey = `folder:${entry.id}`;
										return renderTreeFolderRow(
											view,
											entry,
											collapsedLocalBranchDirs,
											{
												active: navKey === activeKey,
												onHover: handleRowHover(view, "branches-local", navKey),
												onPress: view.Handler(() => {
													handleRowClick(
														"branches-local",
														navKey,
														activeKey,
														() => {
															if (collapsedLocalBranchDirs.has(entry.id)) {
																collapsedLocalBranchDirs.delete(entry.id);
															} else {
																collapsedLocalBranchDirs.add(entry.id);
															}
															changed.Fire();
														},
													);
												}),
											},
										);
									}
									const b = entry.item;
									const navKey = `branch:${b.name}`;
									const isActive = navKey === activeKey;
									const rowKey = `git-local-branch:${b.name}`;
									const menuAnchorKey = `${rowKey}:menu`;
									const openMenu = view.Handler((ev) => {
										activeItemKeys["branches-local"] = navKey;
										openLocalBranchMenu(directory, b, {
											anchorKey: rowKey,
											x: ev.x,
											y: ev.y,
										});
									});
									return ui.frame(
										{
											key: rowKey,
											direction: "row",
											w: "full",
											pl: 8 + entry.depth * 14,
											pr: 6,
											py: 5,
											gap: 6,
											align: "center",
											radius: 4,
											hoverGroup: true,
											fill: isActive ? "surface-selected" : undefined,
											hover: isActive ? undefined : "surface-hover",
											help: b.upstream ? `${b.name} → ${b.upstream}` : b.name,
											onHover: handleRowHover(view, "branches-local", navKey),
											onPress: view.Handler(() => {
												handleRowClick(
													"branches-local",
													navKey,
													activeKey,
													() =>
														openLocalBranchMenu(directory, b, {
															anchorKey: rowKey,
														}),
												);
											}),
											onContextMenu: openMenu,
										},
										[
											ui.text(b.current ? "●" : "◦", {
												size: 10,
												color: b.current ? "accent" : "text-weaker",
											}),
											ui.text(entry.name, {
												size: 12,
												mono: true,
												weight: isActive || b.current ? "semibold" : "regular",
												color:
													isActive || b.current ? "text-strong" : "text-base",
												truncate: true,
												grow: 1,
												minW: 0,
											}),
											b.current
												? ui.badge({ text: "current", variant: "accent" })
												: null,
											b.ahead > 0
												? ui.badge({
														text: `↑${b.ahead}`,
														variant: "success",
													})
												: null,
											b.behind > 0
												? ui.badge({
														text: `↓${b.behind}`,
														variant: "warning",
													})
												: null,
											b.gone
												? ui.badge({ text: "gone", variant: "danger" })
												: null,
											b.upstream && b.ahead === 0 && b.behind === 0 && !b.gone
												? ui.badge({ text: "synced", variant: "neutral" })
												: null,
											!b.upstream && !b.gone
												? ui.badge({ text: "local", variant: "neutral" })
												: null,
											renderRowMenuButton(view, menuAnchorKey, isActive, () => {
												activeItemKeys["branches-local"] = navKey;
												openLocalBranchMenu(directory, b, {
													anchorKey: menuAnchorKey,
												});
											}),
										],
									);
								}),
							);
						})()
				: branchSubTab === "remote"
					? remote.length === 0
						? ui.text("No matching remote branches.", {
								size: 12,
								color: "text-weak",
							})
						: (() => {
								activeListMounted = true;
								const remoteTree = buildPathTree(
									remote,
									(rb) => rb.name,
									collapsedRemoteBranchDirs,
								);
								const activeKey = resolveActiveKey(
									remoteTree.map((e) =>
										e.kind === "folder"
											? `folder:${e.id}`
											: `remote-branch:${e.item.name}`,
									),
									activeItemKeys["branches-remote"] ?? "",
								);
								return ui.frame(
									{
										key: GIT_LIST_KEY,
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
									remoteTree.map((entry) => {
										if (entry.kind === "folder") {
											const navKey = `folder:${entry.id}`;
											return renderTreeFolderRow(
												view,
												entry,
												collapsedRemoteBranchDirs,
												{
													active: navKey === activeKey,
													onHover: handleRowHover(
														view,
														"branches-remote",
														navKey,
													),
													onPress: view.Handler(() => {
														handleRowClick(
															"branches-remote",
															navKey,
															activeKey,
															() => {
																if (collapsedRemoteBranchDirs.has(entry.id)) {
																	collapsedRemoteBranchDirs.delete(entry.id);
																} else {
																	collapsedRemoteBranchDirs.add(entry.id);
																}
																changed.Fire();
															},
														);
													}),
												},
											);
										}
										const rb = entry.item;
										const navKey = `remote-branch:${rb.name}`;
										const isActive = navKey === activeKey;
										const rowKey = `git-remote-branch:${rb.name}`;
										const menuAnchorKey = `${rowKey}:menu`;
										const openMenu = view.Handler((ev) => {
											activeItemKeys["branches-remote"] = navKey;
											openRemoteBranchMenu(directory, rb.name, {
												anchorKey: rowKey,
												x: ev.x,
												y: ev.y,
											});
										});
										return ui.frame(
											{
												key: rowKey,
												direction: "row",
												w: "full",
												pl: 8 + entry.depth * 14,
												pr: 6,
												py: 5,
												gap: 6,
												align: "center",
												radius: 4,
												hoverGroup: true,
												fill: isActive ? "surface-selected" : undefined,
												hover: isActive ? undefined : "surface-hover",
												help: rb.name,
												onHover: handleRowHover(
													view,
													"branches-remote",
													navKey,
												),
												onPress: view.Handler(() => {
													handleRowClick(
														"branches-remote",
														navKey,
														activeKey,
														() =>
															openRemoteBranchMenu(directory, rb.name, {
																anchorKey: rowKey,
															}),
													);
												}),
												onContextMenu: openMenu,
											},
											[
												ui.text("◦", { size: 10, color: "text-weaker" }),
												ui.text(entry.name, {
													size: 12,
													mono: true,
													weight: isActive ? "semibold" : "regular",
													color: isActive ? "text-strong" : "text-base",
													truncate: true,
													grow: 1,
													minW: 0,
												}),
												ui.badge({ text: "remote", variant: "neutral" }),
												renderRowMenuButton(
													view,
													menuAnchorKey,
													isActive,
													() => {
														activeItemKeys["branches-remote"] = navKey;
														openRemoteBranchMenu(directory, rb.name, {
															anchorKey: menuAnchorKey,
														});
													},
												),
											],
										);
									}),
								);
							})()
					: tagsLoading
						? ui.row({ gap: 6, align: "center", py: 8 }, [
								ui.loader({ size: 12 }),
								ui.text("Loading tags…", { size: 12, color: "text-weak" }),
							])
						: tagsError
							? ui.text(tagsError, { size: 12, color: "status-danger" })
							: (() => {
									if (filteredTags.length > 0) activeListMounted = true;
									const activeKey = resolveActiveKey(
										filteredTags.map((t) => `tag:${t.name}`),
										activeItemKeys["branches-tags"] ?? "",
									);
									return ui.frame(
										{
											key: GIT_LIST_KEY,
											focusable: true,
											direction: "col",
											w: "full",
											grow: 1,
											minH: 0,
											gap: 4,
											scrollY: true,
										},
										filteredTags.length === 0
											? [
													ui.text("No tags found.", {
														size: 12,
														color: "text-weak",
													}),
												]
											: filteredTags.map((tag) => {
													const navKey = `tag:${tag.name}`;
													const isActive = navKey === activeKey;
													return ui.frame(
														{
															key: `git-tag:${tag.name}`,
															direction: "row",
															w: "full",
															px: 8,
															py: 6,
															gap: 6,
															align: "center",
															fill: isActive ? "surface-selected" : "surface-1",
															border: "border-weak",
															borderWidth: 1,
															radius: 6,
															onHover: handleRowHover(
																view,
																"branches-tags",
																navKey,
															),
															onPress: view.Handler(() => {
																handleRowClick(
																	"branches-tags",
																	navKey,
																	activeKey,
																);
															}),
														},
														[
															ui.col({ grow: 1, minW: 0, gap: 2 }, [
																ui.row({ gap: 6, align: "center" }, [
																	ui.icon("git-tag", {
																		size: 13,
																		color: "icon-weak",
																	}),
																	ui.text(tag.name, {
																		size: 12,
																		mono: true,
																		weight: "medium",
																		color: "text-strong",
																	}),
																	tag.sha
																		? ui.text(tag.sha.slice(0, 7), {
																				size: 11,
																				mono: true,
																				color: "text-weaker",
																			})
																		: null,
																]),
																tag.subject
																	? ui.text(tag.subject, {
																			size: 11,
																			color: "text-weak",
																			truncate: true,
																		})
																	: null,
															]),
															ui.iconButton({
																icon: "trash",
																label: `Delete tag ${tag.name}`,
																help: `Delete tag ${tag.name}`,
																size: "small",
																variant: "ghost",
																disabled: busy,
																onPress: view.Handler(() =>
																	executeGitWrite(
																		`Delete tag ${tag.name}`,
																		directory,
																		{ action: "tag-delete", name: tag.name },
																	),
																),
															}),
														],
													);
												}),
									);
								})(),
		]);
	}

	function graphLaneColor(colorIdx: number): Color {
		const palette: readonly Color[] = [
			"status-success",
			"accent",
			"status-warning",
			"status-danger",
			"text-weak",
		];
		return (
			palette[
				((colorIdx % palette.length) + palette.length) % palette.length
			] ?? "status-success"
		);
	}

	function renderCommitGraph(row: GitGraphRow, isSel: boolean): UiNode {
		const ROW_H = 26;
		const LANE_W = 14;
		const MID_Y = ROW_H / 2;
		const STROKE = 1.5;
		const width = Math.max(1, row.laneCount) * LANE_W;
		const laneX = (col: number) => col * LANE_W + LANE_W / 2;
		const shapes: CanvasOp[] = [];

		for (const line of row.passThrough) {
			const x = laneX(line.col);
			shapes.push({
				kind: "line",
				from: [x, 0],
				to: [x, ROW_H],
				color: graphLaneColor(line.colorIdx),
				width: STROKE,
			});
		}

		const nodeColor = graphLaneColor(row.colorIdx);
		const nx = laneX(row.lane);
		if (row.hasTop && row.hasBottom) {
			shapes.push({
				kind: "line",
				from: [nx, 0],
				to: [nx, ROW_H],
				color: nodeColor,
				width: STROKE,
			});
		} else if (row.hasTop) {
			shapes.push({
				kind: "line",
				from: [nx, 0],
				to: [nx, MID_Y],
				color: nodeColor,
				width: STROKE,
			});
		} else if (row.hasBottom) {
			shapes.push({
				kind: "line",
				from: [nx, MID_Y],
				to: [nx, ROW_H],
				color: nodeColor,
				width: STROKE,
			});
		}

		for (const edge of row.incoming) {
			const color = graphLaneColor(edge.colorIdx);
			const fromX = laneX(edge.fromCol);
			const toX = laneX(edge.toCol);
			if (fromX === toX) continue;
			const dir = toX > fromX ? 1 : -1;
			const r = Math.min(6, Math.abs(toX - fromX) / 2);
			shapes.push({
				kind: "path",
				d: `M ${fromX} 0 L ${fromX} ${MID_Y - r} Q ${fromX} ${MID_Y} ${fromX + dir * r} ${MID_Y} L ${toX} ${MID_Y}`,
				stroke: color,
				strokeWidth: STROKE,
			});
		}

		for (const edge of row.outgoing) {
			const color = graphLaneColor(edge.colorIdx);
			const fromX = laneX(edge.fromCol);
			const toX = laneX(edge.toCol);
			if (fromX === toX) continue;
			const dir = toX > fromX ? 1 : -1;
			const r = Math.min(6, Math.abs(toX - fromX) / 2);
			shapes.push({
				kind: "path",
				d: `M ${fromX} ${MID_Y} L ${toX - dir * r} ${MID_Y} Q ${toX} ${MID_Y} ${toX} ${MID_Y + r} L ${toX} ${ROW_H}`,
				stroke: color,
				strokeWidth: STROKE,
				...(edge.dashed ? { dash: [3, 2] } : {}),
			});
		}

		shapes.push(
			row.isMerge || row.isSquashMerge
				? {
						kind: "circle",
						center: [nx, MID_Y],
						radius: 4,
						fill: nodeColor,
					}
				: {
						kind: "circle",
						center: [nx, MID_Y],
						radius: 3.75,
						fill: isSel ? "surface-selected" : "bg-weak",
						stroke: nodeColor,
						strokeWidth: STROKE,
					},
		);

		return ui.canvas({
			w: width,
			h: ROW_H,
			shrink: false,
			viewBox: [width, ROW_H],
			shapes,
		});
	}

	function selectCommitFile(filePath: string) {
		selectedCommitFilePath = filePath;
		const patch = commitDetail
			? extractFileDiffFromPatch(commitDetail.diff, filePath)
			: "";
		commitFileDiffDoc = patch.trim().length > 0 ? Diff.FromPatch(patch) : null;
		changed.Fire();
	}

	function openCommitContextMenu(
		directory: string,
		row: GitGraphRow,
		pos: MenuPosition | "keyboard",
	) {
		const c = row.commit;
		const localBranch = row.branch
			? statusSummary?.localBranches.find(
					(b) => b.name === row.branch && !b.current,
				)
			: undefined;
		const rebaseRange = collectLinearRebaseRange(commits, c.sha);
		const items: MenuEntry[] = [
			{ id: "view", title: "View files & diff", icon: "file" },
			{ id: "copy-sha", title: `Copy SHA (${c.shortSha})`, icon: "copy" },
			{ id: "copy-msg", title: "Copy commit message", icon: "copy" },
			{ kind: "separator" },
			{
				id: "branch-create",
				title: "Create branch here…",
				icon: "git-branch-new",
				enabled: !busy,
			},
			{
				id: "tag-create",
				title: "Create tag here…",
				icon: "git-tag",
				enabled: !busy,
			},
		];
		if (rebaseRange) {
			items.push({ kind: "separator" });
			items.push({
				id: "edit-message",
				title: "Edit commit message…",
				icon: "pencil-line",
				enabled: !busy,
			});
			items.push({
				id: "interactive-rebase",
				title: "Interactive rebase from here…",
				icon: "git-rebase",
				enabled: !busy,
			});
		}
		if (localBranch && !row.isMerge) {
			items.push({
				id: "cherry-pick",
				title: "Cherry-pick commit",
				icon: "git-cherry-pick",
				enabled: !busy,
			});
		}
		if (!row.isMerge) {
			items.push({ kind: "separator" });
			items.push({
				id: "revert",
				title: "Revert commit",
				icon: "git-revert",
				danger: true,
				enabled: !busy,
			});
		}
		openMenuWithMode(
			pos,
			`${c.shortSha} · ${c.subject}`,
			items,
			async (picked) => {
				if (directory !== loadedDirectory) return;
				if (picked === "view") {
					loadCommitDetail(directory, c.sha);
				} else if (picked === "copy-sha") {
					System.CopyText(c.sha);
					Toast.Success("Git", `Copied ${c.shortSha}`);
				} else if (picked === "copy-msg") {
					System.CopyText(c.subject);
					Toast.Success("Git", "Copied commit message");
				} else if (picked === "branch-create") {
					const entered = await Dialog.PromptAsync({
						title: "Create branch",
						body: `Create a new branch at commit ${c.shortSha} (${c.subject}).`,
						placeholder: "feature/my-branch",
						confirmLabel: "Create",
					});
					const name = entered?.trim() ?? "";
					if (!name || directory !== loadedDirectory) return;
					executeGitWrite(`Create branch ${name}`, directory, {
						action: "branch-create",
						name,
						from: c.sha,
					});
				} else if (picked === "tag-create") {
					const entered = await Dialog.PromptAsync({
						title: "Create tag",
						body: `Create a tag at commit ${c.shortSha} (${c.subject}).`,
						placeholder: "v1.0.0",
						confirmLabel: "Create",
					});
					const name = entered?.trim() ?? "";
					if (!name || directory !== loadedDirectory) return;
					executeGitWrite(`Create tag ${name}`, directory, {
						action: "tag",
						name,
						from: c.sha,
					});
				} else if (picked === "edit-message" && rebaseRange) {
					const entered = await Dialog.PromptAsync({
						title: "Edit commit message",
						body: `Update commit message for ${c.shortSha}.`,
						initial: c.subject,
						placeholder: "Commit message",
						confirmLabel: "Save",
					});
					const message = entered?.trim() ?? "";
					if (!message || directory !== loadedDirectory) return;
					if (c.sha === rebaseRange.headSha) {
						executeGitWrite("Edit commit message", directory, {
							action: "reword",
							message,
						});
					} else {
						executeGitWrite(`Reword ${c.shortSha}`, directory, {
							action: "rebase-interactive",
							onto: rebaseRange.onto,
							entries: rebaseRange.commits.map((cm) =>
								cm.sha === c.sha
									? { action: "reword", sha: cm.sha, message }
									: { action: "pick", sha: cm.sha },
							),
						});
					}
				} else if (picked === "interactive-rebase" && rebaseRange) {
					openInteractiveRebaseDialog(
						directory,
						rebaseRange.onto,
						rebaseRange.commits,
					);
				} else if (picked === "cherry-pick" && localBranch) {
					runGitAction(`Cherry-pick ${c.shortSha}`, directory, {
						action: "cherry-pick",
						branch: localBranch.name,
						commits: [c.sha],
					});
				} else if (picked === "revert") {
					executeGitWrite(`Revert ${c.shortSha}`, directory, {
						action: "revert",
						sha: c.sha,
					});
				}
			},
		);
	}

	function renderCommitDetailView(
		view: View,
		directory: string,
		width: number,
	): UiNode {
		const detail = commitDetail;
		const files = detail?.files ?? [];
		const viewingDiff = Boolean(selectedCommitFilePath);
		const narrow = width < 720;

		const renderFileTree = (): UiNode => {
			if (files.length === 0) {
				return ui.text("No changed files recorded for this commit.", {
					size: 12,
					color: "text-weak",
				});
			}
			activeListMounted = true;
			const commitTree = buildPathTree(
				files,
				(f) => f.path,
				collapsedCommitDirs,
			);
			const activeKey = resolveActiveKey(
				commitTree.map((n) =>
					n.kind === "folder" ? `folder:${n.id}` : `file:${n.item.path}`,
				),
				activeItemKeys["commit-files"] ?? "",
			);
			const rows = commitTree.map((node) => {
				if (node.kind === "folder") {
					const navKey = `folder:${node.id}`;
					const isActive = navKey === activeKey;
					return ui.frame(
						{
							direction: "row",
							w: "full",
							pl: 6 + node.depth * 14,
							pr: 6,
							py: 3,
							gap: 4,
							align: "center",
							radius: 4,
							fill: isActive ? "surface-selected" : undefined,
							hover: isActive ? undefined : "surface-hover",
							onHover: handleRowHover(view, "commit-files", navKey),
							onPress: view.Handler(() => {
								handleRowClick("commit-files", navKey, activeKey, () => {
									if (node.collapsed) collapsedCommitDirs.delete(node.id);
									else collapsedCommitDirs.add(node.id);
									changed.Fire();
								});
							}),
						},
						[
							ui.icon(node.collapsed ? "chevron-right" : "chevron-down", {
								size: 12,
								color: isActive ? "text-strong" : "icon-weak",
							}),
							ui.icon("folder", { size: 13, color: "icon-weak" }),
							ui.text(node.name, {
								size: 12,
								weight: isActive ? "semibold" : "regular",
								color: isActive ? "text-strong" : "text-weak",
								truncate: true,
								grow: 1,
								minW: 0,
							}),
						],
					);
				}
				const f = node.item;
				const navKey = `file:${f.path}`;
				const isSel = navKey === activeKey;
				return ui.frame(
					{
						direction: "row",
						w: "full",
						pl: 18 + node.depth * 14,
						pr: 6,
						py: 4,
						gap: 6,
						align: "center",
						radius: 4,
						fill: isSel ? "surface-selected" : undefined,
						hover: isSel ? undefined : "surface-hover",
						help: f.path,
						onHover: handleRowHover(view, "commit-files", navKey),
						onPress: view.Handler(() => {
							handleRowClick("commit-files", navKey, activeKey, () =>
								selectCommitFile(f.path),
							);
						}),
					},
					[
						ui.icon("file", { size: 13, color: "icon-weak" }),
						ui.text(node.name, {
							size: 12,
							weight: isSel ? "semibold" : "regular",
							color: isSel ? "text-strong" : "text-base",
							truncate: true,
							grow: 1,
							minW: 0,
						}),
						f.binary
							? ui.text("bin", {
									size: 10,
									mono: true,
									color: "text-weaker",
								})
							: null,
						!f.binary && typeof f.additions === "number" && f.additions > 0
							? ui.text(`+${f.additions}`, {
									size: 10,
									mono: true,
									color: "status-success",
								})
							: null,
						!f.binary && typeof f.deletions === "number" && f.deletions > 0
							? ui.text(`-${f.deletions}`, {
									size: 10,
									mono: true,
									color: "status-danger",
								})
							: null,
					],
				);
			});
			return ui.frame(
				{
					key: GIT_LIST_KEY,
					focusable: true,
					direction: "col",
					w: narrow ? "full" : 240,
					grow: narrow ? 1 : 0,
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
				rows,
			);
		};

		const renderDiffPane = (): UiNode => {
			if (commitFileDiffDoc) {
				return ui.diffView({
					diff: commitFileDiffDoc,
					mode: "unified",
					w: "full",
					grow: 1,
					minH: 180,
				});
			}
			if (!selectedCommitFilePath) {
				return ui.text("Select a file to inspect its diff.", {
					size: 12,
					color: "text-weak",
				});
			}
			return ui.text(
				detail?.note || `No text diff available for ${selectedCommitFilePath}.`,
				{ size: 12, color: "text-weak" },
			);
		};

		const stashMatch = /^stash@\{(\d+)\}$/.exec(selectedCommitSha);
		const isStashDetail = Boolean(stashMatch);
		const stashIndex = stashMatch?.[1] ? Number(stashMatch[1]) : null;
		return ui.col({ w: "full", grow: 1, minH: 0, gap: 6 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.iconButton({
					icon: "arrow-left",
					label:
						narrow && viewingDiff
							? "Back to files"
							: isStashDetail
								? "Back to stashes"
								: "Back to commits",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						if (narrow && viewingDiff) {
							selectedCommitFilePath = "";
							commitFileDiffDoc = null;
						} else {
							selectedCommitSha = "";
							commitDetail = null;
							selectedCommitFilePath = "";
							commitFileDiffDoc = null;
						}
						changed.Fire();
					}),
				}),
				ui.text(
					narrow && selectedCommitFilePath
						? selectedCommitFilePath
						: detail
							? `${isStashDetail ? selectedCommitSha : detail.shortSha} · ${detail.subject}`
							: isStashDetail
								? selectedCommitSha
								: selectedCommitSha.slice(0, 7),
					{
						size: 12,
						weight: "semibold",
						color: "text-strong",
						truncate: true,
						grow: 1,
						minW: 0,
					},
				),
				!isStashDetail && !(narrow && selectedCommitFilePath)
					? ui.iconButton({
							icon: "copy",
							label: "Copy commit SHA",
							help: `Copy SHA (${detail?.shortSha ?? selectedCommitSha.slice(0, 7)})`,
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => {
								const sha = detail?.sha || selectedCommitSha;
								System.CopyText(sha);
								Toast.Success("Git", `Copied ${sha.slice(0, 7)}`);
							}),
						})
					: null,
				...(isStashDetail && stashIndex !== null
					? [
							ui.iconButton({
								icon: "git-stash-apply",
								label: "Apply stash",
								help: "Apply stash",
								size: "small",
								variant: "ghost",
								disabled: busy,
								onPress: view.Handler(() =>
									executeGitWrite(`Apply ${selectedCommitSha}`, directory, {
										action: "stash-apply",
										index: stashIndex,
									}),
								),
							}),
							ui.iconButton({
								icon: "git-stash-pop",
								label: "Pop stash",
								help: "Pop stash",
								size: "small",
								variant: "ghost",
								disabled: busy,
								onPress: view.Handler(() =>
									executeGitWrite(
										`Pop ${selectedCommitSha}`,
										directory,
										{
											action: "stash-pop",
											index: stashIndex,
										},
										undefined,
										() => {
											selectedCommitSha = "";
											commitDetail = null;
											selectedCommitFilePath = "";
											commitFileDiffDoc = null;
										},
									),
								),
							}),
							ui.iconButton({
								icon: "trash",
								label: "Delete stash",
								help: "Delete stash",
								size: "small",
								variant: "ghost",
								disabled: busy,
								onPress: view.Handler(() =>
									executeGitWrite(
										`Drop ${selectedCommitSha}`,
										directory,
										{
											action: "stash-drop",
											index: stashIndex,
										},
										undefined,
										() => {
											selectedCommitSha = "";
											commitDetail = null;
											selectedCommitFilePath = "";
											commitFileDiffDoc = null;
										},
									),
								),
							}),
						]
					: []),
				ui.iconButton({
					icon: "close",
					label: isStashDetail ? "Close stash" : "Close commit",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						selectedCommitSha = "";
						commitDetail = null;
						selectedCommitFilePath = "";
						commitFileDiffDoc = null;
						changed.Fire();
					}),
				}),
			]),
			detail
				? ui.text(
						[
							detail.author,
							detail.date,
							`${files.length} ${files.length === 1 ? "file" : "files"}`,
						]
							.filter(Boolean)
							.join(" · "),
						{ size: 10, color: "text-weaker", truncate: true },
					)
				: null,
			commitDetailLoading
				? ui.row({ gap: 6, align: "center" }, [
						ui.loader({ size: 12 }),
						ui.text(isStashDetail ? "Loading stash…" : "Loading commit…", {
							size: 12,
							color: "text-weak",
						}),
					])
				: commitDetailError
					? ui.text(commitDetailError, {
							size: 12,
							color: "status-danger",
						})
					: narrow
						? viewingDiff
							? renderDiffPane()
							: renderFileTree()
						: ui.row({ w: "full", grow: 1, minH: 0, gap: 8 }, [
								renderFileTree(),
								ui.col({ grow: 1, minW: 0, minH: 0 }, [renderDiffPane()]),
							]),
		]);
	}

	function openStashContextMenu(
		directory: string,
		stash: GitStashInfo,
		pos: MenuPosition | "keyboard",
	) {
		const items: MenuEntry[] = [
			{
				id: "view",
				title: "View files & diff",
				icon: "file",
			},
			{ kind: "separator" },
			{
				id: "apply",
				title: "Apply stash",
				icon: "git-stash-apply",
				enabled: !busy,
			},
			{
				id: "pop",
				title: "Pop stash",
				icon: "git-stash-pop",
				enabled: !busy,
			},
			{ kind: "separator" },
			{
				id: "copy-msg",
				title: "Copy stash message",
				icon: "copy",
			},
			{ kind: "separator" },
			{
				id: "drop",
				title: "Drop stash",
				icon: "trash",
				danger: true,
				enabled: !busy,
			},
		];
		openMenuWithMode(
			pos,
			stash.branch
				? `${stash.ref} (${stash.branch}) · ${stash.message}`
				: `${stash.ref} · ${stash.message}`,
			items,
			(picked) => {
				if (directory !== loadedDirectory) return;
				if (picked === "view") {
					loadCommitDetail(directory, stash.ref);
				} else if (picked === "apply") {
					executeGitWrite(`Apply ${stash.ref}`, directory, {
						action: "stash-apply",
						index: stash.index,
					});
				} else if (picked === "pop") {
					executeGitWrite(`Pop ${stash.ref}`, directory, {
						action: "stash-pop",
						index: stash.index,
					});
				} else if (picked === "copy-msg") {
					System.CopyText(stash.message);
					Toast.Success("Git", "Copied stash message");
				} else if (picked === "drop") {
					executeGitWrite(`Drop ${stash.ref}`, directory, {
						action: "stash-drop",
						index: stash.index,
					});
				}
			},
		);
	}

	function renderHistorySubTab(
		view: View,
		directory: string,
		width: number,
	): UiNode {
		return ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.segmented({
					value: historySubTab,
					items: [
						{ id: "commits", label: "Commits" },
						{ id: "stashes", label: "Stashes" },
					],
					onChange: view.Handler((ev) => {
						const next: GitHistorySubTab =
							ev.value === "stashes" ? "stashes" : "commits";
						historySubTab = next;
						if (next === "commits" && !commitsLoaded && !commitsLoading) {
							loadCommits(directory);
						} else if (
							next === "stashes" &&
							!stashesLoaded &&
							!stashesLoading
						) {
							loadStashes(directory);
						}
						changed.Fire();
					}),
				}),
				ui.spacer(),
				ui.button({
					text: "Refresh",
					icon: "refresh",
					size: "small",
					variant: "ghost",
					disabled:
						busy ||
						(historySubTab === "commits" ? commitsLoading : stashesLoading),
					onPress: view.Handler(() => {
						if (historySubTab === "commits") loadCommits(directory);
						else loadStashes(directory);
					}),
				}),
			]),
			historySubTab === "commits"
				? commitsLoading
					? ui.row({ gap: 6, align: "center", py: 8 }, [
							ui.loader({ size: 12 }),
							ui.text("Loading commits…", { size: 12, color: "text-weak" }),
						])
					: commitsError
						? ui.text(commitsError, { size: 12, color: "status-danger" })
						: selectedCommitSha && !selectedCommitSha.startsWith("stash@{")
							? renderCommitDetailView(view, directory, width)
							: commits.length === 0
								? ui.text("No commits found.", {
										size: 12,
										color: "text-weak",
									})
								: (() => {
										activeListMounted = true;
										const activeKey = resolveActiveKey(
											commits.map((c) => `commit:${c.sha}`),
											activeItemKeys["history-commits"] ?? "",
										);
										return ui.frame(
											{
												key: GIT_LIST_KEY,
												focusable: true,
												direction: "col",
												w: "full",
												grow: 1,
												minH: 0,
												gap: 0,
												px: 6,
												py: 6,
												fill: "bg-weak",
												border: "border-weak",
												borderWidth: 1,
												radius: 6,
												scrollY: true,
											},
											(() => {
												const knownRemotes = new Set<string>(["origin"]);
												for (const r of remotes) {
													if (r.name) knownRemotes.add(r.name);
												}
												for (const b of statusSummary?.remoteBranches ?? []) {
													const slash = b.name.indexOf("/");
													if (slash > 0)
														knownRemotes.add(b.name.slice(0, slash));
												}
												const narrow = width < 520;
												const maxBadges = narrow ? 1 : 2;
												return buildGitGraphRows(commits, knownRemotes).map(
													(row) => {
														const c = row.commit;
														const navKey = `commit:${c.sha}`;
														const isSel = navKey === activeKey;
														const classifiedRefs = c.refs.map((ref) =>
															classifyGitRef(ref, knownRemotes),
														);
														const isHead = classifiedRefs.some(
															(r) => r.kind === "head",
														);
														const helpParts = [
															c.shortSha,
															row.branch ? `(${row.branch})` : "",
															c.author,
															c.date ?? "",
														].filter(Boolean);
														const rowKey = `git-commit-${c.sha}`;
														const menuAnchorKey = `${rowKey}:menu`;
														return ui.frame(
															{
																direction: "row",
																w: "full",
																h: 26,
																px: 6,
																py: 0,
																gap: 6,
																align: "center",
																radius: 4,
																hoverGroup: true,
																fill: isSel ? "surface-selected" : undefined,
																hover: isSel ? undefined : "surface-hover",
																help: `${helpParts.join(" · ")}\n${c.subject}`,
																onHover: handleRowHover(
																	view,
																	"history-commits",
																	navKey,
																),
																onPress: view.Handler(() => {
																	handleRowClick(
																		"history-commits",
																		navKey,
																		activeKey,
																		() => loadCommitDetail(directory, c.sha),
																	);
																}),
																key: rowKey,
																onContextMenu: view.Handler((ev) => {
																	activeItemKeys["history-commits"] = navKey;
																	openCommitContextMenu(directory, row, {
																		anchorKey: rowKey,
																		x: ev.x,
																		y: ev.y,
																	});
																}),
															},
															[
																renderCommitGraph(row, isSel),
																...classifiedRefs
																	.slice(0, maxBadges)
																	.map((ref) => {
																		const text =
																			ref.label.length > 18
																				? `${ref.label.slice(0, 17)}…`
																				: ref.label;
																		return ui.badge({
																			text,
																			variant:
																				ref.kind === "head"
																					? "accent"
																					: ref.kind === "local"
																						? "success"
																						: ref.kind === "tag"
																							? "warning"
																							: "neutral",
																		});
																	}),
																ui.text(c.subject, {
																	size: 12,
																	weight:
																		isHead || isSel ? "semibold" : "regular",
																	color:
																		isHead || isSel
																			? "text-strong"
																			: "text-base",
																	truncate: true,
																	grow: 1,
																	minW: 0,
																}),
																ui.text(c.shortSha, {
																	size: 10,
																	mono: true,
																	color: "text-weaker",
																}),
																renderRowMenuButton(
																	view,
																	menuAnchorKey,
																	isSel,
																	() => {
																		activeItemKeys["history-commits"] = navKey;
																		openCommitContextMenu(directory, row, {
																			anchorKey: menuAnchorKey,
																		});
																	},
																),
															],
														);
													},
												);
											})(),
										);
									})()
				: stashesLoading
					? ui.row({ gap: 6, align: "center", py: 8 }, [
							ui.loader({ size: 12 }),
							ui.text("Loading stashes…", { size: 12, color: "text-weak" }),
						])
					: stashesError
						? ui.text(stashesError, { size: 12, color: "status-danger" })
						: selectedCommitSha.startsWith("stash@{")
							? renderCommitDetailView(view, directory, width)
							: stashes.length === 0
								? ui.text("No stashes saved.", {
										size: 12,
										color: "text-weak",
									})
								: (() => {
										activeListMounted = true;
										const activeKey = resolveActiveKey(
											stashes.map((s) => `stash:${s.ref}`),
											activeItemKeys["history-stashes"] ?? "",
										);
										return ui.frame(
											{
												key: GIT_LIST_KEY,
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
											stashes.map((s) => {
												const navKey = `stash:${s.ref}`;
												const isActive = navKey === activeKey;
												const rowKey = `git-stash-${s.index}`;
												const menuAnchorKey = `${rowKey}:menu`;
												return ui.frame(
													{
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
														key: rowKey,
														help: s.branch
															? `${s.ref} (${s.branch}) — ${s.message}`
															: `${s.ref} — ${s.message}`,
														onHover: handleRowHover(
															view,
															"history-stashes",
															navKey,
														),
														onPress: view.Handler(() => {
															handleRowClick(
																"history-stashes",
																navKey,
																activeKey,
																() => loadCommitDetail(directory, s.ref),
															);
														}),
														onContextMenu: view.Handler((ev) => {
															activeItemKeys["history-stashes"] = navKey;
															openStashContextMenu(directory, s, {
																anchorKey: rowKey,
																x: ev.x,
																y: ev.y,
															});
														}),
													},
													[
														ui.badge({ text: s.ref, variant: "neutral" }),
														s.branch
															? ui.badge({
																	text: s.branch,
																	variant: "accent",
																})
															: null,
														ui.text(s.message, {
															size: 12,
															weight: isActive ? "semibold" : "regular",
															color: isActive ? "text-strong" : "text-base",
															truncate: true,
															grow: 1,
															minW: 0,
														}),
														renderRowMenuButton(
															view,
															menuAnchorKey,
															isActive,
															() => {
																activeItemKeys["history-stashes"] = navKey;
																openStashContextMenu(directory, s, {
																	anchorKey: menuAnchorKey,
																});
															},
														),
													],
												);
											}),
										);
									})(),
		]);
	}

	function startWorktreePrune(directory: string) {
		if (busy || worktreePruning) return;
		const sessionID = worktreeSessionID;
		const sessionDirectory = worktreeSessionDirectory || directory;
		if (!sessionID || !sessionDirectory) {
			Toast.Error("Git", "Session is unavailable.");
			return;
		}
		worktreePruning = true;
		changed.Fire();
		task.spawn(async () => {
			try {
				const result = await pruneWorktrees(sessionID, sessionDirectory);
				if (!result.ok) {
					Toast.Error("Git", result.error || "Could not start worktree prune.");
					return;
				}
				Toast.Success(
					"Git",
					"Started an agent session to prune merged worktrees.",
				);
			} finally {
				worktreePruning = false;
				changed.Fire();
			}
		});
	}

	function promptAddWorktree(directory: string) {
		if (busy) return;
		task.spawn(async () => {
			const enteredBranch = await Dialog.PromptAsync({
				title: "Add worktree",
				body: "Enter an existing or new branch name for the worktree.",
				placeholder: "feature/my-worktree",
				confirmLabel: "Next",
			});
			const branch = enteredBranch?.trim() ?? "";
			if (!branch || directory !== loadedDirectory) return;
			const slug = branch
				.replace(/[^A-Za-z0-9._-]+/g, "-")
				.replace(/^-|-$/g, "");
			const cleanDir = directory.replace(/\/+$/, "");
			const lastSlash = cleanDir.lastIndexOf("/");
			const parentDir = lastSlash > 0 ? cleanDir.slice(0, lastSlash) : "";
			const repoName = lastSlash >= 0 ? cleanDir.slice(lastSlash + 1) : "repo";
			const defaultPath = parentDir
				? `${parentDir}/${repoName}-${slug || "wt"}`
				: "";
			const enteredPath = await Dialog.PromptAsync({
				title: "Worktree path",
				body: `Destination directory outside the repository for branch ${branch}.`,
				initial: defaultPath,
				placeholder: "/path/to/new-worktree",
				confirmLabel: "Create",
			});
			const destPath = enteredPath?.trim() ?? "";
			if (!destPath || directory !== loadedDirectory) return;
			const existsLocally =
				statusSummary?.localBranches.some((b) => b.name === branch) ?? false;
			runGitAction(`Add worktree ${branch}`, directory, {
				action: "worktree-add",
				path: destPath,
				branch,
				...(existsLocally ? {} : { create: true }),
			});
		});
	}

	function promptAddRemote(directory: string) {
		if (busy) return;
		task.spawn(async () => {
			const enteredName = await Dialog.PromptAsync({
				title: "Add remote",
				body: "Enter a name for the new Git remote.",
				placeholder: "upstream",
				confirmLabel: "Next",
			});
			const name = enteredName?.trim() ?? "";
			if (!name || directory !== loadedDirectory) return;
			const enteredUrl = await Dialog.PromptAsync({
				title: `Remote URL for ${name}`,
				body: `Enter the fetch/push URL for remote ${name}.`,
				placeholder: "git@github.com:org/repo.git",
				confirmLabel: "Add",
			});
			const url = enteredUrl?.trim() ?? "";
			if (!url || directory !== loadedDirectory) return;
			runGitAction(`Add remote ${name}`, directory, {
				action: "remote-add",
				name,
				url,
			});
		});
	}

	function openWorktreeContextMenu(
		directory: string,
		wt: GitWorktreeInfo,
		pos: MenuPosition | "keyboard",
	) {
		const items: MenuEntry[] = [
			{ id: "copy-path", title: "Copy path", icon: "copy" },
		];
		if (wt.branch) {
			items.push({
				id: "copy-branch",
				title: `Copy branch (${wt.branch})`,
				icon: "copy",
			});
		}
		if (wt.head) {
			items.push({
				id: "copy-head",
				title: `Copy HEAD SHA (${wt.head.slice(0, 7)})`,
				icon: "copy",
			});
		}
		items.push({ kind: "separator" });
		items.push({
			id: "add",
			title: "Add worktree…",
			icon: "git-worktree",
			enabled: !busy,
		});
		if (!wt.current && !wt.main) {
			items.push({ kind: "separator" });
			items.push({
				id: "remove",
				title: "Remove worktree",
				icon: "trash",
				danger: true,
				enabled: !busy,
			});
		}
		openMenuWithMode(
			pos,
			`${wt.branch || (wt.detached ? "detached" : "worktree")} · ${wt.path}`,
			items,
			async (picked) => {
				if (directory !== loadedDirectory) return;
				if (picked === "copy-path") {
					System.CopyText(wt.path);
					Toast.Success("Git", "Copied worktree path");
				} else if (picked === "copy-branch" && wt.branch) {
					System.CopyText(wt.branch);
					Toast.Success("Git", `Copied ${wt.branch}`);
				} else if (picked === "copy-head" && wt.head) {
					System.CopyText(wt.head);
					Toast.Success("Git", `Copied ${wt.head.slice(0, 7)}`);
				} else if (picked === "add") {
					promptAddWorktree(directory);
				} else if (picked === "remove") {
					const confirmed = await Dialog.ConfirmAsync({
						title: "Remove worktree",
						body: `Remove linked worktree at ${wt.path}?`,
						confirmLabel: "Remove",
						destructive: true,
					});
					if (!confirmed || directory !== loadedDirectory) return;
					runGitAction(`Remove worktree`, directory, {
						action: "worktree-remove",
						path: wt.path,
					});
				}
			},
		);
	}

	function openRemoteContextMenu(
		directory: string,
		remote: GitRemoteInfo,
		pos: MenuPosition | "keyboard",
	) {
		const items: MenuEntry[] = [
			{
				id: "fetch",
				title: "Fetch",
				icon: "git-fetch",
				enabled: !busy,
			},
			{ id: "copy-url", title: "Copy URL", icon: "copy" },
			{ kind: "separator" },
			{
				id: "set-url",
				title: "Edit URL…",
				icon: "pencil-line",
				enabled: !busy,
			},
			{
				id: "add",
				title: "Add remote…",
				icon: "plus",
				enabled: !busy,
			},
			{ kind: "separator" },
			{
				id: "remove",
				title: `Remove ${remote.name}`,
				icon: "trash",
				danger: true,
				enabled: !busy,
			},
		];
		openMenuWithMode(
			pos,
			`${remote.name} · ${remote.fetchUrl}`,
			items,
			async (picked) => {
				if (directory !== loadedDirectory) return;
				if (picked === "fetch") {
					runGitAction("Fetch", directory, { action: "fetch" });
				} else if (picked === "copy-url") {
					System.CopyText(remote.fetchUrl);
					Toast.Success("Git", "Copied remote URL");
				} else if (picked === "set-url") {
					const entered = await Dialog.PromptAsync({
						title: `Edit URL for ${remote.name}`,
						body: `Update the URL for remote ${remote.name}.`,
						initial: remote.fetchUrl,
						placeholder: "git@github.com:org/repo.git",
						confirmLabel: "Save",
					});
					const url = entered?.trim() ?? "";
					if (!url || directory !== loadedDirectory) return;
					executeGitWrite(`Set URL for ${remote.name}`, directory, {
						action: "remote-set-url",
						name: remote.name,
						url,
					});
				} else if (picked === "add") {
					promptAddRemote(directory);
				} else if (picked === "remove") {
					const confirmed = await Dialog.ConfirmAsync({
						title: "Remove remote",
						body: `Remove remote ${remote.name} (${remote.fetchUrl})?`,
						confirmLabel: "Remove",
						destructive: true,
					});
					if (!confirmed || directory !== loadedDirectory) return;
					runGitAction(`Remove remote ${remote.name}`, directory, {
						action: "remote-remove",
						name: remote.name,
					});
				}
			},
		);
	}

	function renderWorktreesSubTab(view: View, directory: string): UiNode {
		return ui.col({ w: "full", grow: 1, minH: 0, gap: 8 }, [
			ui.row({ w: "full", gap: 6, align: "center" }, [
				ui.segmented({
					value: worktreeSubTab,
					items: [
						{ id: "worktrees", label: "Worktrees" },
						{ id: "remotes", label: "Remotes" },
					],
					onChange: view.Handler((ev) => {
						worktreeSubTab = ev.value === "remotes" ? "remotes" : "worktrees";
						changed.Fire();
					}),
				}),
				ui.spacer(),
				ui.iconButton({
					icon: worktreeSubTab === "worktrees" ? "git-worktree" : "plus",
					label: worktreeSubTab === "worktrees" ? "Add worktree" : "Add remote",
					help:
						worktreeSubTab === "worktrees" ? "Add worktree…" : "Add remote…",
					size: "small",
					variant: "ghost",
					disabled: busy,
					onPress: view.Handler(() => {
						if (worktreeSubTab === "worktrees") promptAddWorktree(directory);
						else promptAddRemote(directory);
					}),
				}),
				worktreeSubTab === "worktrees"
					? ui.iconButton({
							icon: "trash",
							label: "Prune merged worktrees",
							help: "Prune merged worktrees with a new agent session…",
							size: "small",
							variant: "ghost",
							disabled: busy || worktreePruning,
							onPress: view.Handler(() => startWorktreePrune(directory)),
						})
					: null,
				ui.iconButton({
					icon: "refresh",
					label: "Refresh",
					size: "small",
					variant: "ghost",
					disabled: busy || worktreesLoading,
					onPress: view.Handler(() => loadWorktrees(directory)),
				}),
			]),
			worktreesLoading
				? ui.row({ gap: 6, align: "center", py: 8 }, [
						ui.loader({ size: 12 }),
						ui.text("Loading worktrees & remotes…", {
							size: 12,
							color: "text-weak",
						}),
					])
				: worktreesError
					? ui.text(worktreesError, { size: 12, color: "status-danger" })
					: worktreeSubTab === "worktrees"
						? worktrees.length === 0
							? ui.text("No worktrees reported.", {
									size: 12,
									color: "text-weak",
								})
							: (() => {
									activeListMounted = true;
									const activeKey = resolveActiveKey(
										worktrees.map((wt) => `worktree:${wt.path}`),
										activeItemKeys.worktrees ?? "",
									);
									return ui.frame(
										{
											key: GIT_LIST_KEY,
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
										worktrees.map((wt) => {
											const label =
												wt.branch || (wt.detached ? "detached" : "worktree");
											const reason = worktreeReason(wt);
											const navKey = `worktree:${wt.path}`;
											const isActive = navKey === activeKey;
											const rowKey = `git-wt-${wt.path}`;
											const menuAnchorKey = `${rowKey}:menu`;
											return ui.frame(
												{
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
													key: rowKey,
													help: `${label} · ${wt.path}${wt.head ? ` (${wt.head.slice(0, 7)})` : ""}${reason ? ` · ${reason}` : ""}`,
													onHover: handleRowHover(view, "worktrees", navKey),
													onPress: view.Handler(() => {
														handleRowClick("worktrees", navKey, activeKey, () =>
															openWorktreeContextMenu(directory, wt, {
																anchorKey: rowKey,
															}),
														);
													}),
													onContextMenu: view.Handler((ev) => {
														activeItemKeys.worktrees = navKey;
														openWorktreeContextMenu(directory, wt, {
															anchorKey: rowKey,
															x: ev.x,
															y: ev.y,
														});
													}),
												},
												[
													ui.icon("git-worktree", {
														size: 13,
														color: wt.current ? "accent" : "icon-weak",
													}),
													ui.text(label, {
														size: 12,
														weight:
															isActive || wt.current ? "semibold" : "regular",
														color:
															isActive || wt.current
																? "text-strong"
																: "text-base",
													}),
													wt.current
														? ui.badge({ text: "current", variant: "accent" })
														: null,
													wt.main
														? ui.badge({ text: "main", variant: "neutral" })
														: null,
													wt.merged
														? ui.badge({ text: "merged", variant: "success" })
														: null,
													wt.locked
														? ui.badge({ text: "locked", variant: "warning" })
														: null,
													wt.prunable
														? ui.badge({ text: "prunable", variant: "warning" })
														: null,
													ui.text(wt.path, {
														size: 11,
														mono: true,
														color: "text-weaker",
														truncate: true,
														grow: 1,
														minW: 0,
													}),
													reason
														? ui.text(reason, {
																size: 10,
																color: wt.merged
																	? "status-success"
																	: "text-weaker",
																truncate: true,
																maxW: 190,
															})
														: null,
													wt.head
														? ui.text(wt.head.slice(0, 7), {
																size: 10,
																mono: true,
																color: "text-weaker",
															})
														: null,
													renderRowMenuButton(
														view,
														menuAnchorKey,
														isActive,
														() => {
															activeItemKeys.worktrees = navKey;
															openWorktreeContextMenu(directory, wt, {
																anchorKey: menuAnchorKey,
															});
														},
													),
												],
											);
										}),
									);
								})()
						: remotes.length === 0
							? ui.text("No remotes configured.", {
									size: 12,
									color: "text-weak",
								})
							: (() => {
									activeListMounted = true;
									const activeKey = resolveActiveKey(
										remotes.map((r) => `remote:${r.name}`),
										activeItemKeys.remotes ?? "",
									);
									return ui.frame(
										{
											key: GIT_LIST_KEY,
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
										remotes.map((r) => {
											const navKey = `remote:${r.name}`;
											const isActive = navKey === activeKey;
											const rowKey = `git-remote-${r.name}`;
											const menuAnchorKey = `${rowKey}:menu`;
											return ui.frame(
												{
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
													key: rowKey,
													help: `${r.name} — ${r.fetchUrl}`,
													onHover: handleRowHover(view, "remotes", navKey),
													onPress: view.Handler(() => {
														handleRowClick("remotes", navKey, activeKey, () =>
															openRemoteContextMenu(directory, r, {
																anchorKey: rowKey,
															}),
														);
													}),
													onContextMenu: view.Handler((ev) => {
														activeItemKeys.remotes = navKey;
														openRemoteContextMenu(directory, r, {
															anchorKey: rowKey,
															x: ev.x,
															y: ev.y,
														});
													}),
												},
												[
													ui.badge({ text: r.name, variant: "neutral" }),
													ui.text(r.fetchUrl, {
														size: 11,
														mono: true,
														weight: isActive ? "semibold" : "regular",
														color: isActive ? "text-strong" : "text-weaker",
														truncate: true,
														grow: 1,
														minW: 0,
													}),
													renderRowMenuButton(
														view,
														menuAnchorKey,
														isActive,
														() => {
															activeItemKeys.remotes = navKey;
															openRemoteContextMenu(directory, r, {
																anchorKey: menuAnchorKey,
															});
														},
													),
												],
											);
										}),
									);
								})(),
		]);
	}

	interface ActiveListContext {
		readonly scope: string;
		readonly keys: readonly string[];
		readonly treeItems?: readonly KeyboardTreeItem[];
		readonly collapseSet?: Set<string>;
		readonly onEnter?: (activeKey: string) => void;
		readonly onSpace?: (activeKey: string) => void;
		readonly onAction?: (activeKey: string) => void;
	}

	function switchSubTab(next: GitSubTab, directory: string) {
		subTab = next;
		if (next === "history") {
			if (historySubTab === "commits" && !commitsLoaded && !commitsLoading) {
				loadCommits(directory);
			} else if (
				historySubTab === "stashes" &&
				!stashesLoaded &&
				!stashesLoading
			) {
				loadStashes(directory);
			}
		} else if (next === "worktrees" && !worktreesLoaded && !worktreesLoading) {
			loadWorktrees(directory);
		} else if (
			next === "branches" &&
			branchSubTab === "tags" &&
			!tagsLoaded &&
			!tagsLoading
		) {
			loadTags(directory);
		}
		changed.Fire();
	}

	function getActiveListContext(
		directory: string,
		width: number,
	): ActiveListContext | null {
		if (subTab === "changes") {
			const split = width >= 720 && Boolean(selectedFilePath);
			if (selectedFilePath && !split) return null;
			const files = statusSummary?.files ?? [];
			const filtered = filterGitFiles(files, fileFilterEditor.Text());
			const entries = buildPathTree(
				filtered,
				(f) => f.path,
				collapsedChangeDirs,
			);
			const treeItems: KeyboardTreeItem[] = entries.map((e) =>
				e.kind === "folder"
					? { key: `folder:${e.id}`, kind: "folder", depth: e.depth }
					: { key: `file:${e.item.path}`, kind: "leaf", depth: e.depth },
			);
			return {
				scope: "changes",
				keys: treeItems.map((t) => t.key),
				treeItems,
				collapseSet: collapsedChangeDirs,
				onEnter: (key) => {
					if (key.startsWith("folder:")) {
						const id = key.slice("folder:".length);
						if (collapsedChangeDirs.has(id)) collapsedChangeDirs.delete(id);
						else collapsedChangeDirs.add(id);
						changed.Fire();
					} else if (key.startsWith("file:")) {
						const filePath = key.slice("file:".length);
						const file = filtered.find((f) => f.path === filePath);
						if (!file) return;
						const defaultSide: GitDiffSide =
							file.staged && !file.worktree
								? "staged"
								: !file.staged && file.worktree
									? "worktree"
									: "all";
						loadFileDiff(directory, file.path, defaultSide);
					}
				},
				onSpace: (key) => {
					if (key.startsWith("folder:")) {
						const id = key.slice("folder:".length);
						const folderFiles = filesInFolder(filtered, (f) => f.path, id);
						const allMarked =
							folderFiles.length > 0 &&
							folderFiles.every((f) => markedChangePaths.has(f.path));
						for (const f of folderFiles) {
							if (allMarked) markedChangePaths.delete(f.path);
							else markedChangePaths.add(f.path);
						}
						changed.Fire();
					} else if (key.startsWith("file:")) {
						const filePath = key.slice("file:".length);
						if (markedChangePaths.has(filePath)) {
							markedChangePaths.delete(filePath);
						} else {
							markedChangePaths.add(filePath);
						}
						changed.Fire();
					}
				},
				onAction: (key) => {
					if (key.startsWith("folder:")) {
						const id = key.slice("folder:".length);
						const folderFiles = filesInFolder(filtered, (f) => f.path, id);
						openChangesItemMenu(directory, id, folderFiles, true, "keyboard");
					} else if (key.startsWith("file:")) {
						const filePath = key.slice("file:".length);
						const file = filtered.find((f) => f.path === filePath);
						if (file) {
							const name = file.path.split("/").pop() || file.path;
							openChangesItemMenu(directory, name, [file], false, "keyboard");
						}
					}
				},
			};
		}

		if (subTab === "branches") {
			const query = branchFilterEditor.Text();
			if (branchSubTab === "local") {
				const local = filterGitBranches(
					statusSummary?.localBranches ?? [],
					query,
				);
				const entries = buildPathTree(
					local,
					(b) => b.name,
					collapsedLocalBranchDirs,
				);
				const treeItems: KeyboardTreeItem[] = entries.map((e) =>
					e.kind === "folder"
						? { key: `folder:${e.id}`, kind: "folder", depth: e.depth }
						: { key: `branch:${e.item.name}`, kind: "leaf", depth: e.depth },
				);
				return {
					scope: "branches-local",
					keys: treeItems.map((t) => t.key),
					treeItems,
					collapseSet: collapsedLocalBranchDirs,
					onEnter: (key) => {
						if (key.startsWith("folder:")) {
							const id = key.slice("folder:".length);
							if (collapsedLocalBranchDirs.has(id)) {
								collapsedLocalBranchDirs.delete(id);
							} else {
								collapsedLocalBranchDirs.add(id);
							}
							changed.Fire();
						} else if (key.startsWith("branch:")) {
							const name = key.slice("branch:".length);
							const b = local.find((x) => x.name === name);
							if (b) openLocalBranchMenu(directory, b, "keyboard");
						}
					},
					onAction: (key) => {
						if (!key.startsWith("branch:")) return;
						const name = key.slice("branch:".length);
						const b = local.find((x) => x.name === name);
						if (b) openLocalBranchMenu(directory, b, "keyboard");
					},
				};
			}
			if (branchSubTab === "remote") {
				const remote = filterGitBranches(
					statusSummary?.remoteBranches ?? [],
					query,
				);
				const entries = buildPathTree(
					remote,
					(rb) => rb.name,
					collapsedRemoteBranchDirs,
				);
				const treeItems: KeyboardTreeItem[] = entries.map((e) =>
					e.kind === "folder"
						? { key: `folder:${e.id}`, kind: "folder", depth: e.depth }
						: {
								key: `remote-branch:${e.item.name}`,
								kind: "leaf",
								depth: e.depth,
							},
				);
				return {
					scope: "branches-remote",
					keys: treeItems.map((t) => t.key),
					treeItems,
					collapseSet: collapsedRemoteBranchDirs,
					onEnter: (key) => {
						if (key.startsWith("folder:")) {
							const id = key.slice("folder:".length);
							if (collapsedRemoteBranchDirs.has(id)) {
								collapsedRemoteBranchDirs.delete(id);
							} else {
								collapsedRemoteBranchDirs.add(id);
							}
							changed.Fire();
						} else if (key.startsWith("remote-branch:")) {
							const name = key.slice("remote-branch:".length);
							openRemoteBranchMenu(directory, name, "keyboard");
						}
					},
					onAction: (key) => {
						if (!key.startsWith("remote-branch:")) return;
						const name = key.slice("remote-branch:".length);
						openRemoteBranchMenu(directory, name, "keyboard");
					},
				};
			}
			const filteredTags = filterGitBranches(tags, query);
			return {
				scope: "branches-tags",
				keys: filteredTags.map((t) => `tag:${t.name}`),
				onAction: (key) => {
					if (!key.startsWith("tag:")) return;
					const name = key.slice("tag:".length);
					openMenuWithMode(
						"keyboard",
						name,
						[
							{
								id: "delete",
								title: `Delete tag ${name}`,
								icon: "trash",
								danger: true,
								enabled: !busy,
							},
						],
						(picked) => {
							if (picked === "delete" && directory === loadedDirectory) {
								executeGitWrite(`Delete tag ${name}`, directory, {
									action: "tag-delete",
									name,
								});
							}
						},
					);
				},
			};
		}

		if (subTab === "history") {
			const inCommitDetail =
				(historySubTab === "commits" &&
					selectedCommitSha &&
					!selectedCommitSha.startsWith("stash@{")) ||
				(historySubTab === "stashes" &&
					selectedCommitSha.startsWith("stash@{"));
			if (inCommitDetail) {
				const narrow = width < 720;
				if (narrow && selectedCommitFilePath) return null;
				const files = commitDetail?.files ?? [];
				const entries = buildPathTree(
					files,
					(f) => f.path,
					collapsedCommitDirs,
				);
				const treeItems: KeyboardTreeItem[] = entries.map((e) =>
					e.kind === "folder"
						? { key: `folder:${e.id}`, kind: "folder", depth: e.depth }
						: { key: `file:${e.item.path}`, kind: "leaf", depth: e.depth },
				);
				return {
					scope: "commit-files",
					keys: treeItems.map((t) => t.key),
					treeItems,
					collapseSet: collapsedCommitDirs,
					onEnter: (key) => {
						if (key.startsWith("folder:")) {
							const id = key.slice("folder:".length);
							if (collapsedCommitDirs.has(id)) collapsedCommitDirs.delete(id);
							else collapsedCommitDirs.add(id);
							changed.Fire();
						} else if (key.startsWith("file:")) {
							selectCommitFile(key.slice("file:".length));
						}
					},
				};
			}
			if (historySubTab === "commits") {
				const knownRemotes = new Set<string>(["origin"]);
				for (const r of remotes) {
					if (r.name) knownRemotes.add(r.name);
				}
				for (const b of statusSummary?.remoteBranches ?? []) {
					const slash = b.name.indexOf("/");
					if (slash > 0) knownRemotes.add(b.name.slice(0, slash));
				}
				const rows = buildGitGraphRows(commits, knownRemotes);
				return {
					scope: "history-commits",
					keys: commits.map((c) => `commit:${c.sha}`),
					onEnter: (key) => {
						if (!key.startsWith("commit:")) return;
						loadCommitDetail(directory, key.slice("commit:".length));
					},
					onAction: (key) => {
						if (!key.startsWith("commit:")) return;
						const sha = key.slice("commit:".length);
						const row = rows.find((r) => r.commit.sha === sha);
						if (row) openCommitContextMenu(directory, row, "keyboard");
					},
				};
			}
			return {
				scope: "history-stashes",
				keys: stashes.map((s) => `stash:${s.ref}`),
				onEnter: (key) => {
					if (!key.startsWith("stash:")) return;
					loadCommitDetail(directory, key.slice("stash:".length));
				},
				onAction: (key) => {
					if (!key.startsWith("stash:")) return;
					const ref = key.slice("stash:".length);
					const s = stashes.find((x) => x.ref === ref);
					if (s) openStashContextMenu(directory, s, "keyboard");
				},
			};
		}

		if (worktreeSubTab === "worktrees") {
			return {
				scope: "worktrees",
				keys: worktrees.map((wt) => `worktree:${wt.path}`),
				onEnter: (key) => {
					if (!key.startsWith("worktree:")) return;
					const wtPath = key.slice("worktree:".length);
					const wt = worktrees.find((x) => x.path === wtPath);
					if (wt) openWorktreeContextMenu(directory, wt, "keyboard");
				},
				onAction: (key) => {
					if (!key.startsWith("worktree:")) return;
					const wtPath = key.slice("worktree:".length);
					const wt = worktrees.find((x) => x.path === wtPath);
					if (wt) openWorktreeContextMenu(directory, wt, "keyboard");
				},
			};
		}
		return {
			scope: "remotes",
			keys: remotes.map((r) => `remote:${r.name}`),
			onEnter: (key) => {
				if (!key.startsWith("remote:")) return;
				const name = key.slice("remote:".length);
				const r = remotes.find((x) => x.name === name);
				if (r) openRemoteContextMenu(directory, r, "keyboard");
			},
			onAction: (key) => {
				if (!key.startsWith("remote:")) return;
				const name = key.slice("remote:".length);
				const r = remotes.find((x) => x.name === name);
				if (r) openRemoteContextMenu(directory, r, "keyboard");
			},
		};
	}

	function handleKeyboardMenuKey(rawKey: string | undefined) {
		if (!keyboardMenu) return;
		const key = normalizeGitKeyName(rawKey);
		if (key === "Escape") {
			keyboardMenu = null;
			changed.Fire();
			focusActiveList();
			return;
		}
		if (key === "j" || key === "ArrowDown") {
			keyboardMenu.selectedIndex = stepMenuIndex(
				keyboardMenu.items,
				keyboardMenu.selectedIndex,
				1,
			);
			changed.Fire();
			return;
		}
		if (key === "k" || key === "ArrowUp") {
			keyboardMenu.selectedIndex = stepMenuIndex(
				keyboardMenu.items,
				keyboardMenu.selectedIndex,
				-1,
			);
			changed.Fire();
			return;
		}
		if (key === "Enter") {
			const menu = keyboardMenu;
			const item = menu.items[menu.selectedIndex];
			keyboardMenu = null;
			cancelPendingFocus();
			changed.Fire();
			Layout.Focus(resolveActiveListKey());
			if (item?.id && item.enabled !== false) {
				menu.onPick(item.id);
			}
		}
	}

	function handleGitPanelKey(
		directory: string,
		width: number,
		rawKey: string | undefined,
	) {
		if (keyboardMenu) {
			handleKeyboardMenuKey(rawKey);
			return;
		}
		const key = normalizeGitKeyName(rawKey);
		if (!key) return;

		if (key === "Tab" || key === "shift+Tab") {
			const next = cycleValue(GIT_TABS, subTab, key === "shift+Tab" ? -1 : 1);
			switchSubTab(next, directory);
			focusActiveList();
			return;
		}

		if (key === "[" || key === "]") {
			const delta = key === "[" ? -1 : 1;
			if (subTab === "branches") {
				branchSubTab = cycleValue(GIT_BRANCH_SUBTABS, branchSubTab, delta);
				if (branchSubTab === "tags" && !tagsLoaded && !tagsLoading) {
					loadTags(directory);
				}
				changed.Fire();
				focusActiveList();
			} else if (subTab === "history") {
				historySubTab = cycleValue(GIT_HISTORY_SUBTABS, historySubTab, delta);
				if (historySubTab === "commits" && !commitsLoaded && !commitsLoading) {
					loadCommits(directory);
				} else if (
					historySubTab === "stashes" &&
					!stashesLoaded &&
					!stashesLoading
				) {
					loadStashes(directory);
				}
				changed.Fire();
				focusActiveList();
			} else if (subTab === "worktrees") {
				worktreeSubTab = cycleValue(
					GIT_WORKTREE_SUBTABS,
					worktreeSubTab,
					delta,
				);
				changed.Fire();
				focusActiveList();
			}
			return;
		}

		if (key === "/") {
			if (subTab === "changes") {
				const split = width >= 720 && Boolean(selectedFilePath);
				if (!selectedFilePath || split) {
					cancelPendingFocus();
					fileFilterEditor.Focus();
				}
			} else if (subTab === "branches") {
				cancelPendingFocus();
				branchFilterEditor.Focus();
			}
			return;
		}

		if (key === "Escape") {
			if (subTab === "changes" && fileFilterEditor.Text().length > 0) {
				fileFilterEditor.SetText("");
				changed.Fire();
				focusActiveList();
				return;
			}
			if (subTab === "branches" && branchFilterEditor.Text().length > 0) {
				branchFilterEditor.SetText("");
				changed.Fire();
				focusActiveList();
				return;
			}
			if (subTab === "changes" && selectedFilePath) {
				selectedFilePath = "";
				fileDiff = null;
				fileDiffDoc = null;
				changed.Fire();
				focusActiveList();
				return;
			}
			if (subTab === "history" && selectedCommitSha) {
				if (selectedCommitFilePath) {
					selectedCommitFilePath = "";
					commitFileDiffDoc = null;
				} else {
					selectedCommitSha = "";
					commitDetail = null;
					selectedCommitFilePath = "";
					commitFileDiffDoc = null;
				}
				changed.Fire();
				focusActiveList();
				return;
			}
			cancelPendingFocus();
			Composer.Focus();
			return;
		}

		const listCtx = getActiveListContext(directory, width);
		if (!listCtx || listCtx.keys.length === 0) return;
		const activeKey = resolveActiveKey(
			listCtx.keys,
			activeItemKeys[listCtx.scope] ?? "",
		);

		if (key === "j" || key === "ArrowDown") {
			activeItemKeys[listCtx.scope] = stepListSelection(
				listCtx.keys,
				activeKey,
				1,
			);
			changed.Fire();
			return;
		}
		if (key === "k" || key === "ArrowUp") {
			activeItemKeys[listCtx.scope] = stepListSelection(
				listCtx.keys,
				activeKey,
				-1,
			);
			changed.Fire();
			return;
		}
		if (key === "h" || key === "ArrowLeft") {
			if (!listCtx.treeItems) return;
			const parentKey = findTreeParentKey(listCtx.treeItems, activeKey);
			if (parentKey) {
				activeItemKeys[listCtx.scope] = parentKey;
				changed.Fire();
			} else if (activeKey.startsWith("folder:") && listCtx.collapseSet) {
				const folderId = activeKey.slice("folder:".length);
				if (!listCtx.collapseSet.has(folderId)) {
					listCtx.collapseSet.add(folderId);
					changed.Fire();
				}
			}
			return;
		}
		if (key === "Enter") {
			if (activeKey) {
				activeItemKeys[listCtx.scope] = activeKey;
				listCtx.onEnter?.(activeKey);
			}
			return;
		}
		if (key === "Space") {
			if (activeKey) {
				activeItemKeys[listCtx.scope] = activeKey;
				listCtx.onSpace?.(activeKey);
			}
			return;
		}
		if (key === "a") {
			if (activeKey) {
				activeItemKeys[listCtx.scope] = activeKey;
				listCtx.onAction?.(activeKey);
			}
		}
	}

	function renderKeyboardActionMenu(view: View): UiNode | null {
		if (!keyboardMenu) return null;
		const menu = keyboardMenu;
		return ui.frame(
			{
				key: GIT_MENU_KEY,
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
				onKey: view.Handler((ev) => handleKeyboardMenuKey(ev.keyName)),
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
							keyboardMenu = null;
							changed.Fire();
							focusActiveList();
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
								keyboardMenu = null;
								cancelPendingFocus();
								changed.Fire();
								Layout.Focus(resolveActiveListKey());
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

	return {
		loadForDirectory(directory: string, tab?: GitSubTab) {
			if (tab) subTab = tab;
			loadStatus(directory);
			if (subTab === "history") {
				if (historySubTab === "commits") loadCommits(directory);
				else loadStashes(directory);
			} else if (subTab === "worktrees") {
				loadWorktrees(directory);
			} else if (subTab === "branches" && branchSubTab === "tags") {
				loadTags(directory);
			}
		},
		setSubTab(tab: GitSubTab, directory: string) {
			switchSubTab(tab, directory);
		},
		setWorktreeContext(context: GitWorktreeContext | null) {
			worktreeSessionID = context?.sessionID ?? "";
			worktreeSessionDirectory = context?.sessionDirectory ?? "";
			worktreeSelected = context?.worktree ?? null;
			worktreeRecent = context?.recent ?? [];
		},
		setExternalGitBusy,
		focusActiveList,
		summary() {
			return statusSummary;
		},
		version() {
			const menuState = keyboardMenu ? `m:${keyboardMenu.selectedIndex}` : "";
			return `${fileFilterEditor.Version()}:${branchFilterEditor.Version()}:${menuState}:${busy ? "1" : "0"}:${worktreePruning ? "1" : "0"}:${externalBusyLabel}:${worktreeSessionID}:${worktreeSelected ?? ""}`;
		},
		render(view: View, directory: string, width: number): UiNode {
			if (directory && directory !== loadedDirectory && !statusLoading) {
				loadStatus(directory);
			}
			activeListMounted = false;
			const branch = statusSummary?.branch ?? "HEAD";
			const remoteName = inferPushRemote();
			return ui.frame(
				{
					key: GIT_ROOT_KEY,
					focusable: true,
					direction: "col",
					w: "full",
					grow: 1,
					minH: 0,
					pad: 10,
					gap: 8,
					keys: GIT_PANEL_KEYS,
					onKey: view.Handler((ev) =>
						handleGitPanelKey(directory, width, ev.keyName),
					),
				},
				[
					ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
						ui.button({
							key: "git-worktree-selector",
							icon: "git-worktree",
							text: worktreeDisplayName(
								worktreeSelected ?? worktreeSessionDirectory,
							),
							label: "Select Git worktree",
							help: worktreeSelected
								? `Git worktree: ${worktreeSelected} — click to switch`
								: `Session directory: ${worktreeSessionDirectory || directory} — click to switch worktree`,
							size: "small",
							variant: "ghost",
							maxW: 180,
							disabled: busy,
							onPress: view.Handler(() => openWorktreeSelector(directory)),
						}),
						ui.badge({ text: branch, variant: "accent" }),
						statusSummary
							? statusSummary.clean
								? ui.badge({ text: "clean", variant: "success" })
								: ui.badge({
										text: `${statusSummary.files.length} changed`,
										variant: "warning",
									})
							: null,
						statusSummary && statusSummary.ahead > 0
							? ui.badge({
									text: `↑${statusSummary.ahead}`,
									variant: "neutral",
								})
							: null,
						statusSummary && statusSummary.behind > 0
							? ui.badge({
									text: `↓${statusSummary.behind}`,
									variant: "warning",
								})
							: null,
						ui.spacer(),
						ui.iconButton({
							icon: "git-fetch",
							label: "Fetch",
							help: "Fetch from remote",
							size: "small",
							variant: "ghost",
							disabled: busy || statusLoading,
							onPress: view.Handler(() =>
								runGitAction("Fetch", directory, { action: "fetch" }),
							),
						}),
						ui.iconButton({
							icon: "git-pull",
							label: "Pull",
							help: "Pull from remote",
							size: "small",
							variant: "ghost",
							disabled: busy || statusLoading,
							onPress: view.Handler(() =>
								runGitAction("Pull", directory, { action: "pull" }),
							),
						}),
						ui.iconButton({
							icon: "git-push",
							label: "Push",
							help: "Push to remote",
							size: "small",
							variant: "ghost",
							disabled: busy || statusLoading || !statusSummary,
							onPress: view.Handler(() =>
								executeGitWrite(`Push ${branch}`, directory, {
									action: "push",
									branch,
									remote: remoteName,
									setUpstream: !statusSummary?.upstream,
								}),
							),
						}),
						ui.iconButton({
							icon: "refresh",
							label: "Refresh Git",
							help: "Refresh Git",
							size: "small",
							variant: "ghost",
							disabled: busy || statusLoading,
							onPress: view.Handler(() => refreshCurrentTab(directory)),
						}),
					]),
					operationInfo
						? ui.frame(
								{
									direction: "row",
									w: "full",
									px: 8,
									py: 6,
									gap: 6,
									align: "center",
									fill: "status-warning-bg",
									radius: 6,
								},
								[
									ui.text(
										`${operationInfo.operation} in progress (${operationInfo.conflicts.length} conflicts)`,
										{ size: 12, color: "status-warning", grow: 1 },
									),
									ui.button({
										text: "Abort",
										size: "small",
										variant: "danger",
										disabled: busy,
										onPress: view.Handler(() => {
											if (operationInfo?.operation === "rebase") {
												executeGitWrite("Abort rebase", directory, {
													action: "rebase-abort",
												});
											} else {
												runGitAction("Abort conflict", directory, {
													action: "conflict-abort",
												});
											}
										}),
									}),
								],
							)
						: null,
					pendingConfirm
						? ui.frame(
								{
									direction: "row",
									w: "full",
									px: 8,
									py: 6,
									gap: 6,
									align: "center",
									fill: "status-warning-bg",
									border: "border-strong",
									borderWidth: 1,
									radius: 6,
								},
								[
									ui.col({ grow: 1, minW: 0, gap: 1 }, [
										ui.text(`Confirm ${pendingConfirm.label}`, {
											size: 12,
											weight: "semibold",
											color: "status-warning",
										}),
										ui.text(
											`${pendingConfirm.action} · ${pendingConfirm.target || pendingConfirm.digest.slice(0, 12)}`,
											{
												size: 11,
												mono: true,
												color: "text-weak",
												truncate: true,
											},
										),
									]),
									ui.button({
										text: "Cancel",
										size: "small",
										variant: "ghost",
										disabled: busy,
										onPress: view.Handler(() => {
											pendingConfirm = null;
											changed.Fire();
										}),
									}),
									ui.button({
										text: "Confirm",
										size: "small",
										variant: "danger",
										disabled: busy,
										onPress: view.Handler(() => {
											const current = pendingConfirm;
											if (!current) return;
											pendingConfirm = null;
											executeGitWrite(
												current.label,
												current.directory,
												current.payload,
												current.digest,
											);
										}),
									}),
								],
							)
						: null,
					ui.row({ w: "full", align: "center" }, [
						ui.segmented({
							value: subTab,
							items: [
								{ id: "changes", label: "Changes" },
								{ id: "branches", label: "Branches" },
								{ id: "history", label: "History" },
								{ id: "worktrees", label: "Worktrees" },
							],
							onChange: view.Handler((ev) => {
								const next: GitSubTab =
									ev.value === "branches" ||
									ev.value === "history" ||
									ev.value === "worktrees"
										? ev.value
										: "changes";
								subTab = next;
								if (next === "history") {
									if (
										historySubTab === "commits" &&
										!commitsLoaded &&
										!commitsLoading
									) {
										loadCommits(directory);
									} else if (
										historySubTab === "stashes" &&
										!stashesLoaded &&
										!stashesLoading
									) {
										loadStashes(directory);
									}
								} else if (
									next === "worktrees" &&
									!worktreesLoaded &&
									!worktreesLoading
								) {
									loadWorktrees(directory);
								} else if (
									next === "branches" &&
									branchSubTab === "tags" &&
									!tagsLoaded &&
									!tagsLoading
								) {
									loadTags(directory);
								}
								changed.Fire();
							}),
						}),
					]),
					statusLoading && !statusSummary
						? ui.row({ gap: 6, align: "center", py: 10 }, [
								ui.loader({ size: 12 }),
								ui.text("Loading Git status…", {
									size: 12,
									color: "text-weak",
								}),
							])
						: statusError
							? ui.text(statusError, {
									size: 12,
									color: "status-danger",
									wrap: true,
								})
							: subTab === "changes"
								? renderChangesSubTab(view, directory, width)
								: subTab === "branches"
									? renderBranchesSubTab(view, directory)
									: subTab === "history"
										? renderHistorySubTab(view, directory, width)
										: renderWorktreesSubTab(view, directory),
					renderKeyboardActionMenu(view),
				],
			);
		},
	};
}
