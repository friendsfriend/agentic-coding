import type plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	buildOutlineModel,
	computeReferenceInsertion,
	DEFAULT_PREVIEW_WIDTH,
	type DesignElement,
	type DesignReview,
	type DesignSummary,
	effectiveRemovedIds,
	findMention,
	MAX_PREVIEW_WIDTH,
	type MentionQuery,
	MIN_PREVIEW_WIDTH,
	type OutlineModel,
	PREVIEW_WIDTH_PRESETS,
	parseDesignReview,
	parseDesignSummaryList,
	previewRootsFor,
	previewRootsForElement,
	statusBadgeLabel,
	suggestElements,
} from "./design-review-model";
import {
	countPreviewNodes,
	renderOutlinePreview,
} from "./design-review-preview";

type Placement = "inline" | "panel" | "overlay";
type ElementsDock = "side" | "bottom";

interface SelectionRange {
	start: number;
	stop: number;
}

interface FinishNotice {
	decision: "accept" | "request_changes";
	reviewId: string;
	summary: string;
	stats: { screens: number; elements: number };
	removedCount: number;
}

interface SessionDesignState {
	attempt: number;
	loading: boolean;
	viewAttempt: number;
	viewLoading: boolean;
	review: DesignReview | null;
	model: OutlineModel | null;
	history: DesignSummary[];
	viewingReview: DesignReview | null;
	viewingModel: OutlineModel | null;
	expandedReviewId: string | null;
	maximized: boolean;
	previewMaximized: boolean;
	previewWidth: number;
	elementsCollapsed: boolean;
	elementsDock: Record<Placement, ElementsDock | null>;
	sidebarRatio: number;
	verticalRatio: number;
	summaryCollapsed: boolean;
	selectedElementId: string | null;
	hoveredElementId: string | null;
	hoverSource: "list" | "preview" | null;
	previewHoverIds: Set<string>;
	soloElementId: string | null;
	commentDraft: string;
	commentSelection: SelectionRange;
	removed: Set<string>;
	undoStack: string[][];
	mentionIndex: number;
	mentionDismissedStart: number | null;
	busy: boolean;
	error: string;
	copiedElementId: string | null;
	copySerial: number;
	finishNotice: FinishNotice | null;
}

type WindowCtx = Parameters<Parameters<typeof plugin.defineWindow>[0]>[0];

const RPC_ID = "design-review";
const PANEL_ID = "design-review";
const MAX_VISIBLE_SUGGESTIONS = 8;
const MAX_UNDO = 50;
const DEFAULT_SIDEBAR_RATIO = 0.32;
const DEFAULT_VERTICAL_RATIO = 0.34;
const MIN_SIDEBAR_RATIO = 0.2;
const MAX_SIDEBAR_RATIO = 0.68;
const MIN_VERTICAL_RATIO = 0.18;
const MAX_VERTICAL_RATIO = 0.62;
const INLINE_WORKSPACE_WIDTH = 900;
const INLINE_NARROW_WORKSPACE_WIDTH = 560;
const INLINE_WORKSPACE_HEIGHT = 700;
const INLINE_HORIZONTAL_MIN_WIDTH = 760;
const INLINE_SUMMARY_COLLAPSED_HEIGHT = 36;
const INLINE_SUMMARY_BODY_MAX_HEIGHT = 120;
const INLINE_COMPOSER_HEIGHT = 132;

