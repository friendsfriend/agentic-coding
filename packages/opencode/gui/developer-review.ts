import type plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	type Anchor,
	anchorKey,
	buildFileTree,
	buildSplitRows,
	collectFeedbackTargets,
	collectHunkTargets,
	type DiffRow,
	type FeedbackTarget,
	type FileFilter,
	fileFeedbackCounts,
	filterReviewFiles,
	formatAnchor,
	isRangeNote,
	type NavTarget,
	type ParsedFile,
	parseReviewFileRows,
	parseReviewSummaryList,
	type Review,
	type ReviewAnnotation,
	type ReviewComment,
	type ReviewStatus,
	type ReviewSummary,
	resolveSelectionSpan,
	stepFeedbackTarget,
	stepNavTarget,
} from "./developer-review-model";

type PanelOverlayTarget =
	| { kind: "browser"; tabId: string }
	| { kind: "terminal"; terminalId: string; title: string; pty: PtySession };

interface SessionReviewState {
	attempt: number;
	loading: boolean;
	viewAttempt: number;
	viewLoading: boolean;
	review: Review | null;
	parsedFiles: ParsedFile[];
	history: ReviewSummary[];
	expandedReviewId: string | null;
	viewingReview: Review | null;
	viewingParsedFiles: ParsedFile[];
	selectedFile: string;
	focusedRowPath: string;
	focusedRowIndex?: number;
	focusedAnchorKey?: string;
	focusedKind?: "hunk" | "feedback";
	focusToken: number;
	viewMode: "unified" | "split";
	fileFilter: FileFilter;
	treeWidth: number;
	narrowTreeHeight: number;
	generalHeight: number;
	generalCollapsed: boolean;
	changesCollapsed: boolean;
	maximized: boolean;
	panelOverlay: PanelOverlayTarget | null;
	collapsedDirs: Set<string>;
	draftStart?: Anchor;
	draftEnd?: Anchor;
	draftHunk?: number;
	dragging: boolean;
	dragMoved: boolean;
	dragOriginIndex: number;
	dragHunk?: number;
	generalDraft: string;
	inlineDraft: string;
	busy: boolean;
	error: string;
}

interface SummaryLink {
	label: string;
	url: string;
	portLabel: string | null;
}

type MarkdownSegment =
	| { kind: "markdown"; source: string }
	| { kind: "link-pills"; indented: boolean; links: SummaryLink[] };

function extractUrlPortLabel(url: string): string | null {
	const schemeIdx = url.indexOf("://");
	if (schemeIdx < 0) return null;
	const hostStart = schemeIdx + 3;
	const slashIdx = url.indexOf("/", hostStart);
	const authority =
		slashIdx >= 0 ? url.slice(hostStart, slashIdx) : url.slice(hostStart);
	const colonIdx = authority.lastIndexOf(":");
	if (colonIdx < 0) return null;
	const portStr = authority.slice(colonIdx + 1).trim();
	const port = Number(portStr);
	if (
		typeof port !== "number" ||
		!(port >= 1 && port <= 65535) ||
		Math.floor(port) !== port
	) {
		return null;
	}
	return `:${port}`;
}

function scanLineHttpLinks(line: string): {
	links: SummaryLink[];
	standalone: boolean;
} {
	const links: SummaryLink[] = [];
	const seen: string[] = [];
	let hasNonLinkText = false;
	let inCode = false;
	let cursor = 0;

	while (cursor < line.length) {
		const ch = line.slice(cursor, cursor + 1);
		if (ch === "`") {
			inCode = !inCode;
			hasNonLinkText = true;
			cursor += 1;
			continue;
		}
		if (!inCode && ch === "[") {
			const closeBracket = line.indexOf("](", cursor + 1);
			if (closeBracket > cursor) {
				const rawLabel = line.slice(cursor + 1, closeBracket);
				const closeParen = line.indexOf(")", closeBracket + 2);
				if (
					closeParen > closeBracket + 2 &&
					!rawLabel.includes("]") &&
					!rawLabel.includes("[") &&
					!rawLabel.includes("`")
				) {
					const rawUrl = line.slice(closeBracket + 2, closeParen).trim();
					if (
						(rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) &&
						!rawUrl.includes(" ") &&
						!rawUrl.includes("`")
					) {
						if (!seen.includes(rawUrl)) {
							seen.push(rawUrl);
							links.push({
								label: rawLabel.trim() || rawUrl,
								url: rawUrl,
								portLabel: extractUrlPortLabel(rawUrl),
							});
						}
						cursor = closeParen + 1;
						continue;
					}
				}
			}
		}
		if (ch !== " " && ch !== "\t") {
			hasNonLinkText = true;
		}
		cursor += 1;
	}

	return {
		links,
		standalone: links.length > 0 && !hasNonLinkText,
	};
}

function splitMarkdownWithLinks(markdown: string): MarkdownSegment[] {
	const lines = markdown.split("\n");
	const segments: MarkdownSegment[] = [];
	let mdLines: string[] = [];
	let inFence = false;

	function flushMarkdown() {
		if (mdLines.length === 0) return;
		const source = mdLines.join("\n").trim();
		if (source) {
			segments.push({ kind: "markdown", source });
		}
		mdLines = [];
	}

	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed.startsWith("```")) {
			inFence = !inFence;
			mdLines.push(line);
			continue;
		}
		if (!inFence) {
			let bullet = false;
			let body = trimmed;
			if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
				bullet = true;
				body = trimmed.slice(2).trim();
			}
			const { links, standalone } = scanLineHttpLinks(body);
			if (links.length > 0) {
				if (standalone) {
					flushMarkdown();
					segments.push({ kind: "link-pills", indented: bullet, links });
					continue;
				}
				mdLines.push(line);
				flushMarkdown();
				segments.push({ kind: "link-pills", indented: bullet, links });
				continue;
			}
		}
		mdLines.push(line);
	}
	flushMarkdown();
	return segments;
}

const RPC_ID = "developer-review";
const PANEL_ID = "developer-review";
const ROW_STEP_PX = 20;

type WindowCtx = Parameters<Parameters<typeof plugin.defineWindow>[0]>[0];

