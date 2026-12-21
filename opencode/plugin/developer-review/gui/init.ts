import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import {
	type Anchor,
	anchorKey,
	buildFileTree,
	buildSplitRows,
	type DiffRow,
	type FileFilter,
	fileFeedbackCounts,
	filterReviewFiles,
	formatAnchor,
	isRangeNote,
	type ParsedFile,
	parseReviewFile,
	type Review,
	type ReviewAnnotation,
	type ReviewComment,
	resolveSelectionSpan,
} from "./model";

interface SessionReviewState {
	attempt: number;
	loading: boolean;
	review: Review | null;
	parsedFiles: ParsedFile[];
	selectedFile: string;
	viewMode: "unified" | "split";
	fileFilter: FileFilter;
	treeWidth: number;
	narrowTreeHeight: number;
	generalCollapsed: boolean;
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

const RPC_ID = "developer-review";
const ROW_STEP_PX = 20;

export default plugin.defineWindow((ctx) => {
	const Layout = ctx.GetService("Layout");
	const Server = ctx.GetService("Server");
	const Sessions = ctx.GetService("Sessions");
	const Toast = ctx.GetService("Toast");
	const changed = ctx.CreateSignal();

	const generalEditor = ctx.CreateEditor("");
	const inlineEditor = ctx.CreateEditor("");
	let activeEditorSessionId = "";
	const states = new Map<string, SessionReviewState>();
	const openedReviews = new Set<string>();

	function getState(sessionId: string): SessionReviewState {
		let state = states.get(sessionId);
		if (!state) {
			state = {
				attempt: 0,
				loading: false,
				review: null,
				parsedFiles: [],
				selectedFile: "",
				viewMode: "unified",
				fileFilter: "all",
				treeWidth: 260,
				narrowTreeHeight: 190,
				generalCollapsed: false,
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

	function applyReview(
		sessionId: string,
		state: SessionReviewState,
		next: Review | null,
	) {
		const previousId = state.review?.id;
		state.review = next;
		state.loading = false;
		state.error = "";
		if (!next) {
			state.parsedFiles = [];
			state.selectedFile = "";
			clearSelection(state);
			state.generalDraft = "";
			state.inlineDraft = "";
			if (activeEditorSessionId === sessionId) {
				generalEditor.SetText("");
				inlineEditor.SetText("");
			}
			return;
		}
		state.parsedFiles = next.files.map(parseReviewFile);
		if (
			!state.selectedFile ||
			!state.parsedFiles.some((file) => file.path === state.selectedFile)
		) {
			state.selectedFile = state.parsedFiles[0]?.path ?? "";
		}
		if (previousId !== next.id) {
			clearSelection(state);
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
				Layout.OpenPanel("main", { sessionId });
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
			state.review = null;
			changed.Fire();
			return;
		}
		state.loading = true;
		changed.Fire();
		task.spawn(async () => {
			const res = await Server.RpcAsync(
				RPC_ID,
				"pending",
				{ sessionID: sessionId },
				rpcOptions(sessionId, directory),
			);
			const current = getState(sessionId);
			if (current.attempt !== attempt) return;
			if (!res.ok) {
				current.loading = false;
				current.error = res.error ?? "Unable to load pending review.";
				changed.Fire();
				return;
			}
			const raw = unwrapRpcOutput(res.json) as
				| Partial<Review>
				| null
				| undefined;
			const valid =
				raw &&
				typeof raw === "object" &&
				typeof raw.id === "string" &&
				Array.isArray(raw.files) &&
				Array.isArray(raw.annotations) &&
				Array.isArray(raw.comments)
					? (raw as Review)
					: null;
			applyReview(sessionId, current, valid);
			changed.Fire();
		});
	}

	function submitInlineComment(
		sessionId: string,
		file: ParsedFile,
		directory?: string,
	) {
		const state = getState(sessionId);
		const review = state.review;
		const span = resolveSelectionSpan(
			file.rows,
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

	Server.OnEvent("rpc.developer-review.changed").Connect((event) => {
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
		id: "open",
		title: "Developer Review: Open pending review",
		description: "Inspect the current session's frozen developer review",
		group: "Review",
		requiresSession: true,
		run: () => {
			const routed = Sessions.Routed();
			if (!routed) return;
			loadPending(routed.id, routed.directory);
			Layout.OpenPanel("main", { sessionId: routed.id });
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
			return view.Memo(
				"dev-review-banner",
				`${sessionId}:${review.id}:${review.comments.length}:${changed.Version()}`,
				() =>
					ui.frame(
						{
							direction: "row",
							w: "full",
							px: 12,
							py: 8,
							gap: 8,
							align: "center",
							fill: "status-info-bg",
							border: "border-base",
							borderWidth: 1,
							radius: 8,
						},
						[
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
							review.comments.length > 0
								? ui.badge({
										text: `${review.comments.length} comment${review.comments.length === 1 ? "" : "s"}`,
										variant: "accent",
									})
								: null,
							ui.spacer(),
							ui.button({
								text: "Open Review",
								size: "small",
								variant: "primary",
								onPress: view.Handler(() => {
									Layout.OpenPanel("main", { sessionId });
								}),
							}),
						],
					),
			);
		},
	});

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
	): UiNode[] {
		const out: UiNode[] = [];
		const seen = new Set<string>();
		let showComposerHere = false;

		for (const row of rowsInBand) {
			const rowAnchor = row.anchor;
			if (!rowAnchor) continue;
			const key = anchorKey(rowAnchor);
			if (seen.has(key)) continue;
			seen.add(key);

			for (const ann of annotationsByKey.get(key) ?? []) {
				out.push(
					ui.row({ w: "full", px: 10, py: 4 }, [
						ui.frame(
							{
								direction: "row",
								w: "full",
								px: 12,
								py: 8,
								gap: 8,
								align: "center",
								fill: "status-info-bg",
								border: "status-info",
								borderWidth: 1,
								radius: 6,
							},
							[
								ui.icon("info", { size: 13, color: "status-info" }),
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
				out.push(
					ui.row({ w: "full", px: 10, py: 4 }, [
						ui.frame(
							{
								direction: "row",
								w: "full",
								px: 12,
								py: 8,
								gap: 8,
								align: "center",
								fill: "status-warning-bg",
								border: "status-warning",
								borderWidth: 1,
								radius: 6,
							},
							[
								ui.icon("review", { size: 13, color: "status-warning" }),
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
			out.push(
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

		const span = resolveSelectionSpan(
			file.rows,
			state.draftStart,
			state.draftEnd,
		);
		const isRowSelected = (row: DiffRow) =>
			Boolean(
				span &&
					row.anchor &&
					row.index >= span.minIndex &&
					row.index <= span.maxIndex,
			);

		const children: UiNode[] = [];

		if (state.viewMode === "split") {
			const splitRows = buildSplitRows(file.rows);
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

			for (const entry of splitRows) {
				if (entry.banner) {
					if (entry.banner.kind === "meta") continue;
					children.push(
						ui.row(
							{
								w: "full",
								px: 10,
								py: 3,
								fill: "surface-2",
							},
							[
								ui.text(entry.banner.text, {
									size: 11,
									mono: true,
									color: "text-weak",
									wrap: true,
								}),
							],
						),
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
					const handlers = bindRowSelection(view, state, row, list, idx);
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

				children.push(
					ui.row({ w: "full", gap: 1, fill: "border-weak" }, [
						renderHalf(entry.left, "old"),
						renderHalf(entry.right, "new"),
					]),
				);

				const bandRows: DiffRow[] = [];
				if (entry.left) bandRows.push(entry.left);
				if (entry.right && entry.right !== entry.left) {
					bandRows.push(entry.right);
				}
				if (bandRows.length > 0) {
					children.push(
						...renderInlineNotesAndComposer(
							view,
							sessionId,
							directory,
							state,
							file,
							bandRows,
							annotationsByKey,
							commentsByKey,
							span,
						),
					);
				}
			}
		} else {
			const selectableRows = file.rows.filter((row) => Boolean(row.anchor));
			const selectableIdxMap = new Map<number, number>();
			selectableRows.forEach((row, idx) => {
				selectableIdxMap.set(row.index, idx);
			});

			for (const row of file.rows) {
				if (row.kind === "meta") continue;
				const rowAnchor = row.anchor;
				const { fill, color } = rowColors(row.kind, isRowSelected(row));
				const idx = selectableIdxMap.get(row.index) ?? -1;
				const handlers = bindRowSelection(
					view,
					state,
					row,
					selectableRows,
					idx,
				);
				children.push(
					ui.row(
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
					),
				);

				if (rowAnchor) {
					children.push(
						...renderInlineNotesAndComposer(
							view,
							sessionId,
							directory,
							state,
							file,
							[row],
							annotationsByKey,
							commentsByKey,
							span,
						),
					);
				}
			}
		}

		return ui.col({ w: "full", grow: 1, scrollY: true }, children);
	}

	ctx.AddPanel({
		id: "main",
		title: "Developer Review",
		description: "Inspect frozen changes and submit review feedback",
		icon: "review",
		wide: true,
		launcher: true,
		render: (view, props) => {
			const state = getState(props.sessionId);
			syncEditorsForSession(props.sessionId);
			if (!state.review && !state.loading && state.attempt === 0) {
				loadPending(props.sessionId, props.directory);
			}
			const review = state.review;
			const generalText = generalEditor.Text();
			const editorVersions = `${generalEditor.Version()}:${inlineEditor.Version()}`;
			const draftKey = `${state.draftStart ? anchorKey(state.draftStart) : ""}:${state.draftEnd ? anchorKey(state.draftEnd) : ""}:${state.dragging}`;
			const collapsedKey = [...state.collapsedDirs].sort().join(",");
			return view.Memo(
				"dev-review-panel",
				`${props.sessionId}:${props.width}:${state.loading}:${state.busy}:${state.error}:${review?.id ?? ""}:${review?.comments.length ?? 0}:${state.selectedFile}:${state.viewMode}:${state.fileFilter}:${state.treeWidth}:${state.narrowTreeHeight}:${state.generalCollapsed}:${collapsedKey}:${draftKey}:${editorVersions}:${changed.Version()}`,
				() => {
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

					const counts = fileFeedbackCounts(review);
					const totalAdd = state.parsedFiles.reduce(
						(sum, file) => sum + file.additions,
						0,
					);
					const totalDel = state.parsedFiles.reduce(
						(sum, file) => sum + file.deletions,
						0,
					);
					const generalComments = review.comments.filter(
						(comment) => !isRangeNote(comment) && !comment.anchor,
					);
					const willRequestChanges =
						review.comments.length > 0 || generalText.trim().length > 0;
					const filteredFiles = filterReviewFiles(
						state.parsedFiles,
						counts,
						state.fileFilter,
					);
					const selected =
						filteredFiles.find((file) => file.path === state.selectedFile) ??
						state.parsedFiles.find(
							(file) => file.path === state.selectedFile,
						) ??
						filteredFiles[0] ??
						state.parsedFiles[0];
					const narrow = props.width < 680;
					const treeEntries = buildFileTree(filteredFiles, state.collapsedDirs);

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
							ui.col(
								{
									w: "full",
									grow: 1,
									minH: 0,
									gap: 1,
									px: 6,
									py: 6,
									scrollY: true,
								},
								treeEntries.length === 0
									? [
											ui.col(
												{
													w: "full",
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
											),
										]
									: treeEntries.map((entry) => {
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
														state.selectedFile = file.path;
														clearSelection(state);
														changed.Fire();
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
										}),
							),
						],
					);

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
											ui.segmented({
												value: state.viewMode,
												items: [
													{ id: "unified", label: "Unified" },
													{ id: "split", label: "Split" },
												],
												onChange: view.Handler((ev) => {
													state.viewMode =
														ev.value === "split" ? "split" : "unified";
													changed.Fire();
												}),
											}),
										],
									),
									renderDiffFile(
										view,
										props.sessionId,
										props.directory,
										state,
										review,
										selected,
									),
								]
							: [
									ui.col(
										{
											w: "full",
											grow: 1,
											align: "center",
											justify: "center",
										},
										[
											ui.text("Select a file to inspect its changes.", {
												size: 12,
												color: "text-weak",
											}),
										],
									),
								],
					);

					return ui.col({ w: "full", h: "full", fill: "bg-base" }, [
						// Header & collapsible overview section
						ui.frame(
							{
								direction: "col",
								w: "full",
								px: 20,
								py: 12,
								gap: 12,
								fill: "surface-1",
								border: "border-weak",
								borderSides: [0, 0, 1, 0],
							},
							[
								ui.row({ w: "full", gap: 8, align: "center" }, [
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
									state.generalCollapsed
										? ui.button({
												text: willRequestChanges ? "Request Changes" : "Accept",
												size: "small",
												variant: willRequestChanges ? "danger" : "primary",
												disabled: state.busy,
												onPress: view.Handler(() =>
													finishReview(props.sessionId, props.directory),
												),
											})
										: null,
								]),
								state.error
									? ui.text(state.error, {
											size: 12,
											color: "status-danger",
										})
									: null,
								state.generalCollapsed
									? null
									: ui.col({ w: "full", px: 8, gap: 12, pt: 2 }, [
											ui.markdown({
												source: review.summary,
												size: "small",
												w: "full",
											}),
											ui.field({
												editor: generalEditor,
												placeholder:
													"General feedback draft (leave empty to accept, or type to request changes)…",
												multiline: true,
												minH: 68,
												w: "full",
											}),
											...generalComments.map((note) =>
												ui.row({ w: "full", gap: 8, align: "start" }, [
													ui.badge({ text: "General", variant: "accent" }),
													ui.markdown({
														source: note.text,
														size: "small",
														grow: 1,
														minW: 0,
													}),
												]),
											),
											ui.row({ w: "full", justify: "end" }, [
												ui.button({
													text: willRequestChanges
														? "Request Changes"
														: "Accept",
													size: "small",
													variant: willRequestChanges ? "danger" : "primary",
													disabled: state.busy,
													onPress: view.Handler(() =>
														finishReview(props.sessionId, props.directory),
													),
												}),
											]),
										]),
							],
						),
						// Resizable body
						ui.splitPane(
							{
								w: "full",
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
						),
					]);
				},
			);
		},
	});
});