function clampNumber(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

interface SplitMetrics {
	size: number;
	minSize: number;
	maxSize: number;
	ratio: number;
}

function splitMetrics(
	extent: number,
	ratio: number,
	minRatio: number,
	maxRatio: number,
	minPane: number,
	minOther: number,
): SplitMetrics {
	const total = Math.max(1, extent);
	const lower = Math.max(minPane, Math.round(total * minRatio));
	const upper = Math.max(
		lower,
		Math.min(Math.round(total * maxRatio), Math.round(total - minOther)),
	);
	const size = clampNumber(Math.round(total * ratio), lower, upper);
	return {
		size,
		minSize: lower,
		maxSize: upper,
		ratio: clampNumber(size / total, 0, 1),
	};
}

function contentHeightExtent(
	totalHeight: number,
	summaryCollapsed: boolean,
	chrome: number,
): number {
	const summary = summaryCollapsed ? 36 : 140;
	const composer = 210;
	return Math.max(300, totalHeight - summary - composer - chrome);
}

function inlineContentHeight(
	summary: string,
	summaryCollapsed: boolean,
	width: number,
): number {
	const summaryHeight = summaryCollapsed
		? INLINE_SUMMARY_COLLAPSED_HEIGHT
		: (() => {
				const charsPerLine = Math.max(24, Math.floor((width - 36) / 6.2));
				const lines = Math.max(
					1,
					Math.min(6, Math.ceil(summary.trim().length / charsPerLine)),
				);
				return (
					INLINE_SUMMARY_COLLAPSED_HEIGHT +
					Math.min(INLINE_SUMMARY_BODY_MAX_HEIGHT, lines * 18 + 10)
				);
			})();
	return Math.max(
		300,
		INLINE_WORKSPACE_HEIGHT - summaryHeight - INLINE_COMPOSER_HEIGHT,
	);
}

export function registerDesignReviewGui(ctx: WindowCtx) {
	const Layout = ctx.GetService("Layout");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const System = ctx.GetService("System");

	const changed = ctx.CreateSignal();
	const commentEditor = ctx.CreateEditor("");

	function elementsDockKey(state: SessionDesignState): string {
		return `${state.elementsDock.inline ?? "-"}:${state.elementsDock.panel ?? "-"}:${state.elementsDock.overlay ?? "-"}`;
	}
	let activeEditorSessionId = "";
	let syncingEditor = false;
	const states = new Map<string, SessionDesignState>();
	const openedReviews = new Set<string>();

	function getState(sessionId: string): SessionDesignState {
		let state = states.get(sessionId);
		if (!state) {
			state = {
				attempt: 0,
				loading: false,
				viewAttempt: 0,
				viewLoading: false,
				review: null,
				model: null,
				history: [],
				viewingReview: null,
				viewingModel: null,
				expandedReviewId: null,
				maximized: false,
				previewMaximized: false,
				previewWidth: DEFAULT_PREVIEW_WIDTH,
				elementsCollapsed: false,
				elementsDock: { inline: null, panel: null, overlay: null },
				sidebarRatio: DEFAULT_SIDEBAR_RATIO,
				verticalRatio: DEFAULT_VERTICAL_RATIO,
				summaryCollapsed: false,
				selectedElementId: null,
				hoveredElementId: null,
				hoverSource: null,
				previewHoverIds: new Set<string>(),
				soloElementId: null,
				commentDraft: "",
				commentSelection: { start: 0, stop: 0 },
				removed: new Set<string>(),
				undoStack: [],
				mentionIndex: 0,
				mentionDismissedStart: null,
				busy: false,
				error: "",
				copiedElementId: null,
				copySerial: 0,
				finishNotice: null,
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
				previous.commentDraft = commentEditor.Text();
				const selection = commentEditor.SelectionUtf16();
				previous.commentSelection = {
					start: selection.start,
					stop: selection.stop,
				};
			}
		}
		const next = getState(sessionId);
		activeEditorSessionId = sessionId;
		syncingEditor = true;
		try {
			commentEditor.SetText(next.commentDraft);
			const length = next.commentDraft.length;
			const start = Math.max(0, Math.min(next.commentSelection.start, length));
			const stop = Math.max(
				start,
				Math.min(next.commentSelection.stop, length),
			);
			commentEditor.SetSelectionUtf16(start, stop);
		} finally {
			syncingEditor = false;
		}
	}

	function resetEditorTo(sessionId: string, text: string) {
		const state = getState(sessionId);
		state.commentDraft = text;
		state.commentSelection = { start: text.length, stop: text.length };
		if (activeEditorSessionId !== sessionId) return;
		syncingEditor = true;
		try {
			commentEditor.SetText(text);
			commentEditor.SetSelectionUtf16(text.length, text.length);
		} finally {
			syncingEditor = false;
		}
	}

	function clearViewing(state: SessionDesignState) {
		state.viewAttempt += 1;
		state.viewLoading = false;
		state.viewingReview = null;
		state.viewingModel = null;
		clearHover(state);
	}

	function restoreMaximized(state: SessionDesignState) {
		state.maximized = false;
	}

	function pushUndo(state: SessionDesignState) {
		state.undoStack.push([...state.removed]);
		if (state.undoStack.length > MAX_UNDO) state.undoStack.shift();
	}

	function clearHover(state: SessionDesignState) {
		state.hoveredElementId = null;
		state.hoverSource = null;
		state.previewHoverIds.clear();
	}

	function syncPreviewHover(model: OutlineModel, state: SessionDesignState) {
		let bestId: string | null = null;
		let bestDepth = -1;
		for (const id of [...state.previewHoverIds]) {
			const element = model.byId.get(id);
			if (!element) {
				state.previewHoverIds.delete(id);
				continue;
			}
			if (element.depth >= bestDepth) {
				bestDepth = element.depth;
				bestId = id;
			}
		}
		const nextSource = bestId ? "preview" : null;
		if (state.hoveredElementId === bestId && state.hoverSource === nextSource) {
			return;
		}
		state.hoveredElementId = bestId;
		state.hoverSource = nextSource;
		changed.Fire();
	}

	function handlePreviewHover(
		model: OutlineModel,
		state: SessionDesignState,
		id: string,
		entered: boolean,
	) {
		if (entered) {
			state.previewHoverIds.delete(id);
			state.previewHoverIds.add(id);
			syncPreviewHover(model, state);
			return;
		}
		state.previewHoverIds.delete(id);
		if (state.hoverSource === "list") return;
		syncPreviewHover(model, state);
	}

	function removeElement(sessionId: string, id: string) {
		const state = getState(sessionId);
		if (state.removed.has(id)) return;
		pushUndo(state);
		state.removed.add(id);
		clearHover(state);
		changed.Fire();
	}

	function restoreElement(sessionId: string, id: string) {
		const state = getState(sessionId);
		if (!state.removed.has(id)) return;
		pushUndo(state);
		state.removed.delete(id);
		clearHover(state);
		changed.Fire();
	}

	function undoRemoval(sessionId: string) {
		const state = getState(sessionId);
		const previous = state.undoStack.pop();
		if (!previous) return;
		state.removed = new Set(previous);
		clearHover(state);
		changed.Fire();
	}

	function restoreAllElements(sessionId: string) {
		const state = getState(sessionId);
		if (state.removed.size === 0) return;
		pushUndo(state);
		state.removed = new Set<string>();
		clearHover(state);
		changed.Fire();
	}

	function insertReference(
		sessionId: string,
		id: string,
		mention?: MentionQuery,
	) {
		const state = getState(sessionId);
		syncEditorsForSession(sessionId);
		state.selectedElementId = id;
		const text = commentEditor.Text();
		const selection = commentEditor.Focused()
			? commentEditor.SelectionUtf16()
			: state.commentSelection;
		let start = selection.start;
		let stop = selection.stop;
		if (mention) {
			if (text.slice(mention.start, mention.end).startsWith("@")) {
				start = mention.start;
				stop = mention.end;
			}
		} else {
			const activeMention = findMention(text, selection.start, selection.stop);
			if (activeMention) {
				start = activeMention.start;
				stop = activeMention.end;
			}
		}
		start = Math.max(0, Math.min(start, text.length));
		stop = Math.max(start, Math.min(stop, text.length));
		const edit = computeReferenceInsertion(text, start, stop, id);
		state.mentionIndex = 0;
		state.mentionDismissedStart = null;
		commentEditor.Focus();
		commentEditor.SetSelectionUtf16(edit.replaceStart, edit.replaceEnd);
		commentEditor.Insert(edit.replacement);
		commentEditor.SetSelectionUtf16(edit.caret, edit.caret);
		state.commentDraft = commentEditor.Text();
		const nextSelection = commentEditor.SelectionUtf16();
		state.commentSelection = {
			start: nextSelection.start,
			stop: nextSelection.stop,
		};
		changed.Fire();
	}

	function mentionSuggestions(
		model: OutlineModel,
		removed: Iterable<string>,
		query: string,
	): DesignElement[] {
		return suggestElements(model, removed, query).slice(
			0,
			MAX_VISIBLE_SUGGESTIONS,
		);
	}

	function handleMentionKey(key: string) {
		const sessionId = activeEditorSessionId;
		if (!sessionId) return;
		const state = states.get(sessionId);
		if (!state?.model) return;
		const text = commentEditor.Text();
		const selection = commentEditor.SelectionUtf16();
		const mention = findMention(text, selection.start, selection.stop);
		if (!mention || mention.start === state.mentionDismissedStart) return;
		if (key === "Escape") {
			state.mentionDismissedStart = mention.start;
			changed.Fire();
			return;
		}
		const suggestions = mentionSuggestions(
			state.model,
			state.removed,
			mention.query,
		);
		if (suggestions.length === 0) return;
		const index = Math.max(
			0,
			Math.min(state.mentionIndex, suggestions.length - 1),
		);
		if (key === "ArrowDown") {
			state.mentionIndex = (index + 1) % suggestions.length;
			changed.Fire();
			return;
		}
		if (key === "ArrowUp") {
			state.mentionIndex =
				(index - 1 + suggestions.length) % suggestions.length;
			changed.Fire();
			return;
		}
		if (key === "Enter" || key === "Tab") {
			const picked = suggestions[index];
			if (picked) {
				state.mentionIndex = 0;
				insertReference(sessionId, picked.id, mention);
			}
		}
	}

	commentEditor.Changed.Connect((text) => {
		const sessionId = activeEditorSessionId;
		if (!sessionId) return;
		const state = states.get(sessionId);
		if (!state) return;
		state.commentDraft = text;
		const selection = commentEditor.SelectionUtf16();
		state.commentSelection = {
			start: selection.start,
			stop: selection.stop,
		};
		const mention = findMention(text, selection.start, selection.stop);
		if (!mention || mention.start !== state.mentionDismissedStart) {
			state.mentionDismissedStart = null;
		}
		if (!syncingEditor) changed.Fire();
	});

	commentEditor.FocusChanged.Connect(() => {
		const sessionId = activeEditorSessionId;
		if (sessionId) {
			const state = states.get(sessionId);
			if (state) {
				const selection = commentEditor.SelectionUtf16();
				state.commentSelection = {
					start: selection.start,
					stop: selection.stop,
				};
			}
		}
		if (!syncingEditor) changed.Fire();
	});

	commentEditor.KeyPressed.Connect((key) => handleMentionKey(key));

	function applyReview(
		sessionId: string,
		state: SessionDesignState,
		next: DesignReview | null,
	) {
		const previousId = state.review?.id;
		state.review = next;
		state.loading = false;
		state.error = "";
		if (!next) {
			if (previousId && state.expandedReviewId === previousId) {
				state.expandedReviewId = null;
			}
			if (!state.viewingReview) {
				state.maximized = false;
			}
			state.previewMaximized = false;
			state.selectedElementId = null;
			clearHover(state);
			state.soloElementId = null;
			state.model = null;
			state.removed = new Set<string>();
			state.undoStack = [];
			state.mentionIndex = 0;
			state.mentionDismissedStart = null;
			state.busy = false;
			state.copiedElementId = null;
			resetEditorTo(sessionId, "");
			return;
		}
		state.model = buildOutlineModel(next.source);
		if (previousId !== next.id) {
			clearViewing(state);
			state.maximized = false;
			state.previewMaximized = false;
			state.expandedReviewId = null;
			state.summaryCollapsed = false;
			state.finishNotice = null;
			state.copiedElementId = null;
			state.selectedElementId = null;
			clearHover(state);
			state.soloElementId = null;
			state.removed = new Set(next.removed);
			state.undoStack = [];
			state.mentionIndex = 0;
			state.mentionDismissedStart = null;
			state.busy = false;
			resetEditorTo(sessionId, next.comment ?? "");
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

	function loadPending(sessionId: string, directory?: string) {
		const state = getState(sessionId);
		const attempt = state.attempt + 1;
		state.attempt = attempt;
		if (!Server.IsLive()) {
			state.loading = false;
			applyReview(sessionId, state, null);
			changed.Fire();
			return;
		}
		state.loading = true;
		state.error = "";
		changed.Fire();
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const [pendingRes, historyRes] = await Promise.all([
				Server.RpcAsync(RPC_ID, "pending", { sessionID: sessionId }, options),
				Server.RpcAsync(RPC_ID, "history", { sessionID: sessionId }, options),
			]);
			const current = getState(sessionId);
			if (current.attempt !== attempt) return;
			if (historyRes.ok) {
				current.history = parseDesignSummaryList(
					unwrapRpcOutput(historyRes.json),
				);
			}
			if (!pendingRes.ok) {
				current.loading = false;
				current.error =
					pendingRes.error ?? "Unable to load pending design review.";
				changed.Fire();
				return;
			}
			const next = parseDesignReview(unwrapRpcOutput(pendingRes.json));
			applyReview(sessionId, current, next);
			changed.Fire();
		});
	}

	function fetchHistoryReview(
		sessionId: string,
		reviewId: string,
		directory?: string,
		openPanel = true,
	) {
		const state = getState(sessionId);
		if (!Server.IsLive()) return;
		const viewAttempt = state.viewAttempt + 1;
		state.viewAttempt = viewAttempt;
		state.viewLoading = true;
		state.error = "";
		changed.Fire();
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				RPC_ID,
				"getReview",
				{ sessionID: sessionId, reviewID: reviewId },
				rpcOptions(sessionId, directory),
			);
			const current = getState(sessionId);
			if (current.viewAttempt !== viewAttempt) return;
			current.viewLoading = false;
			if (!res.ok) {
				current.error = res.error ?? "Unable to open design snapshot.";
				changed.Fire();
				return;
			}
			const parsed = parseDesignReview(unwrapRpcOutput(res.json));
			if (!parsed) {
				current.error =
					"Design snapshot is no longer available in this server session.";
				changed.Fire();
				return;
			}
			current.viewingReview = parsed;
			current.viewingModel = buildOutlineModel(parsed.source);
			clearHover(current);
			if (openPanel) Layout.OpenPanel(PANEL_ID, { sessionId });
			changed.Fire();
		});
	}

	function expandInlineDesign(
		sessionId: string,
		reviewId: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		restoreMaximized(state);
		clearHover(state);
		state.expandedReviewId = reviewId;
		if (Layout.PanelState(PANEL_ID, sessionId) === "visible") {
			Layout.HidePanel(PANEL_ID, { sessionId });
		}
		if (state.review?.id === reviewId) {
			clearViewing(state);
			changed.Fire();
			return;
		}
		loadPending(sessionId, directory);
		changed.Fire();
	}

	function collapseInlineDesign(sessionId: string, reviewId: string) {
		const state = getState(sessionId);
		if (state.expandedReviewId !== reviewId) return;
		state.expandedReviewId = null;
		state.previewMaximized = false;
		clearHover(state);
		changed.Fire();
	}

	function openDesignInSidebar(
		sessionId: string,
		reviewId: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		state.expandedReviewId = null;
		clearHover(state);
		if (state.review?.id === reviewId) {
			clearViewing(state);
			changed.Fire();
			Layout.OpenPanel(PANEL_ID, { sessionId });
			return;
		}
		loadPending(sessionId, directory);
		changed.Fire();
		Layout.OpenPanel(PANEL_ID, { sessionId });
	}

	function maximizeDesign(
		sessionId: string,
		reviewId: string,
		directory?: string,
	) {
		const state = getState(sessionId);
		clearHover(state);
		if (state.review?.id === reviewId) {
			clearViewing(state);
			state.maximized = true;
			changed.Fire();
			return;
		}
		fetchHistoryReview(sessionId, reviewId, directory, false);
		state.maximized = true;
		changed.Fire();
	}

	function finishDesign(
		sessionId: string,
		decision: "accept" | "request_changes",
		directory?: string,
	) {
		const state = getState(sessionId);
		const review = state.review;
		if (!review || state.busy) return;
		syncEditorsForSession(sessionId);
		const comment = commentEditor.Text().trim();
		if (decision === "accept" && comment.length > 0) return;
		const removed = [...state.removed];
		const notice: FinishNotice = {
			decision,
			reviewId: review.id,
			summary: review.summary,
			stats: {
				screens: (state.model ?? buildOutlineModel(review.source)).stats
					.screens,
				elements: (state.model ?? buildOutlineModel(review.source)).stats
					.elements,
			},
			removedCount: removed.length,
		};
		state.busy = true;
		state.error = "";
		changed.Fire();
		const options = rpcOptions(sessionId, directory);
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				RPC_ID,
				"finish",
				{
					sessionID: sessionId,
					reviewID: review.id,
					decision,
					comment,
					removed,
				},
				options,
			);
			state.busy = false;
			const reply = unwrapRpcOutput(res.json) as { error?: string } | undefined;
			if (!res.ok || reply?.error) {
				state.error =
					reply?.error ?? res.error ?? "Could not complete design review.";
				changed.Fire();
				return;
			}
			state.finishNotice = notice;
			applyReview(sessionId, state, null);
			changed.Fire();
			loadPending(sessionId, directory);
		});
	}

	function statusBadgeVariant(
		status: string,
	): "accent" | "success" | "warning" | "neutral" {
		if (status === "accepted") return "success";
		if (status === "changes_requested") return "warning";
		if (status === "cancelled") return "neutral";
		return "accent";
	}

	function renderSuggestions(
		view: View,
		sessionId: string,
		model: OutlineModel,
		removed: Iterable<string>,
		mention: MentionQuery,
		suggestions: DesignElement[],
		selectedIndex: number,
	): UiNode {
		if (suggestions.length === 0) {
			return ui.frame(
				{
					key: "design-mention-empty",
					direction: "row",
					w: "full",
					px: 8,
					py: 6,
					gap: 6,
					align: "center",
					fill: "bg-base",
					border: "border-weak",
					borderWidth: 1,
					radius: 6,
				},
				[
					ui.icon("info", { size: 12, color: "text-weak" }),
					ui.text(`No elements match @${mention.query}`, {
						size: 11,
						color: "text-weak",
					}),
				],
			);
		}
		const effective = effectiveRemovedIds(model, removed);
		return ui.listbox(
			{
				key: "design-mention-list",
				w: "full",
				maxH: 180,
				scrollY: true,
				label: "Element references",
				fill: "bg-base",
				border: "border-weak",
				borderWidth: 1,
				radius: 6,
				pad: 4,
				gap: 1,
			},
			suggestions.map((element, idx) => {
				const selected = idx === selectedIndex;
				return ui.option(
					{
						key: `design-mention-${element.id}`,
						selected,
						label:
							`${element.part.name} ${element.id} ${element.context}`.trim(),
						direction: "row",
						px: 8,
						py: 5,
						gap: 6,
						align: "center",
						radius: 4,
						fill: selected ? "surface-selected" : undefined,
						hover: selected ? undefined : "surface-hover",
						onPress: view.Handler(() =>
							insertReference(sessionId, element.id, mention),
						),
					},
					[
						ui.text(element.id, {
							size: 11,
							mono: true,
							color: selected ? "text-strong" : "text-base",
						}),
						ui.text(element.part.name, {
							size: 10,
							mono: true,
							color: "text-weak",
						}),
						ui.text(element.context || element.text, {
							size: 11,
							color: "text-weak",
							truncate: true,
							grow: 1,
							minW: 0,
						}),
						effective.has(element.id)
							? ui.badge({ text: "removed", variant: "warning" })
							: null,
					],
				);
			}),
		);
	}

	function renderElementsPane(
		view: View,
		sessionId: string,
		state: SessionDesignState,
		model: OutlineModel,
		removed: Set<string>,
		readOnly: boolean,
		placement: Placement,
		dock: ElementsDock,
		splitPercent: number,
		splitAxis: "width" | "height",
	): UiNode {
		const effective = effectiveRemovedIds(model, removed);
		const rows = model.elements.map((element) => {
			const directRemoved = removed.has(element.id);
			const inherited = !directRemoved && effective.has(element.id);
			const visible = !effective.has(element.id);
			const selected = state.selectedElementId === element.id;
			const hovered = state.hoveredElementId === element.id;
			const soloed = state.soloElementId === element.id;
			const copied = state.copiedElementId === element.id;
			const typeColor: Color = visible ? "status-info" : "text-weaker";
			const textColor: Color = visible ? "text-base" : "text-weaker";
			const main = ui.frame(
				{
					key: `row-main-${element.id}`,
					direction: "row",
					grow: 1,
					minW: 0,
					pl: 6 + Math.min(element.depth, 6) * 12,
					pr: 6,
					py: 4,
					gap: 6,
					align: "center",
					radius: 4,
					selected,
					fill: copied
						? "accent-subtle"
						: selected
							? "surface-selected"
							: hovered
								? "status-info-bg"
								: undefined,
					border: copied ? "accent" : hovered ? "status-info" : undefined,
					borderWidth: copied || hovered ? 1 : undefined,
					hover: selected || copied || hovered ? undefined : "surface-hover",
					onHover: view.Handler((ev) => {
						if (ev.entered) {
							if (
								state.hoveredElementId === element.id &&
								state.hoverSource === "list"
							) {
								return;
							}
							state.previewHoverIds.clear();
							state.hoveredElementId = element.id;
							state.hoverSource = "list";
						} else {
							if (
								state.hoverSource !== "list" ||
								state.hoveredElementId !== element.id
							) {
								return;
							}
							clearHover(state);
						}
						changed.Fire();
					}),
					onPress: view.Handler(() => {
						state.selectedElementId = element.id;
						if (state.soloElementId !== null) {
							state.soloElementId = element.id;
							clearHover(state);
						}
						if (readOnly) {
							changed.Fire();
							return;
						}
						insertReference(sessionId, element.id);
					}),
				},
				[
					!visible
						? ui.icon("outline-eye-slash", {
								size: 11,
								color: "text-weaker",
							})
						: null,
					ui.text(element.part.name, {
						size: 10,
						mono: true,
						color: typeColor,
					}),
					ui.col({ gap: 1, grow: 1, minW: 0 }, [
						ui.text(element.context || element.text || element.part.name, {
							size: 12,
							color: textColor,
							truncate: true,
						}),
						ui.text(element.id, {
							size: 10,
							mono: true,
							color: "text-weaker",
							truncate: true,
						}),
					]),
				],
			);
			const inspectButton = ui.iconButton({
				key: `inspect-${element.id}`,
				icon: "outline-eye",
				label: soloed
					? `Show full design instead of ${element.id}`
					: `Inspect ${element.id} in preview`,
				help: soloed ? "Show full design" : "Show only this element in preview",
				size: "small",
				variant: soloed ? "primary" : "ghost",
				onPress: view.Handler(() => {
					state.selectedElementId = element.id;
					clearHover(state);
					state.soloElementId = soloed ? null : element.id;
					changed.Fire();
				}),
			});
			const copyButton = ui.iconButton({
				key: `copy-${element.id}`,
				icon: copied ? "circle-check" : "outline-copy",
				label: copied ? `Copied @${element.id}` : `Copy @${element.id}`,
				help: copied ? `Copied @${element.id}` : `Copy @${element.id}`,
				size: "small",
				variant: copied ? "primary" : "ghost",
				onPress: view.Handler(() => {
					System.CopyText(`@${element.id}`);
					const serial = state.copySerial + 1;
					state.copySerial = serial;
					state.copiedElementId = element.id;
					changed.Fire();
					task.delay(1.6, () => {
						if (
							state.copiedElementId !== element.id ||
							state.copySerial !== serial
						) {
							return;
						}
						state.copiedElementId = null;
						changed.Fire();
					});
				}),
			});
			let action: UiNode | null = null;
			if (!readOnly) {
				if (directRemoved) {
					action = ui.iconButton({
						key: `restore-${element.id}`,
						icon: "outline-undo",
						label: `Restore ${element.id}`,
						help: "Restore element",
						size: "small",
						variant: "ghost",
						onPress: view.Handler(() => restoreElement(sessionId, element.id)),
					});
				} else if (!inherited) {
					action = ui.iconButton({
						key: `remove-${element.id}`,
						icon: "outline-trash",
						label: `Remove ${element.id}`,
						help: "Remove from preview",
						size: "small",
						variant: "ghost",
						onPress: view.Handler(() => removeElement(sessionId, element.id)),
					});
				}
			}
			const row = ui.frame(
				{
					key: `row-${element.id}`,
					direction: "row",
					w: "full",
					gap: 1,
					align: "center",
					radius: 4,
					opacity: inherited ? 0.6 : undefined,
				},
				[main, inspectButton, copyButton, action],
			);
			return row;
		});
		const header = ui.frame(
			{
				direction: "row",
				w: "full",
				px: 8,
				py: 6,
				gap: 6,
				align: "center",
				fill: "surface-1",
				border: "border-weak",
				borderSides: [0, 0, 1, 0],
			},
			[
				ui.icon(dock === "bottom" ? "layout-bottom" : "layout-left", {
					size: 13,
					color: "text-weak",
				}),
				ui.text("Elements", {
					size: 12,
					weight: "semibold",
					color: "text-strong",
				}),
				ui.badge({ text: `${model.elements.length}`, variant: "neutral" }),
				effective.size > 0
					? ui.badge({ text: `${effective.size} hidden`, variant: "warning" })
					: null,
				ui.spacer(),
				!readOnly
					? ui.iconButton({
							icon: "outline-undo",
							label: "Undo removal",
							help: "Undo removal",
							size: "small",
							variant: "ghost",
							disabled: state.undoStack.length === 0,
							onPress: view.Handler(() => undoRemoval(sessionId)),
						})
					: null,
				!readOnly
					? ui.iconButton({
							icon: "outline-reset",
							label: "Restore all elements",
							help: "Restore all removed elements",
							size: "small",
							variant: "ghost",
							disabled: removed.size === 0,
							onPress: view.Handler(() => restoreAllElements(sessionId)),
						})
					: null,
				ui.iconButton({
					key: "dock-elements-toggle",
					icon: dock === "bottom" ? "layout-left" : "layout-bottom",
					label:
						dock === "bottom"
							? "Move elements beside preview"
							: "Move elements below preview",
					help:
						dock === "bottom"
							? "Move elements beside preview"
							: "Move elements below preview",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						state.elementsDock[placement] =
							dock === "bottom" ? "side" : "bottom";
						clearHover(state);
						changed.Fire();
					}),
				}),
				ui.iconButton({
					icon: "collapse",
					label: "Collapse elements panel",
					help: "Collapse elements panel",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						state.elementsCollapsed = true;
						clearHover(state);
						changed.Fire();
					}),
				}),
			],
		);
		const list = ui.col(
			{
				w: "full",
				grow: 1,
				minH: 0,
				gap: 1,
				px: 6,
				py: 6,
				scrollY: true,
			},
			rows,
		);
		const copiedElement = state.copiedElementId
			? model.byId.get(state.copiedElementId)
			: undefined;
		const footer = ui.frame(
			{
				direction: "row",
				w: "full",
				px: 8,
				py: 5,
				gap: 4,
				align: "center",
				fill: "bg-weak",
				border: "border-weak",
				borderSides: [1, 0, 0, 0],
			},
			[
				ui.text(
					copiedElement
						? `Copied @${copiedElement.id}`
						: readOnly
							? "Read-only snapshot"
							: "Click a row for @reference",
					{
						size: 10,
						color: copiedElement ? "accent" : "text-weaker",
						grow: 1,
						minW: 0,
						truncate: true,
					},
				),
				ui.text(`${splitPercent}% ${splitAxis}`, {
					size: 10,
					mono: true,
					color: "text-weaker",
					help: `Drag the divider to resize the general/GenUI split (${splitPercent}% ${splitAxis})`,
				}),
			],
		);
		const showHeader = !state.elementsCollapsed;
		return ui.col(
			{
				w: "full",
				h: "full",
				minW: 0,
				minH: 0,
				fill: "bg-weak",
			},
			showHeader ? [header, list, footer] : [],
		);
	}

	function renderWorkspace(
		view: View,
		opts: {
			sessionId: string;
			directory?: string;
			state: SessionDesignState;
			review: DesignReview;
			model: OutlineModel;
			readOnly: boolean;
			placement: Placement;
			narrow: boolean;
			availableWidth?: number;
			availableHeight?: number;
			onBack?: () => void;
		},
	): UiNode {
		const {
			sessionId,
			directory,
			state,
			review,
			model,
			readOnly,
			placement,
			narrow,
			onBack,
		} = opts;
		if (!readOnly) syncEditorsForSession(sessionId);
		const removed = readOnly ? new Set(review.removed) : state.removed;
		const effective = effectiveRemovedIds(model, removed);
		const previewRoots = previewRootsFor(model, removed);
		const status = review.status ?? "pending";
		const previewWidth = state.previewWidth;
		const extentWidth = Math.max(
			1,
			opts.availableWidth ?? INLINE_WORKSPACE_WIDTH,
		);
		const extentHeight = Math.max(
			1,
			opts.availableHeight ?? INLINE_WORKSPACE_HEIGHT,
		);
		const defaultDock: ElementsDock =
			placement === "panel"
				? "bottom"
				: placement === "overlay"
					? "side"
					: extentWidth < INLINE_HORIZONTAL_MIN_WIDTH
						? "bottom"
						: "side";
		const dock = state.elementsDock[placement] ?? defaultDock;
		const dockBottom = dock === "bottom";
		const useVerticalSplit = dockBottom;
		const horizontalSplit = splitMetrics(
			extentWidth,
			state.sidebarRatio,
			MIN_SIDEBAR_RATIO,
			MAX_SIDEBAR_RATIO,
			200,
			280,
		);
		const verticalSplit = splitMetrics(
			extentHeight,
			1 - state.verticalRatio,
			1 - MAX_VERTICAL_RATIO,
			1 - MIN_VERTICAL_RATIO,
			200,
			120,
		);
		const activeSplit = useVerticalSplit ? verticalSplit : horizontalSplit;
		const elementsShare = dockBottom
			? 1 - activeSplit.ratio
			: activeSplit.ratio;
		const splitPercent = Math.round(elementsShare * 100);
		const splitAxis: "width" | "height" = useVerticalSplit ? "height" : "width";
		const soloCandidate = state.soloElementId
			? model.byId.get(state.soloElementId)
			: undefined;
		const soloHidden = soloCandidate ? effective.has(soloCandidate.id) : false;
		const soloRoots = soloCandidate
			? previewRootsForElement(
					model,
					soloCandidate.id,
					soloHidden ? new Set() : removed,
				)
			: [];
		const soloElement =
			soloCandidate && soloRoots.length > 0 ? soloCandidate : null;
		const shownRoots = soloElement ? soloRoots : previewRoots;
		const hasContent = shownRoots.length > 0;
		const active = activeEditorSessionId === sessionId;
		const commentText = active ? commentEditor.Text() : state.commentDraft;
		const selection =
			active && commentEditor.Focused()
				? commentEditor.SelectionUtf16()
				: state.commentSelection;
		const mention =
			!readOnly && active && commentEditor.Focused()
				? findMention(commentText, selection.start, selection.stop)
				: null;
		const mentionActive =
			mention !== null && mention.start !== state.mentionDismissedStart;
		const suggestions =
			mentionActive && mention
				? mentionSuggestions(model, removed, mention.query)
				: [];
		const selectedSuggestion =
			suggestions.length > 0
				? Math.max(0, Math.min(state.mentionIndex, suggestions.length - 1))
				: 0;
		const mentionKeysActive = mentionActive && suggestions.length > 0;
		const hasComment = commentText.trim().length > 0;

		const summaryHeader = ui.frame(
			{
				direction: "row",
				w: "full",
				px: placement === "inline" ? 12 : 16,
				py: 8,
				gap: 8,
				align: "center",
				fill: "surface-1",
			},
			[
				ui.frame(
					{
						direction: "row",
						grow: 1,
						minW: 0,
						gap: 6,
						align: "center",
						wrap: true,
						radius: 4,
						hover: "surface-hover",
						onPress: view.Handler(() => {
							state.summaryCollapsed = !state.summaryCollapsed;
							changed.Fire();
						}),
					},
					[
						ui.text(state.summaryCollapsed ? "▸" : "▾", {
							size: 12,
							color: "text-weak",
						}),
						ui.text("Design brief", {
							size: 12,
							weight: "semibold",
							color: "text-strong",
						}),
						ui.badge({
							text: statusBadgeLabel(status),
							variant: statusBadgeVariant(status),
						}),
						!narrow
							? ui.badge({
									text: `${model.stats.screens} screen${model.stats.screens === 1 ? "" : "s"}`,
									variant: "neutral",
								})
							: null,
						!narrow
							? ui.badge({
									text: `${model.stats.elements} element${model.stats.elements === 1 ? "" : "s"}`,
									variant: "neutral",
								})
							: null,
						effective.size > 0
							? ui.badge({
									text: `${effective.size} hidden`,
									variant: "warning",
								})
							: null,
					],
				),
				onBack
					? ui.button({
							text: "Back",
							icon: "outline-arrow-left",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(onBack),
						})
					: null,
				placement === "panel"
					? ui.iconButton({
							icon: "outline-maximize",
							label: "Maximize design review",
							help: "Maximize design review",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => {
								state.maximized = true;
								clearHover(state);
								changed.Fire();
							}),
						})
					: placement === "overlay"
						? ui.iconButton({
								icon: "collapse",
								label: "Restore design review",
								help: "Restore design review (Esc)",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									state.maximized = false;
									clearHover(state);
									changed.Fire();
								}),
							})
						: null,
			],
		);

		const summaryBlock = ui.frame(
			{
				direction: "col",
				w: "full",
				fill: "surface-1",
				border: "border-weak",
				borderSides: [0, 0, 1, 0],
			},
			[
				summaryHeader,
				state.summaryCollapsed
					? null
					: ui.col(
							{
								w: "full",
								maxH: 120,
								scrollY: true,
								px: placement === "inline" ? 14 : 18,
								pb: 10,
								fill: "surface-1",
							},
							[
								ui.markdown({
									key: `design-summary-${review.id}`,
									source: review.summary,
									size: "small",
									w: "full",
								}),
							],
						),
			],
		);

		const presetButtons = PREVIEW_WIDTH_PRESETS.map((width) =>
			ui.button({
				key: `preset-${width}`,
				text: `${width}`,
				size: "small",
				variant: previewWidth === width ? "primary" : "ghost",
				help: `${width}px viewport width`,
				onPress: view.Handler(() => {
					state.previewWidth = width;
					changed.Fire();
				}),
			}),
		);

		const toolbar = ui.frame(
			{
				direction: "row",
				w: "full",
				px: 10,
				py: 6,
				gap: 8,
				align: "center",
				wrap: true,
				fill: "surface-1",
				border: "border-weak",
				borderSides: [0, 0, 1, 0],
			},
			[
				state.elementsCollapsed && !state.previewMaximized
					? ui.button({
							text: "Elements",
							icon: dockBottom ? "layout-bottom" : "layout-left",
							size: "small",
							variant: "outline",
							help: dockBottom
								? "Show elements below preview"
								: "Show elements sidebar",
							onPress: view.Handler(() => {
								state.elementsCollapsed = false;
								changed.Fire();
							}),
						})
					: null,
				ui.text("Viewport", { size: 11, color: "text-weak" }),
				ui.row({ gap: 2, align: "center" }, presetButtons),
				ui.slider({
					key: "design-width-slider",
					w: 150,
					value: previewWidth,
					min: MIN_PREVIEW_WIDTH,
					max: MAX_PREVIEW_WIDTH,
					step: 10,
					showValue: false,
					size: "small",
					label: "Custom width",
					onChange: view.Handler((ev) => {
						if (
							typeof ev.numberValue === "number" &&
							Number.isFinite(ev.numberValue)
						) {
							state.previewWidth = Math.max(
								MIN_PREVIEW_WIDTH,
								Math.min(
									MAX_PREVIEW_WIDTH,
									Math.round(ev.numberValue / 10) * 10,
								),
							);
							changed.Fire();
						}
					}),
				}),
				ui.badge({
					text: `${previewWidth} px`,
					variant: "neutral",
					mono: true,
				}),
				ui.badge({
					text: `${countPreviewNodes(shownRoots)} lines`,
					variant: "neutral",
				}),
				state.previewMaximized
					? ui.badge({ text: "Preview maximized", variant: "accent" })
					: null,
				ui.spacer(),
				ui.button({
					key: "toggle-preview-maximize",
					text: state.previewMaximized ? "Restore preview" : "Maximize preview",
					icon: state.previewMaximized ? "collapse" : "outline-maximize",
					size: "small",
					variant: state.previewMaximized ? "outline" : "ghost",
					help: state.previewMaximized
						? "Restore the full design review workspace (Esc)"
						: "Maximize the GenUI preview in this space",
					onPress: view.Handler(() => {
						state.previewMaximized = !state.previewMaximized;
						clearHover(state);
						changed.Fire();
					}),
				}),
			],
		);

		const soloBanner = soloElement
			? ui.frame(
					{
						key: "design-preview-solo-banner",
						direction: "row",
						w: "full",
						px: 10,
						py: 6,
						gap: 8,
						align: "center",
						wrap: true,
						fill: "surface-1",
						border: "border-weak",
						borderSides: [0, 0, 1, 0],
					},
					[
						ui.icon("outline-eye", { size: 13, color: "status-info" }),
						ui.text("Showing only", { size: 11, color: "text-weak" }),
						ui.badge({
							text: soloElement.id,
							variant: "accent",
							mono: true,
						}),
						ui.text(
							`${soloElement.part.name}${soloElement.context ? ` ${soloElement.context}` : ""}`,
							{
								size: 11,
								color: "text-strong",
								weight: "medium",
								grow: 1,
								minW: 0,
								truncate: true,
								help: soloElement.sourceLine,
							},
						),
						soloHidden
							? ui.badge({ text: "hidden in preview", variant: "warning" })
							: null,
						ui.button({
							key: "design-show-full-design",
							text: "Show full design",
							icon: "collapse",
							size: "small",
							variant: "outline",
							help: `Return to the full design preview instead of ${soloElement.id}`,
							onPress: view.Handler(() => {
								state.soloElementId = null;
								clearHover(state);
								changed.Fire();
							}),
						}),
					],
				)
			: null;

		const previewBody = hasContent
			? ui.col(
					{
						w: "full",
						grow: 1,
						minW: 0,
						minH: 0,
						scrollX: true,
						scrollY: true,
						fill: "bg-weak",
						pad: 16,
					},
					[
						ui.col(
							{
								key: `design-preview-surface-${review.id}-${soloElement?.id ?? "full"}`,
								w: previewWidth,
								minW: previewWidth,
								gap: 6,
							},
							[
								renderOutlinePreview({
									keyPrefix: soloElement
										? `design-preview-solo-${review.id}-${soloElement.id}`
										: `design-preview-${review.id}`,
									model,
									roots: shownRoots,
									width: previewWidth,
									hoveredId: state.hoveredElementId,
									selectedId: state.selectedElementId,
									onHover: (id, entered) => {
										handlePreviewHover(model, state, id, entered);
									},
								}),
							],
						),
					],
				)
			: ui.col(
					{
						w: "full",
						grow: 1,
						minH: 0,
						align: "center",
						justify: "center",
						gap: 10,
						fill: "bg-weak",
						pad: 24,
					},
					[
						ui.icon("outline-eye-slash", { size: 24, color: "icon-weak" }),
						ui.text(
							soloElement
								? "This element has no visible content."
								: "All elements are removed from the preview.",
							{
								size: 13,
								color: "text-weak",
							},
						),
						soloElement
							? ui.button({
									text: "Show full design",
									icon: "collapse",
									size: "small",
									variant: "outline",
									onPress: view.Handler(() => {
										state.soloElementId = null;
										clearHover(state);
										changed.Fire();
									}),
								})
							: !readOnly && removed.size > 0
								? ui.button({
										text: "Restore all elements",
										icon: "outline-reset",
										size: "small",
										variant: "outline",
										onPress: view.Handler(() => restoreAllElements(sessionId)),
									})
								: null,
					],
				);

		const previewPane = ui.frame(
			{
				key: `design-preview-pane-${review.id}`,
				direction: "col",
				w: "full",
				h: "full",
				minW: 0,
				minH: 0,
				fill: "bg-base",
			},
			[toolbar, soloBanner, previewBody],
		);

		const elementsPane = renderElementsPane(
			view,
			sessionId,
			state,
			model,
			removed,
			readOnly,
			placement,
			dock,
			splitPercent,
			splitAxis,
		);

		let middle: UiNode | null = null;
		if (!state.previewMaximized) {
			if (state.elementsCollapsed) {
				middle = ui.col({ w: "full", grow: 1, minH: 0, minW: 0 }, [
					previewPane,
				]);
			} else {
				middle = ui.splitPane(
					{
						w: "full",
						grow: 1,
						minW: 0,
						minH: 0,
						dir: useVerticalSplit ? "vertical" : "horizontal",
						size: activeSplit.size,
						minSize: activeSplit.minSize,
						maxSize: activeSplit.maxSize,
						onResize: view.Handler((ev) => {
							if (typeof ev.size !== "number" || !Number.isFinite(ev.size)) {
								return;
							}
							const extent = useVerticalSplit ? extentHeight : extentWidth;
							const nextRatio = clampNumber(ev.size / extent, 0, 1);
							if (useVerticalSplit) {
								state.verticalRatio = 1 - nextRatio;
							} else {
								state.sidebarRatio = nextRatio;
							}
							changed.Fire();
						}),
					},
					dockBottom
						? [previewPane, elementsPane]
						: [elementsPane, previewPane],
				);
			}
		}

		const composer = readOnly
			? null
			: ui.frame(
					{
						direction: "col",
						w: "full",
						px: placement === "inline" ? 12 : 16,
						py: 10,
						gap: 8,
						fill: "surface-1",
						border: "border-weak",
						borderSides: [1, 0, 0, 0],
					},
					[
						ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
							ui.icon("comment", { size: 13, color: "text-weak" }),
							ui.text("Feedback", {
								size: 12,
								weight: "semibold",
								color: "text-strong",
							}),
							ui.text("Type @ to reference an element", {
								size: 11,
								color: "text-weaker",
							}),
							ui.spacer(),
							removed.size > 0
								? ui.badge({
										text: `${effective.size} element${effective.size === 1 ? "" : "s"} hidden`,
										variant: "warning",
									})
								: null,
						]),
						ui.field({
							key: "design-comment-field",
							editor: commentEditor,
							label: "Design review comment",
							placeholder:
								"Describe changes… Type @ to reference an element, or click an element row.",
							multiline: true,
							minH: 56,
							w: "full",
							disabled: state.busy,
							keys: mentionKeysActive
								? ["ArrowUp", "ArrowDown", "Enter", "Tab", "Escape"]
								: undefined,
						}),
						mentionActive && mention
							? renderSuggestions(
									view,
									sessionId,
									model,
									removed,
									mention,
									suggestions,
									selectedSuggestion,
								)
							: null,
						ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
							ui.text(
								hasComment
									? "Clear the comment to accept, or request changes."
									: removed.size > 0
										? "Accepting keeps the filtered outline; removed elements are omitted."
										: "Accept the design or request changes.",
								{
									size: 11,
									color: "text-weaker",
									grow: 1,
									minW: 140,
									wrap: true,
								},
							),
							!readOnly && state.undoStack.length > 0
								? ui.button({
										text: "Undo removal",
										icon: "outline-undo",
										size: "small",
										variant: "ghost",
										disabled: state.busy,
										onPress: view.Handler(() => undoRemoval(sessionId)),
									})
								: null,
							ui.button({
								text: "Request Changes",
								icon: "comment",
								size: "small",
								variant: hasComment || removed.size > 0 ? "danger" : "outline",
								disabled: state.busy,
								help: "Ask the agent to revise the design",
								onPress: view.Handler(() =>
									finishDesign(sessionId, "request_changes", directory),
								),
							}),
							ui.button({
								text: "Accept",
								icon: "check",
								size: "small",
								variant: "primary",
								disabled: state.busy || hasComment,
								help: hasComment
									? "Clear the comment or request changes instead"
									: "Accept the design outline",
								onPress: view.Handler(() =>
									finishDesign(sessionId, "accept", directory),
								),
							}),
						]),
						state.error
							? ui.text(state.error, {
									size: 11,
									color: "status-danger",
									wrap: true,
								})
							: null,
					],
				);

		if (state.previewMaximized) {
			return ui.frame(
				{
					key: "design-preview-maximized",
					direction: "col",
					w: "full",
					h: placement === "inline" ? 700 : "full",
					minH: 0,
					fill: "bg-base",
					...(placement !== "overlay"
						? {
								focusable: true,
								keys: ["Escape"],
								onKey: view.Handler((ev) => {
									if (ev.keyName !== "Escape") return;
									state.previewMaximized = false;
									clearHover(state);
									changed.Fire();
								}),
							}
						: {}),
				},
				[previewPane],
			);
		}

		return ui.col(
			{
				w: "full",
				h: placement === "inline" ? INLINE_WORKSPACE_HEIGHT : "full",
				minH: 0,
				fill: "bg-base",
			},
			[summaryBlock, middle, composer],
		);
	}

	function renderFinishNotice(
		view: View,
		sessionId: string,
		directory: string | undefined,
		state: SessionDesignState,
		opts?: { showOpenHistory?: boolean },
	): UiNode | null {
		const notice = state.finishNotice;
		if (!notice) return null;
		const accepted = notice.decision === "accept";
		return ui.frame(
			{
				key: `design-finish-notice-${notice.reviewId}`,
				direction: "row",
				w: "full",
				px: 12,
				py: 8,
				gap: 8,
				align: "center",
				fill: accepted ? "status-success-bg" : "status-warning-bg",
				border: accepted ? "status-success" : "status-warning",
				borderWidth: 1,
				radius: 8,
			},
			[
				ui.icon(accepted ? "circle-check" : "comment", {
					size: 15,
					color: accepted ? "status-success" : "status-warning",
				}),
				ui.col({ grow: 1, minW: 0, gap: 2 }, [
					ui.row({ gap: 6, align: "center", wrap: true }, [
						ui.text(accepted ? "Design accepted" : "Changes requested", {
							size: 12,
							weight: "semibold",
							color: "text-strong",
						}),
						ui.badge({
							text: `${notice.stats.screens} screen${notice.stats.screens === 1 ? "" : "s"}`,
							variant: "neutral",
						}),
						ui.badge({
							text: `${notice.stats.elements} element${notice.stats.elements === 1 ? "" : "s"}`,
							variant: "neutral",
						}),
						notice.removedCount > 0
							? ui.badge({
									text: `${notice.removedCount} excluded`,
									variant: "warning",
								})
							: null,
					]),
					ui.text(
						accepted
							? "The accepted outline is ready to implement."
							: "The agent was asked to revise the design.",
						{ size: 11, color: "text-weak" },
					),
				]),
				opts?.showOpenHistory !== false
					? ui.button({
							key: "design-notice-history",
							text: "History",
							icon: "review",
							size: "small",
							variant: "outline",
							help: "Open design review history",
							onPress: view.Handler(() => {
								loadPending(sessionId, directory);
								Layout.OpenPanel(PANEL_ID, { sessionId });
							}),
						})
					: null,
				ui.iconButton({
					key: `dismiss-finish-notice-${notice.reviewId}`,
					icon: "close",
					label: "Dismiss design result",
					help: "Dismiss",
					size: "small",
					variant: "ghost",
					onPress: view.Handler(() => {
						state.finishNotice = null;
						changed.Fire();
					}),
				}),
			],
		);
	}

	function renderInlineError(
		view: View,
		sessionId: string,
		directory: string | undefined,
		state: SessionDesignState,
	): UiNode | null {
		if (!state.error) return null;
		return ui.frame(
			{
				key: "design-inline-error",
				direction: "row",
				w: "full",
				px: 12,
				py: 8,
				gap: 8,
				align: "center",
				fill: "status-danger-bg",
				border: "status-danger",
				borderWidth: 1,
				radius: 8,
			},
			[
				ui.icon("close", { size: 14, color: "status-danger" }),
				ui.text(state.error, {
					size: 12,
					color: "text-strong",
					grow: 1,
					minW: 0,
					wrap: true,
				}),
				ui.button({
					text: "Retry",
					icon: "refresh",
					size: "small",
					variant: "outline",
					onPress: view.Handler(() => loadPending(sessionId, directory)),
				}),
			],
		);
	}

	function renderHistoryList(
		view: View,
		sessionId: string,
		directory: string | undefined,
		state: SessionDesignState,
	): UiNode {
		const entries = [...state.history].reverse();
		const notice = renderFinishNotice(view, sessionId, directory, state, {
			showOpenHistory: false,
		});
		if (entries.length === 0) {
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
					notice,
					ui.icon("review", { size: 24, color: "icon-weak" }),
					ui.text("No pending design review for this session.", {
						size: 13,
						color: "text-weak",
					}),
					state.error
						? ui.text(state.error, { size: 12, color: "status-danger" })
						: null,
					ui.button({
						text: "Refresh",
						icon: "refresh",
						size: "small",
						variant: "ghost",
						onPress: view.Handler(() => loadPending(sessionId, directory)),
					}),
				],
			);
		}
		return ui.col(
			{
				w: "full",
				h: "full",
				grow: 1,
				minH: 0,
				fill: "bg-base",
			},
			[
				ui.frame(
					{
						direction: "row",
						w: "full",
						px: 16,
						py: 8,
						gap: 6,
						align: "center",
						fill: "surface-1",
						border: "border-weak",
						borderSides: [0, 0, 1, 0],
					},
					[
						ui.icon("review", { size: 14, color: "status-info" }),
						ui.text("Design history", {
							size: 12,
							weight: "semibold",
							color: "text-strong",
						}),
						ui.badge({ text: `${entries.length}`, variant: "neutral" }),
						ui.spacer(),
						state.error
							? ui.text(state.error, { size: 11, color: "status-danger" })
							: null,
						ui.iconButton({
							icon: "refresh",
							label: "Refresh design reviews",
							help: "Refresh",
							size: "small",
							variant: "ghost",
							onPress: view.Handler(() => loadPending(sessionId, directory)),
						}),
					],
				),
				ui.col(
					{
						w: "full",
						grow: 1,
						minH: 0,
						gap: 8,
						pad: 14,
						scrollY: true,
					},
					[
						notice,
						...entries.map((entry) => {
							const isNoticeEntry = state.finishNotice?.reviewId === entry.id;
							const acceptedNotice = state.finishNotice?.decision === "accept";
							return ui.frame(
								{
									key: `history-${entry.id}`,
									direction: "row",
									w: "full",
									px: 12,
									py: 10,
									gap: 10,
									align: "center",
									fill: isNoticeEntry
										? acceptedNotice
											? "status-success-bg"
											: "status-warning-bg"
										: "surface-1",
									hover: "surface-hover",
									border: isNoticeEntry
										? acceptedNotice
											? "status-success"
											: "status-warning"
										: "border-weak",
									borderWidth: isNoticeEntry ? 2 : 1,
									shadow: isNoticeEntry ? "raised" : undefined,
									radius: 8,
									help: "Open design snapshot",
									onPress: view.Handler(() =>
										fetchHistoryReview(sessionId, entry.id, directory, true),
									),
								},
								[
									ui.icon(
										entry.status === "accepted"
											? "circle-check"
											: entry.status === "changes_requested"
												? "comment"
												: entry.status === "cancelled"
													? "close"
													: "review",
										{
											size: 16,
											color:
												entry.status === "accepted"
													? "status-success"
													: entry.status === "changes_requested"
														? "status-warning"
														: "text-weak",
										},
									),
									ui.col({ grow: 1, minW: 0, gap: 3 }, [
										ui.row({ gap: 6, align: "center" }, [
											ui.badge({
												text: statusBadgeLabel(entry.status),
												variant: statusBadgeVariant(entry.status),
											}),
											ui.text(
												`${entry.stats.screens} screen${entry.stats.screens === 1 ? "" : "s"} · ${entry.stats.elements} element${entry.stats.elements === 1 ? "" : "s"}`,
												{ size: 11, color: "text-weak" },
											),
										]),
										ui.text(entry.summary.replace(/\s+/g, " ").trim(), {
											size: 12,
											color: "text-base",
											truncate: true,
										}),
									]),
									ui.icon("chevron-right", { size: 13, color: "text-weaker" }),
								],
							);
						}),
					],
				),
			],
		);
	}

	Server.OnEvent("rpc.design-review.changed").Connect((event) => {
		const data = event.data as { sessionID?: string } | undefined;
		const routed = Sessions.Routed();
		const targetId = data?.sessionID ?? routed?.id;
		if (targetId) loadPending(targetId, event.directory);
	});

	Sessions.RoutedChanged.Connect((session) => {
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
		id: "design-review-open",
		title: "Design Review: Open pending design",
		description: "Inspect or iterate on the current session's design mockup",
		group: "Review",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return;
			const state = getState(routed.id);
			state.expandedReviewId = null;
			clearViewing(state);
			clearHover(state);
			loadPending(routed.id, routed.directory);
			Layout.OpenPanel(PANEL_ID, { sessionId: routed.id });
		},
	});

	ctx.AddCommand({
		id: "design-review-toggle-maximize",
		title: "Design Review: Toggle Maximize",
		description: "Maximize or restore the active Design Review workspace",
		group: "Review",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return false;
			const state = getState(routed.id);
			if (!state.review && !state.viewingReview) return false;
			state.maximized = !state.maximized;
			clearHover(state);
			changed.Fire();
			return true;
		},
	});

	ctx.AddCommand({
		id: "design-review-toggle-preview-maximize",
		title: "Design Review: Toggle Preview Maximize",
		description:
			"Maximize or restore the GenUI preview in its current host space",
		group: "Review",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return false;
			const state = getState(routed.id);
			if (!state.review && !state.viewingReview) return false;
			state.previewMaximized = !state.previewMaximized;
			clearHover(state);
			changed.Fire();
			return true;
		},
	});

	ctx.AddSlot({
		id: "pending-design",
		at: "composer.before",
		order: 20,
		render: (view, props) => {
			if (props.draft) return null;
			const sessionId = props.sessionId ?? Sessions.Routed()?.id;
			if (!sessionId) return null;
			const state = getState(sessionId);
			if (!state.review && !state.loading && state.attempt === 0) {
				loadPending(sessionId, props.directory);
			}
			const review = state.review;
			if (!review) {
				if (
					Layout.PanelState(PANEL_ID, sessionId) === "visible" &&
					state.viewingReview === null
				) {
					return null;
				}
				return view.Memo(
					"design-review-inline-notice",
					`${sessionId}:${state.finishNotice?.reviewId ?? ""}:${state.finishNotice?.decision ?? ""}:${state.error}:${changed.Version()}`,
					() =>
						renderFinishNotice(view, sessionId, props.directory, state) ??
						renderInlineError(view, sessionId, props.directory, state),
				);
			}
			const isExpanded =
				!state.maximized && state.expandedReviewId === review.id;
			if (isExpanded) syncEditorsForSession(sessionId);
			const model = state.model ?? buildOutlineModel(review.source);
			const effective = effectiveRemovedIds(model, state.removed);
			const editorVersion = isExpanded
				? `${commentEditor.Version()}:${commentEditor.Focused()}`
				: "";
			const removedKey = [...state.removed].sort().join(",");
			const inlineNarrow = Layout.Narrow();
			const inlineWidth = inlineNarrow
				? INLINE_NARROW_WORKSPACE_WIDTH
				: INLINE_WORKSPACE_WIDTH;
			const inlineHeight = inlineContentHeight(
				review.summary,
				state.summaryCollapsed,
				inlineWidth,
			);
			return view.Memo(
				"design-review-banner",
				`${sessionId}:${review.id}:${isExpanded}:${inlineWidth}:${inlineHeight}:${state.previewWidth}:${state.elementsCollapsed}:${elementsDockKey(state)}:${state.sidebarRatio}:${state.verticalRatio}:${state.previewMaximized}:${state.selectedElementId ?? ""}:${state.hoveredElementId ?? ""}:${state.soloElementId ?? ""}:${state.copiedElementId ?? ""}:${state.summaryCollapsed}:${removedKey}:${state.undoStack.length}:${state.mentionIndex}:${state.mentionDismissedStart}:${state.busy}:${state.error}:${editorVersion}:${changed.Version()}`,
				() => {
					const header = ui.row(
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
											collapseInlineDesign(sessionId, review.id);
										} else {
											expandInlineDesign(sessionId, review.id, props.directory);
										}
									}),
								},
								[
									ui.text(isExpanded ? "▾" : "▸", {
										size: 12,
										color: "text-weak",
									}),
									ui.icon("review", { size: 14, color: "status-info" }),
									ui.text("Design review awaiting decision", {
										size: 12,
										weight: "semibold",
										color: "text-strong",
									}),
									ui.badge({
										text: `${model.stats.screens} screen${model.stats.screens === 1 ? "" : "s"}`,
										variant: "neutral",
									}),
									ui.badge({
										text: `${model.stats.elements} element${model.stats.elements === 1 ? "" : "s"}`,
										variant: "neutral",
									}),
									effective.size > 0
										? ui.badge({
												text: `${effective.size} hidden`,
												variant: "warning",
											})
										: null,
									ui.spacer(),
								],
							),
							ui.iconButton({
								icon: "outline-maximize",
								label: "Maximize design review",
								help: "Maximize design review",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									maximizeDesign(sessionId, review.id, props.directory);
								}),
							}),
							ui.iconButton({
								icon: "layout-right",
								label: "Open in sidebar",
								help: "Open in sidebar",
								size: "small",
								variant: "ghost",
								onPress: view.Handler(() => {
									openDesignInSidebar(sessionId, review.id, props.directory);
								}),
							}),
							ui.iconButton({
								icon: isExpanded ? "collapse" : "expand",
								label: isExpanded
									? "Collapse design review"
									: "Expand design review",
								help: isExpanded
									? "Collapse design review"
									: "Expand design review",
								size: "small",
								variant: isExpanded ? "ghost" : "primary",
								onPress: view.Handler(() => {
									if (isExpanded) {
										collapseInlineDesign(sessionId, review.id);
									} else {
										expandInlineDesign(sessionId, review.id, props.directory);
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
							header,
							isExpanded
								? ui.frame(
										{
											direction: "col",
											w: "full",
											border: "border-weak",
											borderSides: [1, 0, 0, 0],
										},
										[
											renderWorkspace(view, {
												sessionId,
												directory: props.directory,
												state,
												review,
												model,
												readOnly: false,
												placement: "inline",
												narrow: inlineNarrow,
												availableWidth: inlineWidth,
												availableHeight: inlineHeight,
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
		title: "Design Review",
		description:
			"Iterate on GenUI design mockups with element references and removals",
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
				!state.viewLoading &&
				state.attempt === 0
			) {
				loadPending(props.sessionId, props.directory);
			}
			const viewing = state.viewingReview;
			const review = viewing ?? state.review;
			const model = viewing ? state.viewingModel : state.model;
			const isExpandedInline = Boolean(
				review &&
					!state.maximized &&
					state.expandedReviewId === review.id &&
					!viewing,
			);
			const removedKey = [...state.removed].sort().join(",");
			const editorVersion = `${commentEditor.Version()}:${commentEditor.Focused()}`;
			return view.Memo(
				"design-review-panel",
				`${props.sessionId}:${props.width}:${props.height}:${state.loading}:${state.viewLoading}:${state.busy}:${state.error}:${Boolean(viewing)}:${isExpandedInline}:${state.maximized}:${review?.id ?? ""}:${review?.status ?? ""}:${state.history.length}:${state.previewWidth}:${state.elementsCollapsed}:${elementsDockKey(state)}:${state.sidebarRatio}:${state.verticalRatio}:${state.previewMaximized}:${state.selectedElementId ?? ""}:${state.hoveredElementId ?? ""}:${state.soloElementId ?? ""}:${state.copiedElementId ?? ""}:${state.finishNotice?.reviewId ?? ""}:${state.finishNotice?.decision ?? ""}:${state.summaryCollapsed}:${removedKey}:${state.undoStack.length}:${state.mentionIndex}:${state.mentionDismissedStart}:${editorVersion}:${changed.Version()}`,
				() => {
					if (state.viewLoading) {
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
								ui.text("Loading design snapshot…", {
									size: 13,
									color: "text-weak",
								}),
							],
						);
					}
					if (state.loading && !review) {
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
								ui.text("Checking pending design review…", {
									size: 13,
									color: "text-weak",
								}),
							],
						);
					}
					if (!review || !model) {
						return renderHistoryList(
							view,
							props.sessionId,
							props.directory,
							state,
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
									"This design review is currently expanded in the transcript.",
									{ size: 13, color: "text-weak" },
								),
								ui.button({
									text: "Move to Sidebar",
									icon: "layout-right",
									size: "small",
									variant: "primary",
									onPress: view.Handler(() => {
										openDesignInSidebar(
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
								ui.text("Design Review is maximized.", {
									size: 13,
									color: "text-weak",
								}),
								ui.button({
									text: "Restore to Sidebar",
									icon: "collapse",
									size: "small",
									variant: "primary",
									onPress: view.Handler(() => {
										state.maximized = false;
										clearHover(state);
										changed.Fire();
									}),
								}),
							],
						);
					}
					return renderWorkspace(view, {
						sessionId: props.sessionId,
						directory: props.directory,
						state,
						review,
						model,
						readOnly: Boolean(viewing),
						placement: "panel",
						narrow: props.width < 760,
						availableWidth: props.width,
						availableHeight: contentHeightExtent(
							props.height,
							state.summaryCollapsed,
							0,
						),
						onBack: viewing
							? () => {
									clearViewing(state);
									changed.Fire();
								}
							: undefined,
					});
				},
			);
		},
	});

	ctx.AddSlot({
		id: "transcript-design-summary",
		at: "session.message.footer",
		order: 16,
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
			return view.Memo(
				`design-review-msg-${props.messageId}`,
				`${matches.map((entry) => `${entry.id}:${entry.status}`).join("|")}:${changed.Version()}`,
				() =>
					ui.col(
						{ w: "full", gap: 6 },
						matches.map((entry) =>
							ui.frame(
								{
									key: `msg-design-${entry.id}`,
									direction: "row",
									w: "full",
									px: 12,
									py: 8,
									gap: 8,
									align: "center",
									fill: "surface-1",
									hover: "surface-hover",
									border: "border-weak",
									borderWidth: 1,
									radius: 8,
									help: "Open design snapshot",
									onPress: view.Handler(() => {
										fetchHistoryReview(props.sessionId, entry.id);
									}),
								},
								[
									ui.icon("review", { size: 14, color: "status-info" }),
									ui.badge({
										text: statusBadgeLabel(entry.status),
										variant: statusBadgeVariant(entry.status),
									}),
									ui.text("Design review", {
										size: 12,
										weight: "semibold",
										color: "text-strong",
									}),
									ui.text(
										`${entry.stats.screens} screen${entry.stats.screens === 1 ? "" : "s"} · ${entry.stats.elements} element${entry.stats.elements === 1 ? "" : "s"}`,
										{ size: 11, color: "text-weak" },
									),
									ui.text(entry.summary.replace(/\s+/g, " ").trim(), {
										size: 12,
										color: "text-weak",
										truncate: true,
										grow: 1,
										minW: 0,
									}),
									ui.icon("chevron-right", {
										size: 12,
										color: "text-weaker",
									}),
								],
							),
						),
					),
			);
		},
	});

	ctx.AddSlot({
		id: "maximized-design-review",
		at: "window.overlay",
		render: (view, props) => {
			const sessionId = props.sessionId ?? Sessions.Routed()?.id ?? "";
			const directory = props.directory ?? Sessions.Routed()?.directory ?? "";
			if (!sessionId) return null;
			const state = states.get(sessionId);
			if (!state?.maximized) return null;
			const viewing = state.viewingReview;
			const review = viewing ?? state.review;
			const model = viewing ? state.viewingModel : state.model;
			if (!review || !model) return null;
			syncEditorsForSession(sessionId);
			const session = Sessions.Get(sessionId) ?? Sessions.Routed();
			const sessionTitle = session?.title?.trim() || "Design Review";
			const projectPath = (session?.directory || directory).trim();
			const width = props.width ?? 1200;
			const height = props.height ?? 800;
			const removedKey = [...state.removed].sort().join(",");
			const editorVersion = `${commentEditor.Version()}:${commentEditor.Focused()}`;
			return view.Memo(
				"design-review-maximized",
				`${sessionId}:${sessionTitle}:${projectPath}:${width}:${height}:${state.busy}:${state.error}:${Boolean(viewing)}:${review.id}:${review.status ?? ""}:${state.previewWidth}:${state.elementsCollapsed}:${elementsDockKey(state)}:${state.sidebarRatio}:${state.verticalRatio}:${state.previewMaximized}:${state.selectedElementId ?? ""}:${state.hoveredElementId ?? ""}:${state.soloElementId ?? ""}:${state.copiedElementId ?? ""}:${state.summaryCollapsed}:${removedKey}:${state.undoStack.length}:${state.mentionIndex}:${state.mentionDismissedStart}:${editorVersion}:${changed.Version()}`,
				() =>
					ui.frame(
						{
							direction: "col",
							w: "full",
							h: "full",
							fill: "bg-base",
							focusable: true,
							keys: ["Escape"],
							onKey: view.Handler((ev) => {
								if (ev.keyName !== "Escape") return;
								if (state.previewMaximized) {
									state.previewMaximized = false;
								} else {
									state.maximized = false;
								}
								clearHover(state);
								changed.Fire();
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
								renderWorkspace(view, {
									sessionId,
									directory,
									state,
									review,
									model,
									readOnly: Boolean(viewing),
									placement: "overlay",
									narrow: width < 820,
									availableWidth: width,
									availableHeight: contentHeightExtent(
										height,
										state.summaryCollapsed,
										56,
									),
									onBack: viewing
										? () => {
												clearViewing(state);
												changed.Fire();
											}
										: undefined,
								}),
							]),
						],
					),
			);
		},
	});
}