export function registerDeveloperReviewGui(ctx: WindowCtx) {
	const Browser = ctx.GetService("Browser");
	const Composer = ctx.GetService("Composer");
	const Contracts = ctx.GetService("Contracts");
	const Layout = ctx.GetService("Layout");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const System = ctx.GetService("System");
	const Tabs = ctx.GetService("Tabs");
	const Terminal = ctx.GetService("Terminal");
	const Toast = ctx.GetService("Toast");
	const browserContract = Contracts.Use("browser");
	const changed = ctx.CreateSignal();
	const sessionJumpHistory: Array<{
		id: string;
		directory: string;
		serverId: string;
	}> = [];
	let sessionJumpIndex = -1;
	let navigatingJumpHistory = false;

	function recordSessionVisit(session: Session | null | undefined) {
		if (!session || session.parentId) return;
		if (navigatingJumpHistory) {
			navigatingJumpHistory = false;
			return;
		}
		const current = sessionJumpHistory[sessionJumpIndex];
		if (current?.id === session.id) return;
		if (sessionJumpIndex < sessionJumpHistory.length - 1) {
			sessionJumpHistory.splice(sessionJumpIndex + 1);
		}
		sessionJumpHistory.push({
			id: session.id,
			directory: session.directory,
			serverId: session.serverId,
		});
		if (sessionJumpHistory.length > 50) {
			sessionJumpHistory.shift();
		}
		sessionJumpIndex = sessionJumpHistory.length - 1;
	}

	recordSessionVisit(Sessions.Routed());

	function openReviewLink(href: string, sessionId: string) {
		const trimmed = href.trim();
		if (!trimmed) return;
		if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
			return;
		}
		const contract = browserContract.Get();
		if (contract && sessionId && contract.canOpen(sessionId)) {
			try {
				contract.open(sessionId, trimmed);
				return;
			} catch {
				// Fall through to Browser.OpenAsync below.
			}
		}
		task.spawn(async () => {
			try {
				const browser = ctx.GetService("Browser");
				const tab = await browser.OpenAsync({
					url: trimmed,
					...(sessionId ? { sessionId } : {}),
					pane: "side",
				});
				if (!tab) {
					System.OpenExternal(trimmed);
				}
			} catch {
				System.OpenExternal(trimmed);
			}
		});
	}

	const generalEditor = ctx.CreateEditor("");
	const inlineEditor = ctx.CreateEditor("");
	let activeEditorSessionId = "";
	const states = new Map<string, SessionReviewState>();
	const openedReviews = new Set<string>();

	const MAX_CACHED_PATCHES = 8;
	const MAX_CACHED_PATCH_BYTES = 2 * 1024 * 1024;
	const LARGE_PATCH_BYTES = 256 * 1024;
	interface CachedPatch {
		patch: string;
		rows?: readonly DiffRow[];
	}
	const patchCache = new Map<string, CachedPatch>();
	let cachedPatchBytes = 0;
	const patchInFlight = new Map<string, number>();
	const patchErrors = new Map<string, string>();
	const expandedLargePatches = new Set<string>();
	let patchAttemptSeq = 0;

	function patchKey(reviewId: string, path: string): string {
		return `${reviewId}\0${path}`;
	}

	function touchPatchCache(key: string): CachedPatch | undefined {
		const entry = patchCache.get(key);
		if (!entry) return undefined;
		patchCache.delete(key);
		patchCache.set(key, entry);
		return entry;
	}

	function storePatchCache(key: string, patch: string) {
		const existing = patchCache.get(key);
		if (existing) {
			cachedPatchBytes -= existing.patch.length;
			patchCache.delete(key);
		}
		while (
			patchCache.size >= MAX_CACHED_PATCHES ||
			(patchCache.size > 0 &&
				cachedPatchBytes + patch.length > MAX_CACHED_PATCH_BYTES)
		) {
			const oldest = patchCache.keys().next().value;
			if (oldest === undefined) break;
			const removed = patchCache.get(oldest);
			if (removed) cachedPatchBytes -= removed.patch.length;
			patchCache.delete(oldest);
		}
		patchCache.set(key, { patch });
		cachedPatchBytes += patch.length;
	}

	function clearPatchesForReview(reviewId?: string) {
		if (!reviewId) return;
		const prefix = `${reviewId}\0`;
		for (const [key, entry] of [...patchCache.entries()]) {
			if (key.startsWith(prefix)) {
				cachedPatchBytes -= entry.patch.length;
				patchCache.delete(key);
			}
		}
		for (const key of [...patchInFlight.keys()]) {
			if (key.startsWith(prefix)) patchInFlight.delete(key);
		}
		for (const key of [...patchErrors.keys()]) {
			if (key.startsWith(prefix)) patchErrors.delete(key);
		}
		for (const key of [...expandedLargePatches]) {
			if (key.startsWith(prefix)) expandedLargePatches.delete(key);
		}
	}

	function rowsForCachedPatch(
		path: string,
		cached: CachedPatch,
	): readonly DiffRow[] {
		if (!cached.rows) {
			cached.rows = parseReviewFileRows(path, cached.patch);
		}
		return cached.rows;
	}

	function loadFilePatch(
		sessionId: string,
		reviewId: string,
		path: string,
		directory?: string,
	) {
		const key = patchKey(reviewId, path);
		if (touchPatchCache(key) || patchInFlight.has(key)) return;
		if (!Server.IsLive()) return;
		patchErrors.delete(key);
		const attempt = ++patchAttemptSeq;
		patchInFlight.set(key, attempt);
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				RPC_ID,
				"getFilePatch",
				{ sessionID: sessionId, reviewID: reviewId, path },
				options,
			);
			if (patchInFlight.get(key) !== attempt) return;
			patchInFlight.delete(key);
			if (!res.ok) {
				patchErrors.set(key, res.error ?? "Unable to load file diff.");
				changed.Fire();
				return;
			}
			const raw = unwrapRpcOutput(res.json);
			if (
				!raw ||
				typeof raw !== "object" ||
				typeof (raw as { patch?: unknown }).patch !== "string"
			) {
				patchErrors.set(key, "File diff is no longer available.");
				changed.Fire();
				return;
			}
			storePatchCache(key, (raw as { patch: string }).patch);
			changed.Fire();
		});
	}

	function selectFile(
		sessionId: string,
		reviewId: string,
		path: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		state.selectedFile = path;
		state.focusedRowPath = "";
		state.focusedRowIndex = undefined;
		state.focusedAnchorKey = undefined;
		state.focusedKind = undefined;
		clearSelection(state);
		loadFilePatch(sessionId, reviewId, path, directory);
		changed.Fire();
	}

	function renderRichMarkdown(
		view: View,
		source: string,
		sessionId: string,
		keyPrefix: string,
	): UiNode {
		const segments = splitMarkdownWithLinks(source);
		if (segments.length === 0) {
			return ui.markdown({
				source,
				size: "small",
				w: "full",
				onLink: view.Handler((ev) => {
					if (typeof ev.href === "string" && ev.href) {
						openReviewLink(ev.href, sessionId);
					}
				}),
			});
		}
		if (segments.length === 1 && segments[0]?.kind === "markdown") {
			return ui.markdown({
				source: segments[0].source,
				size: "small",
				w: "full",
				onLink: view.Handler((ev) => {
					if (typeof ev.href === "string" && ev.href) {
						openReviewLink(ev.href, sessionId);
					}
				}),
			});
		}
		return ui.col(
			{ w: "full", gap: 6 },
			segments.map((segment, segIdx) => {
				if (segment.kind === "markdown") {
					return ui.markdown({
						key: `${keyPrefix}-md-${segIdx}`,
						source: segment.source,
						size: "small",
						w: "full",
						onLink: view.Handler((ev) => {
							if (typeof ev.href === "string" && ev.href) {
								openReviewLink(ev.href, sessionId);
							}
						}),
					});
				}
				return ui.row(
					{
						key: `${keyPrefix}-lp-${segIdx}`,
						w: "full",
						gap: 6,
						wrap: true,
						align: "center",
						pl: segment.indented ? 16 : 0,
					},
					segment.links.map((link, linkIdx) =>
						ui.frame(
							{
								key: `${keyPrefix}-l-${segIdx}-${linkIdx}`,
								direction: "row",
								px: 8,
								py: 3,
								gap: 6,
								align: "center",
								fill: "surface-1",
								hover: "surface-hover",
								border: "border-weak",
								borderWidth: 1,
								radius: 6,
								help: `Open ${link.url} in built-in browser`,
								onPress: view.Handler(() => {
									openReviewLink(link.url, sessionId);
								}),
							},
							[
								ui.icon("globe", {
									size: 12,
									color: "status-success",
								}),
								ui.text(link.label, {
									size: 12,
									weight: "medium",
									color: "text-strong",
									truncate: true,
								}),
								link.portLabel
									? ui.text(link.portLabel, {
											size: 11,
											mono: true,
											tabular: true,
											color: "text-weak",
										})
									: null,
								ui.icon("arrow-up-right", {
									size: 11,
									color: "text-weak",
								}),
							],
						),
					),
				);
			}),
		);
	}

	function getState(sessionId: string): SessionReviewState {
		let state = states.get(sessionId);
		if (!state) {
			state = {
				attempt: 0,
				loading: false,
				viewAttempt: 0,
				viewLoading: false,
				review: null,
				parsedFiles: [],
				history: [],
				expandedReviewId: null,
				viewingReview: null,
				viewingParsedFiles: [],
				selectedFile: "",
				focusedRowPath: "",
				focusToken: 0,
				viewMode: "unified",
				fileFilter: "all",
				treeWidth: 260,
				narrowTreeHeight: 190,
				generalHeight: 260,
				generalCollapsed: false,
				changesCollapsed: false,
				maximized: false,
				panelOverlay: null,
				collapsedDirs: new Set<string>(),
				dragging: false,
				dragMoved: false,
				dragOriginIndex: -1,
				generalDraft: "",
				inlineDraft: "",
				busy: false,
				error: "",
			};
			states.set(sessionId, state);
		}
		return state;
	}

	function syncEditorsForSession(sessionId: string) {
		if (activeEditorSessionId === sessionId) return;
		if (activeEditorSessionId) {
			const previous = states.get(activeEditorSessionId);
			if (previous) {
				previous.generalDraft = generalEditor.Text();
				previous.inlineDraft = inlineEditor.Text();
			}
		}
		const next = getState(sessionId);
		generalEditor.SetText(next.generalDraft);
		inlineEditor.SetText(next.inlineDraft);
		activeEditorSessionId = sessionId;
	}

	function clearSelection(state: SessionReviewState) {
		state.draftStart = undefined;
		state.draftEnd = undefined;
		state.draftHunk = undefined;
		state.dragging = false;
		state.dragMoved = false;
		state.dragOriginIndex = -1;
		state.dragHunk = undefined;
	}

	function clearViewing(state: SessionReviewState) {
		const prevViewingId = state.viewingReview?.id;
		state.viewAttempt += 1;
		state.viewLoading = false;
		state.viewingReview = null;
		state.viewingParsedFiles = [];
		if (prevViewingId && prevViewingId !== state.review?.id) {
			clearPatchesForReview(prevViewingId);
		}
		state.focusedRowPath = "";
		state.focusedRowIndex = undefined;
		state.focusedAnchorKey = undefined;
		state.focusedKind = undefined;
	}

	function jumpToHunkTarget(
		sessionId: string,
		reviewId: string,
		state: SessionReviewState,
		target: NavTarget,
		directory?: string,
	) {
		if (state.selectedFile !== target.path) {
			state.selectedFile = target.path;
			clearSelection(state);
		}
		state.focusedRowPath = target.path;
		state.focusedRowIndex = target.rowIndex;
		state.focusedAnchorKey = undefined;
		state.focusedKind = "hunk";
		state.focusToken += 1;
		loadFilePatch(sessionId, reviewId, target.path, directory);
		changed.Fire();
	}

	function jumpToFeedbackTarget(
		sessionId: string,
		reviewId: string,
		state: SessionReviewState,
		target: FeedbackTarget,
		directory?: string,
	) {
		if (state.selectedFile !== target.path) {
			state.selectedFile = target.path;
			clearSelection(state);
		}
		state.focusedRowPath = target.path;
		state.focusedRowIndex = undefined;
		state.focusedAnchorKey = target.key;
		state.focusedKind = "feedback";
		state.focusToken += 1;
		loadFilePatch(sessionId, reviewId, target.path, directory);
		changed.Fire();
	}

	function hasTranscriptCard(state: SessionReviewState, reviewId: string) {
		return state.history.some(
			(entry) => entry.id === reviewId && Boolean(entry.messageID),
		);
	}

	function restoreMaximized(state: SessionReviewState) {
		state.maximized = false;
		state.panelOverlay = null;
	}

	function toggleMaximized(state: SessionReviewState) {
		if (state.maximized || state.panelOverlay) {
			restoreMaximized(state);
			changed.Fire();
			return;
		}
		state.maximized = true;
		changed.Fire();
	}

	function maximizeReview(
		sessionId: string,
		reviewId: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		state.panelOverlay = null;
		if (state.review?.id === reviewId) {
			clearViewing(state);
			state.maximized = true;
			changed.Fire();
			return;
		}
		if (state.viewingReview?.id === reviewId) {
			state.viewAttempt += 1;
			state.viewLoading = false;
			state.maximized = true;
			changed.Fire();
			return;
		}
		fetchReviewSnapshot(sessionId, reviewId, directory, true);
	}

	function findVisibleTerminalForSession(
		sessionId: string,
	): TerminalInfo | null {
		const stored = Layout.StoredPanels(sessionId);
		const visibleTerminalKeys: string[] = [];
		for (const key of stored) {
			if (
				key.toLowerCase().includes("terminal") &&
				Layout.PanelState(key, sessionId) === "visible"
			) {
				visibleTerminalKeys.push(key);
			}
		}
		if (visibleTerminalKeys.length === 0) return null;
		const terminals = Terminal.List(sessionId);
		for (const key of visibleTerminalKeys) {
			for (const term of terminals) {
				if (!term.hidden && key.endsWith(`:${term.id}`)) {
					return term;
				}
			}
		}
		for (const term of terminals) {
			if (!term.hidden) return term;
		}
		return null;
	}

	function jumpSessionHistory(delta: -1 | 1) {
		const nextIdx = sessionJumpIndex + delta;
		if (nextIdx < 0 || nextIdx >= sessionJumpHistory.length) return;
		const target = sessionJumpHistory[nextIdx];
		if (!target) return;
		const routed = Sessions.Routed();
		if (routed) {
			const st = states.get(routed.id);
			if (st && (st.maximized || st.panelOverlay)) {
				restoreMaximized(st);
				changed.Fire();
			}
		}
		sessionJumpIndex = nextIdx;
		navigatingJumpHistory = true;
		Tabs.Open({
			sessionId: target.id,
			directory: target.directory,
			server: target.serverId,
			focus: true,
		});
	}

	function closeActiveView() {
		const routed = Sessions.Routed();
		if (!routed) return false;
		const st = getState(routed.id);
		if (st.panelOverlay?.kind === "browser") {
			const tab = Browser.Get(st.panelOverlay.tabId);
			restoreMaximized(st);
			changed.Fire();
			if (tab?.IsOpen()) tab.Close();
			return;
		}
		if (st.panelOverlay?.kind === "terminal") {
			const pty = st.panelOverlay.pty;
			restoreMaximized(st);
			changed.Fire();
			pty.Close();
			return;
		}
		if (st.maximized) {
			restoreMaximized(st);
			changed.Fire();
			Layout.ClosePanel(PANEL_ID, { sessionId: routed.id });
			return;
		}
		const selectedBrowser = Browser.Selected(routed.id);
		if (selectedBrowser?.IsOpen()) {
			selectedBrowser.Close();
			return;
		}
		const visibleTerminal = findVisibleTerminalForSession(routed.id);
		if (visibleTerminal) {
			const pty = Terminal.Attach(visibleTerminal.id);
			if (pty) {
				pty.Close();
				return;
			}
		}
		const visiblePanel = Layout.StoredPanels(routed.id).find(
			(key) => Layout.PanelState(key, routed.id) === "visible",
		);
		if (visiblePanel) {
			Layout.ClosePanel(visiblePanel, { sessionId: routed.id });
			return;
		}
		// Never close the prompt / session tab.
	}

	function stepSidebarTab(delta: -1 | 1) {
		const routed = Sessions.Routed();
		if (!routed) return false;
		const stored = Layout.StoredPanels(routed.id);
		if (stored.length === 0) return false;
		const st = getState(routed.id);
		if (st.maximized || st.panelOverlay) {
			restoreMaximized(st);
			changed.Fire();
		}
		let currentIdx = stored.findIndex(
			(key) => Layout.PanelState(key, routed.id) === "visible",
		);
		if (currentIdx < 0) {
			currentIdx = stored.findIndex(
				(key) => Layout.PanelState(key, routed.id) === "selected",
			);
		}
		const nextIdx =
			currentIdx < 0 ? 0 : (currentIdx + delta + stored.length) % stored.length;
		const nextPanel = stored[nextIdx];
		if (!nextPanel) return false;
		Layout.OpenPanel(nextPanel, { sessionId: routed.id });
	}

	function applyReview(
		sessionId: string,
		state: SessionReviewState,
		next: Review | null,
	) {
		const previousId = state.review?.id;
		state.review = next;
		state.loading = false;
		state.error = "";
		if (previousId && previousId !== next?.id) {
			clearPatchesForReview(previousId);
		}
		if (!next) {
			if (previousId && state.expandedReviewId === previousId) {
				state.expandedReviewId = null;
			}
			if (!state.viewingReview) {
				state.maximized = false;
			}
			state.parsedFiles = [];
			state.selectedFile = "";
			state.focusedRowPath = "";
			state.focusedRowIndex = undefined;
			state.focusedAnchorKey = undefined;
			state.focusedKind = undefined;
			clearSelection(state);
			state.generalDraft = "";
			state.inlineDraft = "";
			if (activeEditorSessionId === sessionId) {
				generalEditor.SetText("");
				inlineEditor.SetText("");
			}
			return;
		}
		state.parsedFiles = [...next.files];
		if (
			state.selectedFile &&
			!state.parsedFiles.some((file) => file.path === state.selectedFile)
		) {
			state.selectedFile = "";
		}
		if (previousId !== next.id) {
			clearSelection(state);
			clearViewing(state);
			state.selectedFile = "";
			state.focusedRowPath = "";
			state.focusedRowIndex = undefined;
			state.focusedAnchorKey = undefined;
			state.focusedKind = undefined;
			state.maximized = false;
			state.expandedReviewId = null;
			state.generalDraft = "";
			state.inlineDraft = "";
			state.fileFilter = "all";
			state.collapsedDirs.clear();
			if (activeEditorSessionId === sessionId) {
				generalEditor.SetText("");
				inlineEditor.SetText("");
			}
			if (!openedReviews.has(next.id)) {
				openedReviews.add(next.id);
				if (Layout.PanelState(PANEL_ID, sessionId) !== "visible") {
					state.expandedReviewId = next.id;
				}
			}
		}
	}

	function rpcOptions(sessionId: string, directory?: string) {
		const dir =
			directory ||
			Sessions.Get(sessionId)?.directory ||
			Sessions.Routed()?.directory;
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

	function isValidReview(raw: unknown): raw is Review {
		if (!raw || typeof raw !== "object") return false;
		const r = raw as Partial<Review>;
		return (
			typeof r.id === "string" &&
			Array.isArray(r.files) &&
			Array.isArray(r.annotations) &&
			Array.isArray(r.comments)
		);
	}

	function loadPending(sessionId: string, directory?: string) {
		const state = getState(sessionId);
		const attempt = state.attempt + 1;
		state.attempt = attempt;
		if (!Server.IsLive()) {
			state.loading = false;
			state.review = null;
			changed.Fire();
			return;
		}
		state.loading = true;
		changed.Fire();
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const [pendingRes, historyRes] = await Promise.all([
				Server.RpcAsync(
					RPC_ID,
					"pendingMeta",
					{ sessionID: sessionId },
					options,
				),
				Server.RpcAsync(RPC_ID, "history", { sessionID: sessionId }, options),
			]);
			const current = getState(sessionId);
			if (current.attempt !== attempt) return;
			if (historyRes.ok) {
				current.history = parseReviewSummaryList(
					unwrapRpcOutput(historyRes.json),
				);
			}
			if (!pendingRes.ok) {
				current.loading = false;
				current.error = pendingRes.error ?? "Unable to load pending review.";
				changed.Fire();
				return;
			}
			const raw = unwrapRpcOutput(pendingRes.json);
			const valid = isValidReview(raw) ? raw : null;
			applyReview(sessionId, current, valid);
			changed.Fire();
		});
	}

	function fetchReviewSnapshot(
		sessionId: string,
		reviewId: string,
		directory?: string,
		maximize?: boolean,
	) {
		const state = getState(sessionId);
		if (!Server.IsLive()) return;
		const viewAttempt = state.viewAttempt + 1;
		state.viewAttempt = viewAttempt;
		state.viewLoading = true;
		changed.Fire();
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				RPC_ID,
				"getReviewMeta",
				{ sessionID: sessionId, reviewID: reviewId },
				rpcOptions(sessionId, directory),
			);
			const current = getState(sessionId);
			if (current.viewAttempt !== viewAttempt) return;
			current.viewLoading = false;
			if (!res.ok) {
				if (current.expandedReviewId === reviewId) {
					current.expandedReviewId = null;
				}
				Toast.Error(
					"Developer Review",
					res.error ?? "Unable to open review snapshot.",
				);
				changed.Fire();
				return;
			}
			const raw = unwrapRpcOutput(res.json);
			if (!isValidReview(raw)) {
				if (current.expandedReviewId === reviewId) {
					current.expandedReviewId = null;
				}
				Toast.Error(
					"Developer Review",
					"Review snapshot is no longer available in this server session.",
				);
				changed.Fire();
				return;
			}
			const prevViewingId = current.viewingReview?.id;
			if (prevViewingId && prevViewingId !== raw.id) {
				clearPatchesForReview(prevViewingId);
			}
			current.viewingReview = raw;
			current.viewingParsedFiles = [...raw.files];
			current.selectedFile = "";
			current.focusedRowPath = "";
			current.focusedRowIndex = undefined;
			current.focusedAnchorKey = undefined;
			current.focusedKind = undefined;
			if (maximize) {
				current.maximized = true;
			}
			clearSelection(current);
			changed.Fire();
		});
	}

	function expandInlineReview(
		sessionId: string,
		reviewId: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		restoreMaximized(state);
		state.expandedReviewId = reviewId;
		if (Layout.PanelState(PANEL_ID, sessionId) === "visible") {
			Layout.HidePanel(PANEL_ID, { sessionId });
		}
		if (state.review?.id === reviewId) {
			clearViewing(state);
			changed.Fire();
			return;
		}
		if (state.viewingReview?.id === reviewId) {
			state.viewAttempt += 1;
			state.viewLoading = false;
			changed.Fire();
			return;
		}
		fetchReviewSnapshot(sessionId, reviewId, directory);
	}

	function collapseInlineReview(sessionId: string, reviewId: string) {
		const state = getState(sessionId);
		if (state.expandedReviewId !== reviewId) return;
		state.expandedReviewId = null;
		if (state.review?.id !== reviewId) {
			clearViewing(state);
		}
		changed.Fire();
	}

	function openReviewInSidebar(
		sessionId: string,
		reviewId: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		state.expandedReviewId = null;
		if (state.review?.id === reviewId) {
			clearViewing(state);
			changed.Fire();
			Layout.OpenPanel(PANEL_ID, { sessionId });
			return;
		}
		if (state.viewingReview?.id === reviewId) {
			state.viewAttempt += 1;
			state.viewLoading = false;
			changed.Fire();
			Layout.OpenPanel(PANEL_ID, { sessionId });
			return;
		}
		fetchReviewSnapshot(sessionId, reviewId, directory);
		Layout.OpenPanel(PANEL_ID, { sessionId });
	}

	function submitInlineComment(
		sessionId: string,
		file: ParsedFile,
		directory?: string,
	) {
		const state = getState(sessionId);
		const review = state.review;
		if (!review) return;
		const cached = touchPatchCache(patchKey(review.id, file.path));
		if (!cached) return;
		const span = resolveSelectionSpan(
			rowsForCachedPatch(file.path, cached),
			state.draftStart,
			state.draftEnd,
		);
		const rawText =
			activeEditorSessionId === sessionId
				? inlineEditor.Text()
				: state.inlineDraft;
		const text = rawText.trim();
		if (!review || !span || !text || state.busy) return;
		state.busy = true;
		state.error = "";
		changed.Fire();
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const res = span.end
				? await Server.RpcAsync(
						RPC_ID,
						"commentRange",
						{
							sessionID: sessionId,
							reviewID: review.id,
							comment: {
								range: { start: span.start, end: span.end },
								text,
							},
						},
						options,
					)
				: await Server.RpcAsync(
						RPC_ID,
						"comment",
						{
							sessionID: sessionId,
							reviewID: review.id,
							comment: { anchor: span.start, text },
						},
						options,
					);
			state.busy = false;
			const reply = unwrapRpcOutput(res.json) as { error?: string } | undefined;
			if (!res.ok || reply?.error) {
				state.error = reply?.error ?? res.error ?? "Could not add comment.";
				Toast.Error("Developer Review", state.error);
				changed.Fire();
				return;
			}
			state.inlineDraft = "";
			if (activeEditorSessionId === sessionId) inlineEditor.SetText("");
			clearSelection(state);
			loadPending(sessionId, directory);
		});
	}

	function finishReview(sessionId: string, directory?: string) {
		const state = getState(sessionId);
		const review = state.review;
		if (!review || state.busy) return;
		const draft =
			activeEditorSessionId === sessionId
				? generalEditor.Text()
				: state.generalDraft;
		const hasDraft = draft.trim().length > 0;
		const willRequestChanges = review.comments.length > 0 || hasDraft;
		state.busy = true;
		state.error = "";
		changed.Fire();
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const res = hasDraft
				? await Server.RpcAsync(
						RPC_ID,
						"finishWithDraft",
						{
							sessionID: sessionId,
							reviewID: review.id,
							draft,
						},
						options,
					)
				: await Server.RpcAsync(
						RPC_ID,
						"finish",
						{
							sessionID: sessionId,
							reviewID: review.id,
						},
						options,
					);
			state.busy = false;
			const reply = unwrapRpcOutput(res.json) as { error?: string } | undefined;
			if (!res.ok || reply?.error) {
				state.error = reply?.error ?? res.error ?? "Could not complete review.";
				Toast.Error("Developer Review", state.error);
				changed.Fire();
				return;
			}
			Toast.Success(
				"Developer Review",
				willRequestChanges ? "Requested changes." : "Review accepted.",
			);
			applyReview(sessionId, state, null);
			changed.Fire();
		});
	}

	function finishAndCreatePR(sessionId: string, directory?: string) {
		const state = getState(sessionId);
		const review = state.review;
		if (!review || state.busy) return;
		state.busy = true;
		state.error = "";
		changed.Fire();
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				RPC_ID,
				"finishAndCreatePR",
				{
					sessionID: sessionId,
					reviewID: review.id,
				},
				options,
			);
			state.busy = false;
			const reply = unwrapRpcOutput(res.json) as { error?: string } | undefined;
			if (!res.ok || reply?.error) {
				state.error =
					reply?.error ?? res.error ?? "Could not approve and request PR.";
				Toast.Error("Developer Review", state.error);
				changed.Fire();
				return;
			}
			Toast.Success("Developer Review", "Approved — requested PR creation.");
			applyReview(sessionId, state, null);
			changed.Fire();
		});
	}

	Server.OnEvent("rpc.developer-review.changed").Connect((event) => {
		const data = event.data as { sessionID?: string } | undefined;
		const routed = Sessions.Routed();
		const targetId = data?.sessionID ?? routed?.id;
		if (targetId) loadPending(targetId, event.directory);
	});

	Server.OnEvent("message.part.updated").Connect((event) => {
		const data =
			event?.data && typeof event.data === "object"
				? (event.data as {
						part?: {
							type?: unknown;
							tool?: unknown;
							sessionID?: unknown;
							state?: {
								status?: unknown;
								metadata?: { reviewID?: unknown };
							};
						};
					})
				: undefined;
		const part = data?.part;
		if (part?.type !== "tool" || part.state?.status !== "running") {
			return;
		}
		const isReviewPart =
			part.tool === "developer_review" ||
			typeof part.state?.metadata?.reviewID === "string";
		if (!isReviewPart) return;
		const routed = Sessions.Routed();
		const targetId =
			typeof part.sessionID === "string" ? part.sessionID : routed?.id;
		if (!targetId) return;
		const state = getState(targetId);
		if (!state.review && !state.loading) {
			loadPending(targetId, event.directory);
		}
	});

	Sessions.RoutedChanged.Connect((session) => {
		recordSessionVisit(session);
		if (session) loadPending(session.id, session.directory);
		changed.Fire();
	});

	Server.Connected.Connect((connected) => {
		if (connected) {
			const routed = Sessions.Routed();
			if (routed) loadPending(routed.id, routed.directory);
		}
		changed.Fire();
	});

	ctx.AddCommand({
		id: "developer-review-open",
		title: "Developer Review: Open pending review",
		description: "Inspect the current session's frozen developer review",
		group: "Review",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return;
			const state = getState(routed.id);
			state.expandedReviewId = null;
			clearViewing(state);
			loadPending(routed.id, routed.directory);
			Layout.OpenPanel(PANEL_ID, { sessionId: routed.id });
		},
	});

	ctx.AddCommand({
		id: "toggle-maximize",
		title: "Workspace: Toggle Maximize View",
		description:
			"Maximize or restore the active Developer Review, Browser, or Terminal view",
		group: "Review",
		section: "navigation",
		bind: "mod+shift+m",
		editable: true,
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return false;
			const st = getState(routed.id);
			if (st.maximized || st.panelOverlay) {
				restoreMaximized(st);
				changed.Fire();
				return;
			}
			const focusedBrowser = Browser.Focused();
			if (focusedBrowser?.IsOpen()) {
				st.panelOverlay = { kind: "browser", tabId: focusedBrowser.Id };
				changed.Fire();
				return;
			}
			const hasReview = Boolean(st.review) || Boolean(st.viewingReview);
			if (hasReview && Layout.PanelState(PANEL_ID, routed.id) === "visible") {
				st.maximized = true;
				changed.Fire();
				return;
			}
			const selectedBrowser = Browser.Selected(routed.id);
			if (selectedBrowser?.IsOpen()) {
				st.panelOverlay = { kind: "browser", tabId: selectedBrowser.Id };
				changed.Fire();
				return;
			}
			const visibleTerminal = findVisibleTerminalForSession(routed.id);
			if (visibleTerminal) {
				const pty = Terminal.Attach(visibleTerminal.id);
				if (pty) {
					st.panelOverlay = {
						kind: "terminal",
						terminalId: visibleTerminal.id,
						title:
							visibleTerminal.title.trim() ||
							`Terminal ${visibleTerminal.number}`,
						pty,
					};
					changed.Fire();
					return;
				}
			}
			if (hasReview && st.expandedReviewId) {
				st.maximized = true;
				changed.Fire();
				return;
			}
			return false;
		},
	});

	ctx.AddCommand({
		id: "session-jump-back",
		title: "Workspace: Jump Back Session",
		description: "Jump to the previous visited session (vim Ctrl-O style)",
		group: "Navigation",
		section: "navigation",
		bind: "mod+o",
		editable: true,
		requiresSession: true,
		run: () => jumpSessionHistory(-1),
	});

	ctx.AddCommand({
		id: "session-jump-forward",
		title: "Workspace: Jump Forward Session",
		description: "Jump to the next visited session (vim Ctrl-I style)",
		group: "Navigation",
		section: "navigation",
		bind: "mod+shift+o",
		editable: true,
		requiresSession: true,
		run: () => jumpSessionHistory(1),
	});

	ctx.AddCommand({
		id: "close-active-view",
		title: "Workspace: Close Active View",
		description:
			"Close the currently active side panel, browser tab, or terminal (never closes the prompt)",
		group: "Navigation",
		section: "navigation",
		bind: "mod+w",
		editable: true,
		requiresSession: true,
		run: () => closeActiveView(),
	});

	ctx.AddCommand({
		id: "sidebar-tab-prev",
		title: "Workspace: Previous Sidebar Tab",
		description: "Switch to the previous tab in the sidebar",
		group: "Navigation",
		section: "navigation",
		bind: "mod+[",
		editable: true,
		requiresSession: true,
		run: () => stepSidebarTab(-1),
	});

	ctx.AddCommand({
		id: "sidebar-tab-next",
		title: "Workspace: Next Sidebar Tab",
		description: "Switch to the next tab in the sidebar",
		group: "Navigation",
		section: "navigation",
		bind: "mod+]",
		editable: true,
		requiresSession: true,
		run: () => stepSidebarTab(1),
	});

	ctx.AddCommand({
		id: "focus-prompt",
		title: "Workspace: Focus Prompt",
		description: "Restore any maximized view and focus the prompt composer",
		group: "Navigation",
		section: "navigation",
		bind: "mod+e",
		editable: true,
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (routed) {
				const st = states.get(routed.id);
				if (st && (st.maximized || st.panelOverlay)) {
					restoreMaximized(st);
					changed.Fire();
				}
			}
			Composer.Focus();
		},
	});

	function statusBadgeProps(status: ReviewStatus): {
		text: string;
		variant: "accent" | "success" | "warning" | "neutral";
	} {
		if (status === "accepted") return { text: "Accepted", variant: "success" };
		if (status === "changes_requested")
			return { text: "Changes Requested", variant: "warning" };
		if (status === "cancelled")
			return { text: "Cancelled", variant: "neutral" };
		return { text: "Pending Review", variant: "accent" };
	}

	function rowColors(kind: DiffRow["kind"], isSelected: boolean) {
		const fill: Color =
			kind === "hunk"
				? "surface-2"
				: isSelected
					? "accent-subtle"
					: kind === "add"
						? "status-success-bg"
						: kind === "del"
							? "status-danger-bg"
							: "bg-base";
		const color: Color =
			kind === "hunk"
				? "text-weak"
				: kind === "add"
					? "status-success"
					: kind === "del"
						? "status-danger-strong"
						: "text-base";
		return { fill, color };
	}

	function bindRowSelection(
		view: View,
		state: SessionReviewState,
		row: DiffRow,
		selectableList: readonly DiffRow[],
		selectableIdx: number,
	) {
		const rowAnchor = row.anchor;
		if (!rowAnchor) return {};
		return {
			onDrag: view.Handler((ev) => {
				if (ev.phase === "down") {
					state.dragging = true;
					state.dragMoved = false;
					state.dragOriginIndex = selectableIdx;
					state.dragHunk = row.hunk;
					state.draftStart = rowAnchor;
					state.draftEnd = undefined;
					state.draftHunk = row.hunk;
					changed.Fire();
					return;
				}
				if (ev.phase === "move" && state.dragging) {
					const dy = typeof ev.dy === "number" ? ev.dy : 0;
					const step = Math.round(dy / ROW_STEP_PX);
					if (step !== 0) {
						const targetIdx = Math.max(
							0,
							Math.min(selectableList.length - 1, state.dragOriginIndex + step),
						);
						const target = selectableList[targetIdx];
						if (target?.anchor && target.hunk === state.dragHunk) {
							const nextKey = anchorKey(target.anchor);
							const currentEndKey = state.draftEnd
								? anchorKey(state.draftEnd)
								: "";
							if (nextKey !== currentEndKey) {
								state.dragMoved = true;
								state.draftEnd =
									nextKey === anchorKey(rowAnchor) ? undefined : target.anchor;
								changed.Fire();
							}
						}
					}
					return;
				}
				if (ev.phase === "up") {
					state.dragging = false;
					if (ev.cancelled) {
						clearSelection(state);
					}
					changed.Fire();
				}
			}),
			onHover: view.Handler((ev) => {
				if (
					!state.dragging ||
					!ev.entered ||
					state.dragHunk !== row.hunk ||
					!state.draftStart
				) {
					return;
				}
				const nextKey = anchorKey(rowAnchor);
				const currentEndKey = state.draftEnd ? anchorKey(state.draftEnd) : "";
				if (nextKey !== currentEndKey) {
					state.dragMoved = true;
					state.draftEnd =
						nextKey === anchorKey(state.draftStart) ? undefined : rowAnchor;
					changed.Fire();
				}
			}),
			onPress: view.Handler((ev) => {
				if (state.dragMoved) {
					state.dragMoved = false;
					return;
				}
				if (
					state.draftStart &&
					state.draftStart.path === rowAnchor.path &&
					state.draftHunk === row.hunk &&
					anchorKey(state.draftStart) !== anchorKey(rowAnchor) &&
					(ev.shift || !state.draftEnd)
				) {
					state.draftEnd = rowAnchor;
				} else {
					state.draftStart = rowAnchor;
					state.draftEnd = undefined;
					state.draftHunk = row.hunk;
				}
				changed.Fire();
			}),
		};
	}

	function renderInlineNotesAndComposer(
		view: View,
		sessionId: string,
		directory: string | undefined,
		state: SessionReviewState,
		file: ParsedFile,
		rowsInBand: readonly DiffRow[],
		annotationsByKey: Map<string, ReviewAnnotation[]>,
		commentsByKey: Map<string, ReviewComment[]>,
		span: ReturnType<typeof resolveSelectionSpan>,
	): Array<() => UiNode> {
		const out: Array<() => UiNode> = [];
		const seen = new Set<string>();
		let showComposerHere = false;
		const focusedFeedbackKey =
			state.focusedRowPath === file.path && state.focusedKind === "feedback"
				? state.focusedAnchorKey
				: undefined;

		for (const row of rowsInBand) {
			const rowAnchor = row.anchor;
			if (!rowAnchor) continue;
			const key = anchorKey(rowAnchor);
			if (seen.has(key)) continue;
			seen.add(key);
			const highlightCard =
				focusedFeedbackKey !== undefined && key === focusedFeedbackKey;

			for (const ann of annotationsByKey.get(key) ?? []) {
				out.push(() =>
					ui.row({ w: "full", px: 10, py: 4 }, [
						ui.frame(
							{
								direction: "row",
								w: "full",
								px: 12,
								py: 8,
								gap: 8,
								align: "center",
								fill: highlightCard ? "accent-subtle" : "status-info-bg",
								border: highlightCard ? "accent" : "status-info",
								borderWidth: highlightCard ? 2 : 1,
								shadow: highlightCard ? "raised" : undefined,
								radius: 6,
							},
							[
								ui.icon("info", {
									size: 13,
									color: highlightCard ? "accent" : "status-info",
								}),
								ui.badge({ text: "Agent Note", variant: "accent" }),
								ui.text(ann.text, {
									size: 12,
									weight: "medium",
									color: "text-strong",
									grow: 1,
									minW: 0,
									wrap: true,
								}),
							],
						),
					]),
				);
			}
			for (const comment of commentsByKey.get(key) ?? []) {
				const label = isRangeNote(comment)
					? `Your Comment (${formatAnchor(comment.range.start)}–${formatAnchor(comment.range.end)})`
					: "Your Comment";
				out.push(() =>
					ui.row({ w: "full", px: 10, py: 4 }, [
						ui.frame(
							{
								direction: "row",
								w: "full",
								px: 12,
								py: 8,
								gap: 8,
								align: "center",
								fill: highlightCard ? "accent-subtle" : "status-warning-bg",
								border: highlightCard ? "accent" : "status-warning",
								borderWidth: highlightCard ? 2 : 1,
								shadow: highlightCard ? "raised" : undefined,
								radius: 6,
							},
							[
								ui.icon("review", {
									size: 13,
									color: highlightCard ? "accent" : "status-warning",
								}),
								ui.badge({ text: label, variant: "warning" }),
								ui.text(comment.text, {
									size: 12,
									weight: "medium",
									color: "text-strong",
									grow: 1,
									minW: 0,
									wrap: true,
								}),
							],
						),
					]),
				);
			}

			if (span && !state.dragging && row.index === span.maxIndex) {
				showComposerHere = true;
			}
		}

		if (showComposerHere && span) {
			const rangeLabel = span.end
				? `${formatAnchor(span.start)}–${formatAnchor(span.end)}`
				: formatAnchor(span.start);
			out.push(() =>
				ui.frame(
					{
						direction: "col",
						w: "full",
						pad: 12,
						gap: 8,
						fill: "surface-1",
						border: "border-strong",
						borderWidth: 1,
						radius: 6,
					},
					[
						ui.row({ w: "full", gap: 6, align: "center" }, [
							ui.text(`Comment on ${rangeLabel}`, {
								size: 12,
								weight: "semibold",
								color: "text-strong",
							}),
							ui.text(
								span.end
									? "(range selected)"
									: "· drag across lines or click another line for a range",
								{ size: 11, color: "text-weaker" },
							),
							ui.spacer(),
							ui.button({
								icon: "close",
								label: "Cancel",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									clearSelection(state);
									state.inlineDraft = "";
									inlineEditor.SetText("");
									changed.Fire();
								}),
							}),
						]),
						ui.field({
							editor: inlineEditor,
							placeholder: "Write feedback for this line or range…",
							multiline: true,
							minH: 56,
							w: "full",
						}),
						ui.row({ w: "full", justify: "end", gap: 6 }, [
							ui.button({
								text: "Add Comment",
								size: "small",
								variant: "primary",
								disabled: state.busy,
								onPress: view.Handler(() =>
									submitInlineComment(sessionId, file, directory),
								),
							}),
						]),
					],
				),
			);
		}

		return out;
	}

	function renderDiffFile(
		view: View,
		sessionId: string,
		directory: string | undefined,
		state: SessionReviewState,
		review: Review,
		file: ParsedFile,
		cached: CachedPatch,
		readOnly: boolean,
		placement: "panel" | "inline",
	): UiNode {
		const annotationsByKey = new Map<string, ReviewAnnotation[]>();
		for (const note of review.annotations) {
			if (note.anchor.path !== file.path) continue;
			const key = anchorKey(note.anchor);
			const list = annotationsByKey.get(key) ?? [];
			list.push(note);
			annotationsByKey.set(key, list);
		}
		const commentsByKey = new Map<string, ReviewComment[]>();
		for (const note of review.comments) {
			const target = isRangeNote(note) ? note.range.end : note.anchor;
			if (!target || target.path !== file.path) continue;
			const key = anchorKey(target);
			const list = commentsByKey.get(key) ?? [];
			list.push(note);
			commentsByKey.set(key, list);
		}

		const fileRows = rowsForCachedPatch(file.path, cached);
		const span = readOnly
			? null
			: resolveSelectionSpan(fileRows, state.draftStart, state.draftEnd);
		const isRowSelected = (row: DiffRow) =>
			Boolean(
				span &&
					row.anchor &&
					row.index >= span.minIndex &&
					row.index <= span.maxIndex,
			);
		let focusedIdx: number | undefined;
		if (state.focusedRowPath === file.path) {
			if (state.focusedKind === "feedback" && state.focusedAnchorKey) {
				focusedIdx = fileRows.find(
					(row) =>
						row.anchor && anchorKey(row.anchor) === state.focusedAnchorKey,
				)?.index;
			} else {
				focusedIdx = state.focusedRowIndex;
			}
		}
		const focusedHunk =
			focusedIdx !== undefined && state.focusedKind === "hunk"
				? fileRows.find((row) => row.index === focusedIdx)?.hunk
				: undefined;

		const rawItems: Array<{
			key: string;
			render: () => UiNode;
			inFocusedHunk: boolean;
			inFocusedFeedback: boolean;
		}> = [];
		let targetBottomIdx: number | undefined;
		const pushItem = (
			key: string,
			render: () => UiNode,
			opts?: {
				inFocusedHunk?: boolean;
				inFocusedFeedback?: boolean;
				scrollHere?: boolean;
			},
		) => {
			const idx = rawItems.length;
			if (state.focusedKind === "hunk" && opts?.inFocusedHunk) {
				targetBottomIdx = idx;
			} else if (
				state.focusedKind === "feedback" &&
				(opts?.inFocusedFeedback || opts?.scrollHere)
			) {
				targetBottomIdx = idx;
			} else if (opts?.scrollHere) {
				targetBottomIdx = idx;
			}
			rawItems.push({
				key,
				render,
				inFocusedHunk: Boolean(opts?.inFocusedHunk),
				inFocusedFeedback: Boolean(opts?.inFocusedFeedback),
			});
		};

		if (state.viewMode === "split") {
			const splitRows = buildSplitRows(fileRows);
			const leftSelectable: DiffRow[] = [];
			const rightSelectable: DiffRow[] = [];
			const leftIndexMap = new Map<number, number>();
			const rightIndexMap = new Map<number, number>();
			for (const entry of splitRows) {
				if (entry.left?.anchor) {
					leftIndexMap.set(entry.left.index, leftSelectable.length);
					leftSelectable.push(entry.left);
				}
				if (entry.right?.anchor) {
					rightIndexMap.set(entry.right.index, rightSelectable.length);
					rightSelectable.push(entry.right);
				}
			}

			for (let sIdx = 0; sIdx < splitRows.length; sIdx++) {
				const entry = splitRows[sIdx];
				if (!entry) continue;
				if (entry.banner) {
					if (entry.banner.kind === "meta") continue;
					const banner = entry.banner;
					const isFocusedRow =
						focusedIdx !== undefined && banner.index === focusedIdx;
					const inFocusedHunk =
						focusedHunk !== undefined && banner.hunk === focusedHunk;
					pushItem(
						`sb-${banner.index}`,
						() =>
							ui.row(
								{
									w: "full",
									px: 10,
									py: 3,
									fill: inFocusedHunk ? "accent-subtle" : "surface-2",
								},
								[
									ui.text(banner.text, {
										size: 11,
										mono: true,
										color: inFocusedHunk ? "text-strong" : "text-weak",
										wrap: true,
									}),
								],
							),
						{
							inFocusedHunk,
							scrollHere: isFocusedRow && state.focusedKind === "hunk",
						},
					);
					continue;
				}

				const renderHalf = (
					row: DiffRow | undefined,
					side: "old" | "new",
				): UiNode => {
					if (!row) {
						return ui.row({
							grow: 1,
							minW: 0,
							px: 8,
							py: 2,
							fill: "bg-weak",
						});
					}
					const { fill, color } = rowColors(row.kind, isRowSelected(row));
					const lineNum =
						side === "old" ? row.anchor?.oldLine : row.anchor?.newLine;
					const list = side === "old" ? leftSelectable : rightSelectable;
					const idx =
						(side === "old"
							? leftIndexMap.get(row.index)
							: rightIndexMap.get(row.index)) ?? -1;
					const handlers = readOnly
						? {}
						: bindRowSelection(view, state, row, list, idx);
					return ui.row(
						{
							grow: 1,
							minW: 0,
							px: 8,
							py: 2,
							gap: 8,
							align: "center",
							fill,
							...handlers,
						},
						[
							ui.text(
								lineNum !== undefined
									? String(lineNum).padStart(4, " ")
									: "    ",
								{ size: 11, mono: true, tabular: true, color: "text-weaker" },
							),
							ui.text(row.text, {
								size: 12,
								mono: true,
								color,
								grow: 1,
								minW: 0,
								wrap: true,
							}),
						],
					);
				};

				const leftRow = entry.left;
				const rightRow = entry.right;
				const isFocusedRow =
					focusedIdx !== undefined &&
					(leftRow?.index === focusedIdx || rightRow?.index === focusedIdx);
				const rowHunk = leftRow?.hunk ?? rightRow?.hunk;
				const inFocusedHunk =
					focusedHunk !== undefined && rowHunk === focusedHunk;
				pushItem(
					`sp-${sIdx}`,
					() =>
						ui.row({ w: "full", gap: 1, fill: "border-weak" }, [
							renderHalf(leftRow, "old"),
							renderHalf(rightRow, "new"),
						]),
					{
						inFocusedHunk,
						inFocusedFeedback: isFocusedRow && state.focusedKind === "feedback",
						scrollHere: isFocusedRow && state.focusedKind === "hunk",
					},
				);

				const bandRows: DiffRow[] = [];
				if (leftRow) bandRows.push(leftRow);
				if (rightRow && rightRow !== leftRow) {
					bandRows.push(rightRow);
				}
				if (bandRows.length > 0) {
					const extras = renderInlineNotesAndComposer(
						view,
						sessionId,
						directory,
						state,
						file,
						bandRows,
						annotationsByKey,
						commentsByKey,
						span,
					);
					for (let eIdx = 0; eIdx < extras.length; eIdx++) {
						const renderExtra = extras[eIdx];
						if (renderExtra) {
							pushItem(`sn-${sIdx}-${eIdx}`, renderExtra, {
								inFocusedHunk,
								inFocusedFeedback:
									isFocusedRow && state.focusedKind === "feedback",
								scrollHere: isFocusedRow && state.focusedKind === "feedback",
							});
						}
					}
				}
			}
		} else {
			const selectableRows = fileRows.filter((row) => Boolean(row.anchor));
			const selectableIdxMap = new Map<number, number>();
			selectableRows.forEach((row, idx) => {
				selectableIdxMap.set(row.index, idx);
			});

			for (const row of fileRows) {
				if (row.kind === "meta") continue;
				const rowAnchor = row.anchor;
				const idx = selectableIdxMap.get(row.index) ?? -1;
				const isFocusedRow =
					focusedIdx !== undefined && row.index === focusedIdx;
				const inFocusedHunk =
					focusedHunk !== undefined && row.hunk === focusedHunk;
				pushItem(
					`ur-${row.index}`,
					() => {
						const baseColors = rowColors(row.kind, isRowSelected(row));
						const fill: Color =
							row.kind === "hunk" && inFocusedHunk
								? "accent-subtle"
								: baseColors.fill;
						const color: Color =
							row.kind === "hunk" && inFocusedHunk
								? "text-strong"
								: baseColors.color;
						const handlers = readOnly
							? {}
							: bindRowSelection(view, state, row, selectableRows, idx);
						return ui.row(
							{
								w: "full",
								px: 8,
								py: 2,
								gap: 8,
								align: "center",
								fill,
								...handlers,
							},
							[
								ui.text(
									rowAnchor?.oldLine !== undefined
										? String(rowAnchor.oldLine).padStart(4, " ")
										: "    ",
									{ size: 11, mono: true, tabular: true, color: "text-weaker" },
								),
								ui.text(
									rowAnchor?.newLine !== undefined
										? String(rowAnchor.newLine).padStart(4, " ")
										: "    ",
									{ size: 11, mono: true, tabular: true, color: "text-weaker" },
								),
								ui.text(row.text, {
									size: 12,
									mono: true,
									color,
									grow: 1,
									minW: 0,
									wrap: true,
								}),
							],
						);
					},
					{
						inFocusedHunk,
						inFocusedFeedback: isFocusedRow && state.focusedKind === "feedback",
						scrollHere: isFocusedRow && state.focusedKind === "hunk",
					},
				);

				if (rowAnchor) {
					const extras = renderInlineNotesAndComposer(
						view,
						sessionId,
						directory,
						state,
						file,
						[row],
						annotationsByKey,
						commentsByKey,
						span,
					);
					for (let eIdx = 0; eIdx < extras.length; eIdx++) {
						const renderExtra = extras[eIdx];
						if (renderExtra) {
							pushItem(`un-${row.index}-${eIdx}`, renderExtra, {
								inFocusedHunk,
								inFocusedFeedback:
									isFocusedRow && state.focusedKind === "feedback",
								scrollHere: isFocusedRow && state.focusedKind === "feedback",
							});
						}
					}
				}
			}
		}

		const items = rawItems.map((item, i) => {
			if (item.inFocusedHunk) {
				const prevIn = rawItems[i - 1]?.inFocusedHunk ?? false;
				const nextIn = rawItems[i + 1]?.inFocusedHunk ?? false;
				const top = prevIn ? 0 : 2;
				const bottom = nextIn ? 0 : 2;
				return {
					key: item.key,
					render: () =>
						ui.frame(
							{
								direction: "col",
								w: "full",
								border: "accent",
								borderSides: [top, 2, bottom, 2],
							},
							[item.render()],
						),
				};
			}
			if (item.inFocusedFeedback) {
				const prevIn = rawItems[i - 1]?.inFocusedFeedback ?? false;
				const nextIn = rawItems[i + 1]?.inFocusedFeedback ?? false;
				const top = prevIn ? 0 : 2;
				const bottom = nextIn ? 0 : 2;
				return {
					key: item.key,
					render: () =>
						ui.frame(
							{
								direction: "col",
								w: "full",
								border: "accent",
								borderSides: [top, 2, bottom, 2],
							},
							[item.render()],
						),
				};
			}
			return { key: item.key, render: item.render };
		});

		items.push({
			key: "__bottom-pad__",
			render: () => ui.row({ w: "full", h: 12 }),
		});

		const isFocusedFile =
			state.focusedRowPath === file.path && targetBottomIdx !== undefined;
		const scrollToIndex =
			state.focusedRowPath === file.path && targetBottomIdx !== undefined
				? Math.min(items.length - 1, targetBottomIdx + 1)
				: undefined;

		return ui.virtualList({
			key: `${placement}:${review.id}:${file.path}:${state.viewMode}:${isFocusedFile ? state.focusToken : 0}`,
			w: "full",
			grow: 1,
			minH: 0,
			count: items.length,
			estimatedRowHeight: 24,
			version: `${review.id}:${file.path}:${state.viewMode}:${review.comments.length}:${review.annotations.length}:${state.focusedRowPath}:${state.focusedRowIndex ?? ""}:${state.focusedKind ?? ""}:${state.focusToken}:${span ? `${span.minIndex}-${span.maxIndex}` : ""}:${state.dragging}:${inlineEditor.Version()}:${changed.Version()}`,
			scrollToIndex,
			rowKey: (idx) => items[idx]?.key ?? String(idx),
			renderRow: (idx) => items[idx]?.render() ?? ui.row({}),
		});
	}

	function renderReviewWorkspace(
		view: View,
		opts: {
			sessionId: string;
			directory?: string;
			state: SessionReviewState;
			review: Review;
			parsedFiles: ParsedFile[];
			readOnly: boolean;
			placement: "panel" | "inline";
			narrow: boolean;
		},
	): UiNode {
		const {
			sessionId,
			directory,
			state,
			review,
			parsedFiles,
			readOnly,
			placement,
			narrow,
		} = opts;
		const generalText = generalEditor.Text();
		const counts = fileFeedbackCounts(review);
		const totalAdd = parsedFiles.reduce((sum, file) => sum + file.additions, 0);
		const totalDel = parsedFiles.reduce((sum, file) => sum + file.deletions, 0);
		const generalComments = review.comments.filter(
			(comment) => !isRangeNote(comment) && !comment.anchor,
		);
		const willRequestChanges =
			review.comments.length > 0 || generalText.trim().length > 0;
		const filteredFiles = filterReviewFiles(
			parsedFiles,
			counts,
			state.fileFilter,
		);
		const selected = state.selectedFile
			? (filteredFiles.find((file) => file.path === state.selectedFile) ??
				parsedFiles.find((file) => file.path === state.selectedFile))
			: undefined;
		const treeEntries = buildFileTree(filteredFiles, state.collapsedDirs);
		const canExpandInline = !readOnly || hasTranscriptCard(state, review.id);

		const renderTreeEntry = (idx: number): UiNode => {
			const entry = treeEntries[idx];
			if (!entry) return ui.row({ w: "full", h: 24 });
			if (entry.kind === "folder") {
				return ui.frame(
					{
						direction: "row",
						w: "full",
						pl: 6 + entry.depth * 14,
						pr: 6,
						py: 4,
						gap: 5,
						align: "center",
						radius: 4,
						hover: "surface-hover",
						help: entry.id,
						onPress: view.Handler(() => {
							if (state.collapsedDirs.has(entry.id)) {
								state.collapsedDirs.delete(entry.id);
							} else {
								state.collapsedDirs.add(entry.id);
							}
							changed.Fire();
						}),
					},
					[
						ui.text(entry.collapsed ? "▸" : "▾", {
							size: 11,
							color: "text-weaker",
						}),
						ui.text(entry.name, {
							size: 12,
							weight: "medium",
							color: "text-weak",
							truncate: true,
							grow: 1,
							minW: 0,
						}),
					],
				);
			}

			const file = entry.file;
			const active = file.path === selected?.path;
			const fc = counts.get(file.path);
			const markerColor: Color =
				file.indicator === "A"
					? "status-success"
					: file.indicator === "D"
						? "status-danger"
						: "status-warning";
			return ui.frame(
				{
					direction: "row",
					w: "full",
					pl: 8 + entry.depth * 14,
					pr: 8,
					py: 4,
					gap: 6,
					align: "center",
					radius: 4,
					fill: active ? "surface-selected" : undefined,
					hover: active ? undefined : "surface-hover",
					help: file.path,
					onPress: view.Handler(() => {
						selectFile(sessionId, review.id, file.path, directory);
					}),
				},
				[
					ui.text(file.indicator, {
						size: 11,
						mono: true,
						weight: "semibold",
						color: markerColor,
					}),
					ui.text(entry.name, {
						size: 12,
						weight: active ? "semibold" : "regular",
						color: active ? "text-strong" : "text-base",
						truncate: true,
						grow: 1,
						minW: 0,
					}),
					fc && fc.agent > 0
						? ui.text(`A${fc.agent}`, {
								size: 10,
								mono: true,
								color: "status-info",
							})
						: null,
					fc && fc.developer > 0
						? ui.text(`C${fc.developer}`, {
								size: 10,
								mono: true,
								color: "accent",
							})
						: null,
					file.additions > 0
						? ui.text(`+${file.additions}`, {
								size: 11,
								mono: true,
								tabular: true,
								color: "status-success",
							})
						: null,
					file.deletions > 0
						? ui.text(`-${file.deletions}`, {
								size: 11,
								mono: true,
								tabular: true,
								color: "status-danger",
							})
						: null,
				],
			);
		};

		const fileTreePane = ui.col(
			{
				w: "full",
				h: "full",
				minW: 0,
				minH: 0,
				fill: "bg-weak",
			},
			[
				ui.frame(
					{
						direction: "row",
						w: "full",
						px: 8,
						py: 6,
						border: "border-weak",
						borderSides: [0, 0, 1, 0],
					},
					[
						ui.frame(
							{
								direction: "row",
								w: "full",
								pad: 2,
								gap: 2,
								fill: "surface-1",
								border: "border-weak",
								borderWidth: 1,
								radius: 6,
							},
							(
								[
									{ id: "all", label: "All" },
									{ id: "highlighted", label: "Highlighted" },
									{ id: "commented", label: "Comments" },
								] as const
							).map((item) => {
								const active = state.fileFilter === item.id;
								return ui.frame(
									{
										direction: "row",
										grow: 1,
										minW: 0,
										py: 4,
										px: 6,
										justify: "center",
										align: "center",
										radius: 4,
										fill: active ? "surface-selected" : undefined,
										hover: active ? undefined : "surface-hover",
										onPress: view.Handler(() => {
											state.fileFilter = item.id;
											changed.Fire();
										}),
									},
									[
										ui.text(item.label, {
											size: 11,
											weight: active ? "semibold" : "medium",
											color: active ? "text-strong" : "text-weak",
											truncate: true,
										}),
									],
								);
							}),
						),
					],
				),
				treeEntries.length === 0
					? ui.col(
							{
								w: "full",
								grow: 1,
								minH: 0,
								pad: 16,
								align: "center",
								justify: "center",
							},
							[
								ui.text("No files match this filter.", {
									size: 12,
									color: "text-weaker",
								}),
							],
						)
					: ui.col(
							{
								w: "full",
								grow: 1,
								minH: 0,
								px: 6,
								py: 6,
							},
							[
								ui.virtualList({
									key: `${placement}:tree:${review.id}:${state.fileFilter}`,
									w: "full",
									grow: 1,
									minH: 0,
									count: treeEntries.length,
									estimatedRowHeight: 26,
									version: `${review.id}:${state.fileFilter}:${state.selectedFile}:${state.collapsedDirs.size}:${review.comments.length}:${review.annotations.length}:${changed.Version()}`,
									rowKey: (idx) => treeEntries[idx]?.id ?? String(idx),
									renderRow: renderTreeEntry,
								}),
							],
						),
			],
		);

		const navFiles = filteredFiles.length > 0 ? filteredFiles : parsedFiles;
		const hunkTargets = collectHunkTargets(navFiles);
		const feedbackTargets = collectFeedbackTargets(navFiles, review);
		const activeHunkIdx =
			state.focusedKind === "hunk" && state.focusedRowIndex !== undefined
				? hunkTargets.findIndex(
						(t) =>
							t.path === state.focusedRowPath &&
							t.rowIndex === state.focusedRowIndex,
					)
				: -1;
		const activeFeedbackIdx =
			state.focusedKind === "feedback" && state.focusedAnchorKey
				? feedbackTargets.findIndex(
						(t) =>
							t.path === state.focusedRowPath &&
							t.key === state.focusedAnchorKey,
					)
				: -1;

		let selectedDiffNode: UiNode | null = null;
		if (selected && !state.changesCollapsed) {
			const pKey = patchKey(review.id, selected.path);
			const cached = touchPatchCache(pKey);
			const loadingPatch = patchInFlight.has(pKey);
			const patchErr = patchErrors.get(pKey);
			if (!cached && !loadingPatch && !patchErr) {
				loadFilePatch(sessionId, review.id, selected.path, directory);
			}
			if (patchErr) {
				selectedDiffNode = ui.col(
					{
						w: "full",
						grow: 1,
						minH: 0,
						pad: 20,
						gap: 8,
						align: "center",
						justify: "center",
					},
					[
						ui.text(patchErr, { size: 12, color: "status-danger" }),
						ui.button({
							text: "Retry",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => {
								patchErrors.delete(pKey);
								loadFilePatch(sessionId, review.id, selected.path, directory);
								changed.Fire();
							}),
						}),
					],
				);
			} else if (!cached) {
				selectedDiffNode = ui.col(
					{
						w: "full",
						grow: 1,
						minH: 0,
						pad: 20,
						gap: 8,
						align: "center",
						justify: "center",
					},
					[
						ui.loader({ size: 16 }),
						ui.text(`Loading diff for ${selected.path}…`, {
							size: 12,
							color: "text-weak",
						}),
					],
				);
			} else if (
				cached.patch.length > LARGE_PATCH_BYTES &&
				!expandedLargePatches.has(pKey)
			) {
				const sizeKb = Math.round(cached.patch.length / 1024);
				selectedDiffNode = ui.col(
					{
						w: "full",
						grow: 1,
						minH: 0,
						pad: 24,
						gap: 10,
						align: "center",
						justify: "center",
					},
					[
						ui.text(
							`Large diff (${sizeKb} KB, +${selected.additions} -${selected.deletions})`,
							{ size: 13, weight: "semibold", color: "text-strong" },
						),
						ui.text(
							"Hidden by default so large generated or lockfile diffs keep the UI responsive.",
							{ size: 12, color: "text-weak" },
						),
						ui.button({
							text: "Load full diff",
							size: "small",
							variant: "primary",
							onPress: view.Handler(() => {
								expandedLargePatches.add(pKey);
								changed.Fire();
							}),
						}),
					],
				);
			} else {
				selectedDiffNode = renderDiffFile(
					view,
					sessionId,
					directory,
					state,
					review,
					selected,
					cached,
					readOnly,
					placement,
				);
			}
		}

		const diffPane = ui.col(
			{
				w: "full",
				h: "full",
				minW: 0,
				minH: 0,
				fill: "bg-base",
			},
			selected
				? [
						ui.frame(
							{
								direction: "row",
								w: "full",
								px: 12,
								py: 7,
								gap: 8,
								align: "center",
								fill: "surface-1",
								border: "border-weak",
								borderSides: [0, 0, 1, 0],
							},
							[
								ui.text(selected.path, {
									size: 12,
									mono: true,
									weight: "medium",
									color: "text-strong",
									truncate: true,
									grow: 1,
									minW: 0,
									help: selected.path,
								}),
								ui.frame(
									{
										direction: "row",
										align: "center",
										gap: 2,
										pl: 8,
										pr: 4,
										py: 1,
										fill: "bg-weak",
										border: "border-weak",
										borderWidth: 1,
										radius: 6,
									},
									[
										ui.icon("code-lines", { size: 12, color: "text-weak" }),
										ui.text(
											hunkTargets.length > 0
												? activeHunkIdx >= 0
													? `${activeHunkIdx + 1}/${hunkTargets.length}`
													: `${hunkTargets.length}`
												: "0",
											{
												size: 11,
												mono: true,
												tabular: true,
												color: "text-weak",
											},
										),
										ui.button({
											text: "↑",
											size: "small",
											variant: "ghost",
											disabled: hunkTargets.length === 0,
											help: "Previous change hunk",
											onPress: view.Handler(() => {
												const next = stepNavTarget(
													hunkTargets,
													selected.path,
													state.focusedRowPath === selected.path
														? state.focusedRowIndex
														: undefined,
													-1,
												);
												if (next) {
													jumpToHunkTarget(
														sessionId,
														review.id,
														state,
														next.target,
														directory,
													);
												}
											}),
										}),
										ui.button({
											text: "↓",
											size: "small",
											variant: "ghost",
											disabled: hunkTargets.length === 0,
											help: "Next change hunk",
											onPress: view.Handler(() => {
												const next = stepNavTarget(
													hunkTargets,
													selected.path,
													state.focusedRowPath === selected.path
														? state.focusedRowIndex
														: undefined,
													1,
												);
												if (next) {
													jumpToHunkTarget(
														sessionId,
														review.id,
														state,
														next.target,
														directory,
													);
												}
											}),
										}),
									],
								),
								ui.frame(
									{
										direction: "row",
										align: "center",
										gap: 2,
										pl: 8,
										pr: 4,
										py: 1,
										fill: "bg-weak",
										border: "border-weak",
										borderWidth: 1,
										radius: 6,
									},
									[
										ui.icon("comment", { size: 12, color: "status-info" }),
										ui.text(
											feedbackTargets.length > 0
												? activeFeedbackIdx >= 0
													? `${activeFeedbackIdx + 1}/${feedbackTargets.length}`
													: `${feedbackTargets.length}`
												: "0",
											{
												size: 11,
												mono: true,
												tabular: true,
												color: "text-weak",
											},
										),
										ui.button({
											text: "↑",
											size: "small",
											variant: "ghost",
											disabled: feedbackTargets.length === 0,
											help: "Previous comment or agent note",
											onPress: view.Handler(() => {
												const next = stepFeedbackTarget(
													feedbackTargets,
													selected.path,
													state.focusedRowPath === selected.path
														? state.focusedAnchorKey
														: undefined,
													-1,
												);
												if (next) {
													jumpToFeedbackTarget(
														sessionId,
														review.id,
														state,
														next.target,
														directory,
													);
												}
											}),
										}),
										ui.button({
											text: "↓",
											size: "small",
											variant: "ghost",
											disabled: feedbackTargets.length === 0,
											help: "Next comment or agent note",
											onPress: view.Handler(() => {
												const next = stepFeedbackTarget(
													feedbackTargets,
													selected.path,
													state.focusedRowPath === selected.path
														? state.focusedAnchorKey
														: undefined,
													1,
												);
												if (next) {
													jumpToFeedbackTarget(
														sessionId,
														review.id,
														state,
														next.target,
														directory,
													);
												}
											}),
										}),
									],
								),
								ui.segmented({
									value: state.viewMode,
									items: [
										{ id: "unified", label: "Unified" },
										{ id: "split", label: "Split" },
									],
									onChange: view.Handler((ev) => {
										state.viewMode = ev.value === "split" ? "split" : "unified";
										changed.Fire();
									}),
								}),
							],
						),
						selectedDiffNode,
					]
				: [
						ui.col(
							{
								w: "full",
								grow: 1,
								gap: 10,
								pad: 24,
								align: "center",
								justify: "center",
							},
							[
								ui.text("Select a file from the tree to inspect its diff.", {
									size: 13,
									weight: "medium",
									color: "text-base",
								}),
								ui.text(
									`${parsedFiles.length} ${parsedFiles.length === 1 ? "file" : "files"} (+${totalAdd} -${totalDel}) — diffs load on demand when a file is opened.`,
									{
										size: 12,
										color: "text-weaker",
									},
								),
								ui.row({ gap: 8, align: "center" }, [
									feedbackTargets[0]
										? ui.button({
												text: "Jump to first highlight",
												size: "small",
												variant: "primary",
												onPress: view.Handler(() => {
													const first = feedbackTargets[0];
													if (first) {
														jumpToFeedbackTarget(
															sessionId,
															review.id,
															state,
															first,
															directory,
														);
													}
												}),
											})
										: null,
									navFiles[0]
										? ui.button({
												text: "Open first file",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() => {
													const first = navFiles[0];
													if (first) {
														selectFile(
															sessionId,
															review.id,
															first.path,
															directory,
														);
													}
												}),
											})
										: null,
								]),
							],
						),
					],
		);

		const quickDecisionButtons = ui.row({ gap: 6, align: "center" }, [
			!willRequestChanges
				? ui.button({
						text: "Create PR",
						size: "small",
						variant: "outline",
						disabled: state.busy,
						onPress: view.Handler(() =>
							finishAndCreatePR(sessionId, directory),
						),
					})
				: null,
			ui.button({
				text: willRequestChanges ? "Request Changes" : "Accept",
				size: "small",
				variant: willRequestChanges ? "danger" : "primary",
				disabled: state.busy,
				onPress: view.Handler(() => finishReview(sessionId, directory)),
			}),
		]);

		const overviewHeaderRow =
			placement === "panel"
				? ui.row({ w: "full", gap: 8, align: "center" }, [
						ui.frame(
							{
								direction: "row",
								px: 6,
								py: 3,
								gap: 6,
								align: "center",
								radius: 4,
								hover: "surface-hover",
								onPress: view.Handler(() => {
									state.generalCollapsed = !state.generalCollapsed;
									changed.Fire();
								}),
							},
							[
								ui.text(state.generalCollapsed ? "▸" : "▾", {
									size: 12,
									color: "text-weak",
								}),
								ui.text("Developer Review", {
									size: 13,
									weight: "semibold",
									color: "text-strong",
								}),
							],
						),
						ui.badge({ text: review.scope, variant: "accent" }),
						ui.row({ gap: 6, align: "center" }, [
							totalAdd > 0
								? ui.text(`+${totalAdd}`, {
										size: 11,
										mono: true,
										tabular: true,
										color: "status-success",
									})
								: null,
							totalDel > 0
								? ui.text(`-${totalDel}`, {
										size: 11,
										mono: true,
										tabular: true,
										color: "status-danger",
									})
								: null,
						]),
						ui.spacer(),
						ui.iconButton({
							icon: state.maximized ? "collapse" : "outline-maximize",
							label: state.maximized
								? "Restore review panel (⇧⌘M)"
								: "Maximize review panel (⇧⌘M)",
							help: state.maximized
								? "Restore review panel width (⇧⌘M)"
								: "Maximize review panel (⇧⌘M)",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => {
								toggleMaximized(state);
							}),
						}),
						canExpandInline
							? ui.iconButton({
									icon: "speech-bubble",
									label: "In Transcript",
									help: "Open review inline in the transcript",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() => {
										expandInlineReview(sessionId, review.id, directory);
									}),
								})
							: null,
						readOnly
							? ui.row({ gap: 6, align: "center" }, [
									ui.badge(statusBadgeProps(review.status ?? "accepted")),
									ui.button({
										text: state.review ? "Back to Live" : "Close",
										size: "small",
										variant: "ghost",
										onPress: view.Handler(() => {
											clearViewing(state);
											if (!state.review) restoreMaximized(state);
											state.selectedFile = "";
											clearSelection(state);
											changed.Fire();
										}),
									}),
								])
							: state.generalCollapsed
								? quickDecisionButtons
								: null,
					])
				: ui.row({ w: "full", gap: 8, align: "center" }, [
						ui.frame(
							{
								direction: "row",
								px: 6,
								py: 3,
								gap: 6,
								align: "center",
								radius: 4,
								hover: "surface-hover",
								onPress: view.Handler(() => {
									state.generalCollapsed = !state.generalCollapsed;
									changed.Fire();
								}),
							},
							[
								ui.text(state.generalCollapsed ? "▸" : "▾", {
									size: 12,
									color: "text-weak",
								}),
								ui.text("Overview", {
									size: 12,
									weight: "semibold",
									color: "text-strong",
								}),
							],
						),
						ui.badge({ text: review.scope, variant: "accent" }),
						ui.spacer(),
						ui.iconButton({
							icon: "outline-maximize",
							label: "Maximize review (⇧⌘M)",
							help: "Maximize review (⇧⌘M)",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => {
								toggleMaximized(state);
							}),
						}),
						!readOnly && state.generalCollapsed ? quickDecisionButtons : null,
					]);

		const splitPane =
			placement === "panel"
				? ui.splitPane(
						{
							w: "full",
							h: "full",
							grow: 1,
							minH: 0,
							dir: narrow ? "vertical" : "horizontal",
							size: narrow ? state.narrowTreeHeight : state.treeWidth,
							minSize: narrow ? 120 : 180,
							maxSize: narrow ? 360 : 560,
							onResize: view.Handler((ev) => {
								if (typeof ev.size === "number") {
									if (narrow) state.narrowTreeHeight = ev.size;
									else state.treeWidth = ev.size;
									changed.Fire();
								}
							}),
						},
						[fileTreePane, diffPane],
					)
				: ui.splitPane(
						{
							w: "full",
							h: state.generalCollapsed ? 460 : "full",
							grow: state.generalCollapsed ? undefined : 1,
							minH: state.generalCollapsed ? 320 : 180,
							dir: "horizontal",
							size: Math.min(state.treeWidth, 420),
							minSize: 180,
							maxSize: 420,
							onResize: view.Handler((ev) => {
								if (typeof ev.size === "number") {
									state.treeWidth = ev.size;
									changed.Fire();
								}
							}),
						},
						[fileTreePane, diffPane],
					);

		const changesHeaderBar = ui.frame(
			{
				direction: "row",
				w: "full",
				px: placement === "panel" ? 16 : 12,
				py: 6,
				gap: 8,
				align: "center",
				fill: "surface-1",
				border: "border-weak",
				borderSides: state.changesCollapsed ? [1, 0, 0, 0] : [0, 0, 1, 0],
			},
			[
				ui.frame(
					{
						direction: "row",
						px: 6,
						py: 2,
						gap: 6,
						align: "center",
						radius: 4,
						hover: "surface-hover",
						onPress: view.Handler(() => {
							state.changesCollapsed = !state.changesCollapsed;
							changed.Fire();
						}),
					},
					[
						ui.text(state.changesCollapsed ? "▸" : "▾", {
							size: 12,
							color: "text-weak",
						}),
						ui.text("Changes", {
							size: 12,
							weight: "semibold",
							color: "text-strong",
						}),
					],
				),
				ui.badge({
					text: `${parsedFiles.length} ${parsedFiles.length === 1 ? "file" : "files"}`,
					variant: "neutral",
				}),
				ui.row({ gap: 6, align: "center" }, [
					totalAdd > 0
						? ui.text(`+${totalAdd}`, {
								size: 11,
								mono: true,
								tabular: true,
								color: "status-success",
							})
						: null,
					totalDel > 0
						? ui.text(`-${totalDel}`, {
								size: 11,
								mono: true,
								tabular: true,
								color: "status-danger",
							})
						: null,
				]),
				ui.spacer(),
			],
		);

		const changesPane = state.changesCollapsed
			? changesHeaderBar
			: ui.col(
					{
						w: "full",
						h:
							placement === "panel" || !state.generalCollapsed
								? "full"
								: undefined,
						grow:
							placement === "panel" || !state.generalCollapsed ? 1 : undefined,
						minH: 0,
					},
					[changesHeaderBar, splitPane],
				);

		if (state.generalCollapsed) {
			return ui.col(
				placement === "panel"
					? { w: "full", h: "full", fill: "bg-base" }
					: { w: "full", fill: "bg-base" },
				[
					ui.frame(
						{
							direction: "col",
							w: "full",
							px: placement === "panel" ? 20 : 14,
							py: placement === "panel" ? 12 : 10,
							gap: 10,
							fill: "surface-1",
							border: "border-weak",
							borderSides: [0, 0, 1, 0],
						},
						[
							overviewHeaderRow,
							state.error
								? ui.text(state.error, {
										size: 12,
										color: "status-danger",
									})
								: null,
						],
					),
					changesPane,
				],
			);
		}

		const overviewPane = ui.frame(
			{
				direction: "col",
				w: "full",
				h: "full",
				grow: state.changesCollapsed ? 1 : undefined,
				minH: 0,
				px: placement === "panel" ? 20 : 14,
				py: placement === "panel" ? 12 : 10,
				gap: 10,
				fill: "surface-1",
				border: "border-weak",
				borderSides: [0, 0, 1, 0],
			},
			[
				overviewHeaderRow,
				state.error
					? ui.text(state.error, {
							size: 12,
							color: "status-danger",
						})
					: null,
				ui.col(
					{ w: "full", grow: 1, minH: 0, scrollY: true, px: 6, gap: 10, py: 2 },
					[
						renderRichMarkdown(
							view,
							review.summary,
							sessionId,
							`summary-${review.id}`,
						),
						...generalComments.map((note, idx) =>
							ui.row({ w: "full", gap: 8, align: "start" }, [
								ui.badge({ text: "General", variant: "accent" }),
								ui.col({ grow: 1, minW: 0 }, [
									renderRichMarkdown(view, note.text, sessionId, `note-${idx}`),
								]),
							]),
						),
					],
				),
				readOnly
					? null
					: ui.col({ w: "full", px: 6, gap: 8 }, [
							ui.field({
								editor: generalEditor,
								placeholder:
									"General feedback draft (leave empty to accept, or type to request changes)…",
								multiline: true,
								minH: 52,
								w: "full",
							}),
							ui.row({ w: "full", justify: "end", gap: 8 }, [
								!willRequestChanges
									? ui.button({
											text: "Create PR",
											size: "small",
											variant: "outline",
											disabled: state.busy,
											onPress: view.Handler(() =>
												finishAndCreatePR(sessionId, directory),
											),
										})
									: null,
								ui.button({
									text: willRequestChanges ? "Request Changes" : "Accept",
									size: "small",
									variant: willRequestChanges ? "danger" : "primary",
									disabled: state.busy,
									onPress: view.Handler(() =>
										finishReview(sessionId, directory),
									),
								}),
							]),
						]),
			],
		);

		if (state.changesCollapsed) {
			return ui.col(
				placement === "panel"
					? { w: "full", h: "full", fill: "bg-base" }
					: { w: "full", h: 420, fill: "bg-base" },
				[overviewPane, changesHeaderBar],
			);
		}

		return ui.col(
			placement === "panel"
				? { w: "full", h: "full", fill: "bg-base" }
				: { w: "full", h: 680, fill: "bg-base" },
			[
				ui.splitPane(
					{
						w: "full",
						h: "full",
						grow: 1,
						minH: 0,
						dir: "vertical",
						size: state.generalHeight,
						minSize: 140,
						maxSize: placement === "panel" ? 600 : 440,
						onResize: view.Handler((ev) => {
							if (typeof ev.size === "number") {
								state.generalHeight = ev.size;
								changed.Fire();
							}
						}),
					},
					[overviewPane, changesPane],
				),
			],
		);
	}

	ctx.AddSlot({
		id: "transcript-review-summary",
		at: "session.message.footer",
		order: 15,
		render: (view, props) => {
			const state = getState(props.sessionId);
			if (!state.loading && state.attempt === 0) {
				loadPending(props.sessionId);
			}
			const matches = state.history.filter(
				(entry) =>
					entry.messageID === props.messageId && entry.id !== state.review?.id,
			);
			if (matches.length === 0) return null;
			const key = matches
				.map(
					(m) =>
						`${m.id}:${m.status}:${m.stats.files}:${m.stats.comments}:${m.stats.annotations}:${state.expandedReviewId === m.id ? 1 : 0}`,
				)
				.join("|");
			return view.Memo(
				`dev-review-msg-${props.messageId}`,
				`${key}:${changed.Version()}`,
				() =>
					ui.col(
						{ w: "full", gap: 6, pt: 6 },
						matches.map((entry) => {
							const badge = statusBadgeProps(entry.status);
							const s = entry.stats;
							const isExpanded =
								!state.maximized && state.expandedReviewId === entry.id;
							const resolvedReview =
								state.viewingReview?.id === entry.id
									? state.viewingReview
									: null;
							const resolvedFiles =
								state.viewingReview?.id === entry.id
									? state.viewingParsedFiles
									: [];

							const headerRow = ui.row(
								{
									w: "full",
									px: 12,
									py: 8,
									gap: 8,
									align: "center",
									fill:
										entry.status === "pending" ? "status-info-bg" : "surface-1",
								},
								[
									ui.frame(
										{
											direction: "row",
											grow: 1,
											minW: 0,
											gap: 8,
											align: "center",
											onPress: view.Handler(() => {
												if (isExpanded) {
													collapseInlineReview(props.sessionId, entry.id);
												} else {
													expandInlineReview(props.sessionId, entry.id);
												}
											}),
										},
										[
											ui.text(isExpanded ? "▾" : "▸", {
												size: 12,
												color: "text-weak",
											}),
											ui.icon("review", {
												size: 14,
												color:
													entry.status === "pending"
														? "status-info"
														: entry.status === "accepted"
															? "status-success"
															: entry.status === "changes_requested"
																? "status-warning"
																: "icon-weak",
											}),
											ui.badge(badge),
											ui.text(`${s.files} file${s.files === 1 ? "" : "s"}`, {
												size: 12,
												color: "text-base",
											}),
											s.additions > 0
												? ui.text(`+${s.additions}`, {
														size: 11,
														mono: true,
														tabular: true,
														color: "status-success",
													})
												: null,
											s.deletions > 0
												? ui.text(`-${s.deletions}`, {
														size: 11,
														mono: true,
														tabular: true,
														color: "status-danger",
													})
												: null,
											s.annotations > 0
												? ui.badge({
														text: `${s.annotations} note${s.annotations === 1 ? "" : "s"}`,
														variant: "neutral",
													})
												: null,
											s.comments > 0
												? ui.badge({
														text: `${s.comments} comment${s.comments === 1 ? "" : "s"}`,
														variant: "warning",
													})
												: null,
											ui.spacer(),
										],
									),
									ui.iconButton({
										icon: "outline-maximize",
										label: "Maximize review (⇧⌘M)",
										help: "Maximize review (⇧⌘M)",
										size: "small",
										variant: "ghost",
										onPress: view.Handler(() => {
											maximizeReview(props.sessionId, entry.id);
										}),
									}),
									ui.iconButton({
										icon: "layout-right",
										label: "Open in sidebar",
										help: "Open in sidebar",
										size: "small",
										variant: "ghost",
										onPress: view.Handler(() => {
											openReviewInSidebar(props.sessionId, entry.id);
										}),
									}),
									ui.iconButton({
										icon: isExpanded ? "collapse" : "expand",
										label: isExpanded ? "Collapse review" : "Expand review",
										help: isExpanded ? "Collapse review" : "Expand review",
										size: "small",
										variant:
											!isExpanded && entry.status === "pending"
												? "primary"
												: "ghost",
										onPress: view.Handler(() => {
											if (isExpanded) {
												collapseInlineReview(props.sessionId, entry.id);
											} else {
												expandInlineReview(props.sessionId, entry.id);
											}
										}),
									}),
								],
							);

							let expandedBody: UiNode | null = null;
							if (isExpanded) {
								if (!resolvedReview && (state.viewLoading || state.loading)) {
									expandedBody = ui.col(
										{
											w: "full",
											h: 180,
											align: "center",
											justify: "center",
											gap: 8,
											fill: "bg-base",
										},
										[
											ui.loader({ size: 16 }),
											ui.text("Loading review snapshot…", {
												size: 12,
												color: "text-weak",
											}),
										],
									);
								} else if (resolvedReview) {
									expandedBody = renderReviewWorkspace(view, {
										sessionId: props.sessionId,
										state,
										review: resolvedReview,
										parsedFiles: resolvedFiles,
										readOnly: true,
										placement: "inline",
										narrow: false,
									});
								} else {
									expandedBody = ui.col(
										{
											w: "full",
											pad: 16,
											align: "center",
											justify: "center",
											gap: 6,
											fill: "bg-base",
										},
										[
											ui.text("Review details are not currently loaded.", {
												size: 12,
												color: "text-weak",
											}),
											ui.button({
												text: "Retry",
												size: "small",
												variant: "ghost",
												onPress: view.Handler(() => {
													expandInlineReview(props.sessionId, entry.id);
												}),
											}),
										],
									);
								}
							}

							return ui.frame(
								{
									direction: "col",
									w: "full",
									fill: "bg-base",
									border:
										entry.status === "pending" ? "status-info" : "border-weak",
									borderWidth: 1,
									radius: 8,
								},
								[
									headerRow,
									expandedBody
										? ui.frame(
												{
													direction: "col",
													w: "full",
													border: "border-weak",
													borderSides: [1, 0, 0, 0],
												},
												[expandedBody],
											)
										: null,
								],
							);
						}),
					),
			);
		},
	});

	ctx.AddSlot({
		id: "pending-banner",
		at: "composer.before",
		order: 10,
		render: (view, props) => {
			const sessionId = props.sessionId ?? Sessions.Routed()?.id;
			if (!sessionId) return null;
			const state = getState(sessionId);
			if (!state.review && !state.loading && state.attempt === 0) {
				loadPending(sessionId, props.directory);
			}
			const review = state.review;
			if (!review) return null;
			const isExpanded =
				!state.maximized && state.expandedReviewId === review.id;
			if (isExpanded) {
				syncEditorsForSession(sessionId);
			}
			const editorVersions = isExpanded
				? `${generalEditor.Version()}:${inlineEditor.Version()}`
				: "";
			const totalAdd = state.parsedFiles.reduce(
				(sum, file) => sum + file.additions,
				0,
			);
			const totalDel = state.parsedFiles.reduce(
				(sum, file) => sum + file.deletions,
				0,
			);
			return view.Memo(
				"dev-review-banner",
				`${sessionId}:${review.id}:${review.comments.length}:${review.annotations.length}:${isExpanded}:${editorVersions}:${changed.Version()}`,
				() => {
					const headerRow = ui.row(
						{
							w: "full",
							px: 12,
							py: 8,
							gap: 8,
							align: "center",
							fill: "status-info-bg",
						},
						[
							ui.frame(
								{
									direction: "row",
									grow: 1,
									minW: 0,
									gap: 8,
									align: "center",
									onPress: view.Handler(() => {
										if (isExpanded) {
											collapseInlineReview(sessionId, review.id);
										} else {
											expandInlineReview(sessionId, review.id, props.directory);
										}
									}),
								},
								[
									ui.text(isExpanded ? "▾" : "▸", {
										size: 12,
										color: "text-weak",
									}),
									ui.icon("review", { size: 14, color: "status-info" }),
									ui.text("Developer review awaiting decision", {
										size: 12,
										weight: "semibold",
										color: "text-strong",
									}),
									ui.badge({
										text: `${review.files.length} file${review.files.length === 1 ? "" : "s"}`,
										variant: "neutral",
									}),
									totalAdd > 0
										? ui.text(`+${totalAdd}`, {
												size: 11,
												mono: true,
												tabular: true,
												color: "status-success",
											})
										: null,
									totalDel > 0
										? ui.text(`-${totalDel}`, {
												size: 11,
												mono: true,
												tabular: true,
												color: "status-danger",
											})
										: null,
									review.annotations.length > 0
										? ui.badge({
												text: `${review.annotations.length} note${review.annotations.length === 1 ? "" : "s"}`,
												variant: "neutral",
											})
										: null,
									review.comments.length > 0
										? ui.badge({
												text: `${review.comments.length} comment${review.comments.length === 1 ? "" : "s"}`,
												variant: "warning",
											})
										: null,
									ui.spacer(),
								],
							),
							ui.iconButton({
								icon: "outline-maximize",
								label: "Maximize review (⇧⌘M)",
								help: "Maximize review (⇧⌘M)",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									maximizeReview(sessionId, review.id, props.directory);
								}),
							}),
							ui.iconButton({
								icon: "layout-right",
								label: "Open in sidebar",
								help: "Open in sidebar",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									openReviewInSidebar(sessionId, review.id, props.directory);
								}),
							}),
							ui.iconButton({
								icon: isExpanded ? "collapse" : "expand",
								label: isExpanded ? "Collapse review" : "Expand review",
								help: isExpanded ? "Collapse review" : "Expand review",
								size: "small",
								variant: isExpanded ? "ghost" : "primary",
								onPress: view.Handler(() => {
									if (isExpanded) {
										collapseInlineReview(sessionId, review.id);
									} else {
										expandInlineReview(sessionId, review.id, props.directory);
									}
								}),
							}),
						],
					);

					return ui.frame(
						{
							direction: "col",
							w: "full",
							fill: "bg-base",
							border: "status-info",
							borderWidth: 1,
							radius: 8,
						},
						[
							headerRow,
							isExpanded
								? ui.frame(
										{
											direction: "col",
											w: "full",
											border: "border-weak",
											borderSides: [1, 0, 0, 0],
										},
										[
											renderReviewWorkspace(view, {
												sessionId,
												directory: props.directory,
												state,
												review,
												parsedFiles: state.parsedFiles,
												readOnly: false,
												placement: "inline",
												narrow: false,
											}),
										],
									)
								: null,
						],
					);
				},
			);
		},
	});

	ctx.AddPanel({
		id: PANEL_ID,
		title: "Developer Review",
		description: "Inspect frozen changes and submit review feedback",
		icon: "review",
		wide: true,
		launcher: true,
		render: (view, props) => {
			const state = getState(props.sessionId);
			syncEditorsForSession(props.sessionId);
			if (
				!state.review &&
				!state.viewingReview &&
				!state.loading &&
				state.attempt === 0
			) {
				loadPending(props.sessionId, props.directory);
			}
			const isViewingHistory = Boolean(
				state.viewingReview && state.viewingReview.id !== state.review?.id,
			);
			const review = isViewingHistory ? state.viewingReview : state.review;
			const parsedFiles = isViewingHistory
				? state.viewingParsedFiles
				: state.parsedFiles;
			const isExpandedInline = Boolean(
				review &&
					!state.maximized &&
					state.expandedReviewId === review.id &&
					(!isViewingHistory || hasTranscriptCard(state, review.id)),
			);
			const editorVersions = `${generalEditor.Version()}:${inlineEditor.Version()}`;
			const draftKey = `${state.draftStart ? anchorKey(state.draftStart) : ""}:${state.draftEnd ? anchorKey(state.draftEnd) : ""}:${state.dragging}`;
			const collapsedKey = [...state.collapsedDirs].sort().join(",");
			return view.Memo(
				"dev-review-panel",
				`${props.sessionId}:${props.width}:${state.loading}:${state.viewLoading}:${state.busy}:${state.error}:${isViewingHistory}:${isExpandedInline}:${state.maximized}:${review?.id ?? ""}:${review?.status ?? ""}:${review?.comments.length ?? 0}:${state.selectedFile}:${state.viewMode}:${state.fileFilter}:${state.treeWidth}:${state.narrowTreeHeight}:${state.generalHeight}:${state.generalCollapsed}:${state.changesCollapsed}:${collapsedKey}:${draftKey}:${editorVersions}:${changed.Version()}`,
				() => {
					if ((state.loading || state.viewLoading) && !review) {
						return ui.col(
							{
								w: "full",
								h: "full",
								align: "center",
								justify: "center",
								gap: 8,
								fill: "bg-base",
							},
							[
								ui.loader({ size: 16 }),
								ui.text("Checking pending developer review…", {
									size: 13,
									color: "text-weak",
								}),
							],
						);
					}
					if (!review) {
						return ui.col(
							{
								w: "full",
								h: "full",
								pad: 20,
								align: "center",
								justify: "center",
								gap: 10,
								fill: "bg-base",
							},
							[
								ui.icon("review", { size: 24, color: "icon-weak" }),
								ui.text("No pending developer review for this session.", {
									size: 13,
									color: "text-weak",
								}),
								state.error
									? ui.text(state.error, {
											size: 12,
											color: "status-danger",
										})
									: null,
								ui.button({
									text: "Refresh",
									icon: "refresh",
									size: "small",
									variant: "ghost",
									onPress: view.Handler(() =>
										loadPending(props.sessionId, props.directory),
									),
								}),
							],
						);
					}
					if (isExpandedInline) {
						return ui.col(
							{
								w: "full",
								h: "full",
								pad: 20,
								align: "center",
								justify: "center",
								gap: 10,
								fill: "bg-base",
							},
							[
								ui.icon("review", { size: 24, color: "status-info" }),
								ui.text(
									"This review is currently expanded in the transcript.",
									{
										size: 13,
										color: "text-weak",
									},
								),
								ui.button({
									text: "Move to Sidebar",
									icon: "layout-right",
									size: "small",
									variant: "primary",
									onPress: view.Handler(() => {
										openReviewInSidebar(
											props.sessionId,
											review.id,
											props.directory,
										);
									}),
								}),
							],
						);
					}

					if (state.maximized) {
						return ui.col(
							{
								w: "full",
								h: "full",
								pad: 20,
								align: "center",
								justify: "center",
								gap: 10,
								fill: "bg-base",
							},
							[
								ui.icon("outline-maximize", {
									size: 24,
									color: "status-info",
								}),
								ui.text("Developer Review is maximized.", {
									size: 13,
									color: "text-weak",
								}),
								ui.button({
									text: "Restore to Sidebar (⇧⌘M)",
									icon: "collapse",
									size: "small",
									variant: "primary",
									onPress: view.Handler(() => {
										toggleMaximized(state);
									}),
								}),
							],
						);
					}

					return renderReviewWorkspace(view, {
						sessionId: props.sessionId,
						directory: props.directory,
						state,
						review,
						parsedFiles,
						readOnly: isViewingHistory,
						placement: "panel",
						narrow: props.width < 680,
					});
				},
			);
		},
	});

	ctx.AddSlot({
		id: "maximized-review",
		at: "window.overlay",
		render: (view, props) => {
			const sessionId = props.sessionId ?? Sessions.Routed()?.id ?? "";
			const directory = props.directory ?? Sessions.Routed()?.directory ?? "";
			if (!sessionId) return null;
			const state = states.get(sessionId);
			if (!state) return null;
			const session = Sessions.Get(sessionId) ?? Sessions.Routed();
			const sessionTitle = session?.title?.trim() || "Developer Review";
			const projectPath = (session?.directory || directory).trim();
			const width = props.width ?? 1200;
			const height = props.height ?? 800;

			if (state.panelOverlay?.kind === "browser") {
				const tab = Browser.Get(state.panelOverlay.tabId);
				if (!tab?.IsOpen()) {
					state.panelOverlay = null;
					return null;
				}
				const currentUrl = tab.Url() || projectPath;
				return view.Memo(
					"browser-maximized",
					`${sessionId}:${tab.Id}:${sessionTitle}:${currentUrl}:${tab.CanGoBack()}:${tab.CanGoForward()}:${width}:${height}:${changed.Version()}`,
					() =>
						ui.col({ w: "full", h: "full", fill: "bg-base" }, [
							ui.frame(
								{
									direction: "row",
									w: "full",
									h: 56,
									pl: 88,
									pr: 12,
									gap: 8,
									align: "center",
									fill: "surface-1",
									border: "border-weak",
									borderSides: [0, 0, 1, 0],
								},
								[
									ui.col({ grow: 1, minW: 0, gap: 2, align: "center" }, [
										ui.text(sessionTitle, {
											size: 13,
											weight: "medium",
											color: "text-strong",
											truncate: true,
										}),
										currentUrl
											? ui.text(currentUrl, {
													size: 11,
													mono: true,
													color: "text-weak",
													truncate: true,
												})
											: null,
									]),
									ui.row({ gap: 4, align: "center" }, [
										ui.iconButton({
											icon: "outline-arrow-left",
											label: "Back",
											help: "Back",
											size: "small",
											variant: "ghost",
											disabled: !tab.CanGoBack(),
											onPress: view.Handler(() => {
												tab.Back();
											}),
										}),
										ui.iconButton({
											icon: "outline-arrow-right",
											label: "Forward",
											help: "Forward",
											size: "small",
											variant: "ghost",
											disabled: !tab.CanGoForward(),
											onPress: view.Handler(() => {
												tab.Forward();
											}),
										}),
										ui.iconButton({
											icon: "refresh",
											label: "Reload",
											help: "Reload",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												tab.Reload();
											}),
										}),
										ui.iconButton({
											icon: "collapse",
											label: "Restore browser (⇧⌘M)",
											help: "Restore browser (⇧⌘M)",
											size: "small",
											variant: "ghost",
											onPress: view.Handler(() => {
												restoreMaximized(state);
												changed.Fire();
											}),
										}),
									]),
								],
							),
							ui.col({ w: "full", grow: 1, minH: 0 }, [
								ui.browserSurface({
									tab,
									w: "full",
									h: "full",
									focused: true,
								}),
							]),
						]),
				);
			}

			if (state.panelOverlay?.kind === "terminal") {
				const overlay = state.panelOverlay;
				const termSubtitle = projectPath
					? `${overlay.title} · ${projectPath}`
					: overlay.title;
				return view.Memo(
					"terminal-maximized",
					`${sessionId}:${overlay.terminalId}:${sessionTitle}:${termSubtitle}:${width}:${height}:${changed.Version()}`,
					() =>
						ui.col({ w: "full", h: "full", fill: "bg-base" }, [
							ui.frame(
								{
									direction: "row",
									w: "full",
									h: 56,
									pl: 88,
									pr: 12,
									gap: 8,
									align: "center",
									fill: "surface-1",
									border: "border-weak",
									borderSides: [0, 0, 1, 0],
								},
								[
									ui.col({ grow: 1, minW: 0, gap: 2, align: "center" }, [
										ui.text(sessionTitle, {
											size: 13,
											weight: "medium",
											color: "text-strong",
											truncate: true,
										}),
										ui.text(termSubtitle, {
											size: 11,
											mono: true,
											color: "text-weak",
											truncate: true,
										}),
									]),
									ui.iconButton({
										icon: "collapse",
										label: "Restore terminal (⇧⌘M)",
										help: "Restore terminal (⇧⌘M)",
										size: "small",
										variant: "ghost",
										onPress: view.Handler(() => {
											restoreMaximized(state);
											changed.Fire();
										}),
									}),
								],
							),
							ui.col({ w: "full", grow: 1, minH: 0 }, [
								ui.terminalSurface({
									session: overlay.pty,
									w: "full",
									h: "full",
									focused: true,
									width,
									height: Math.max(200, height - 56),
								}),
							]),
						]),
				);
			}

			if (!state.maximized) return null;
			const isViewingHistory = Boolean(
				state.viewingReview && state.viewingReview.id !== state.review?.id,
			);
			const review = isViewingHistory ? state.viewingReview : state.review;
			const parsedFiles = isViewingHistory
				? state.viewingParsedFiles
				: state.parsedFiles;
			if (!review) return null;
			syncEditorsForSession(sessionId);
			const editorVersions = `${generalEditor.Version()}:${inlineEditor.Version()}`;
			const draftKey = `${state.draftStart ? anchorKey(state.draftStart) : ""}:${state.draftEnd ? anchorKey(state.draftEnd) : ""}:${state.dragging}`;
			const collapsedKey = [...state.collapsedDirs].sort().join(",");
			return view.Memo(
				"dev-review-maximized",
				`${sessionId}:${sessionTitle}:${projectPath}:${width}:${height}:${state.busy}:${state.error}:${isViewingHistory}:${review.id}:${review.status ?? ""}:${review.comments.length}:${state.selectedFile}:${state.viewMode}:${state.fileFilter}:${state.treeWidth}:${state.narrowTreeHeight}:${state.generalHeight}:${state.generalCollapsed}:${state.changesCollapsed}:${collapsedKey}:${draftKey}:${editorVersions}:${changed.Version()}`,
				() =>
					ui.frame(
						{
							direction: "col",
							w: "full",
							h: "full",
							fill: "bg-base",
							keys: ["Escape"],
							onKey: view.Handler((ev) => {
								if (ev.key === "Escape") {
									restoreMaximized(state);
									changed.Fire();
								}
							}),
						},
						[
							ui.frame(
								{
									direction: "col",
									w: "full",
									h: 56,
									px: 88,
									gap: 2,
									align: "center",
									justify: "center",
									fill: "surface-1",
									border: "border-weak",
									borderSides: [0, 0, 1, 0],
								},
								[
									ui.text(sessionTitle, {
										size: 13,
										weight: "medium",
										color: "text-strong",
										truncate: true,
									}),
									projectPath
										? ui.text(projectPath, {
												size: 11,
												mono: true,
												color: "text-weak",
												truncate: true,
											})
										: null,
								],
							),
							ui.col({ w: "full", grow: 1, minH: 0 }, [
								renderReviewWorkspace(view, {
									sessionId,
									directory,
									state,
									review,
									parsedFiles,
									readOnly: isViewingHistory,
									placement: "panel",
									narrow: width < 680,
								}),
							]),
						],
					),
			);
		},
	});
}
