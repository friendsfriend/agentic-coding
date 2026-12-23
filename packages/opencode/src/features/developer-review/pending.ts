import { randomUUID } from "node:crypto";
import {
	type Anchor,
	diffRows,
	anchorKey as key,
	type Note,
	type RangeNote,
	type Review,
	type ReviewFileMeta,
	type ReviewFilePatch,
	type ReviewMeta,
	type ReviewStatus,
	type ReviewSummary,
	type request,
	splitPatchBlocks,
	summarizeReviewFile,
} from "./protocol";
import { capture } from "./snapshot";

type Verdict =
	| { status: "accepted"; action?: "create_pr"; instruction?: string }
	| {
			status: "failed";
			instruction: string;
			findings?: readonly (Note | RangeNote)[];
	  };
const failed = (instruction: string): Verdict => ({
	status: "failed",
	instruction,
});
const validText = (text: string, limit = Infinity) =>
	text.trim().length > 0 &&
	text.length <= limit &&
	// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject unsafe terminal input.
	!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/u.test(text);
type Entry = {
	review?: Review;
	fileMetas?: readonly ReviewFileMeta[];
	anchors?: Map<string, { anchor: Anchor; hunk: object; index: number }>;
	onUpdate?: (summary: ReviewSummary) => void;
	stop: () => void;
	settle: (result: Verdict, nextStatus?: ReviewStatus) => void;
	signal: AbortSignal;
};

interface HistoryRecord {
	review: Review;
	fileMetas: readonly ReviewFileMeta[];
	summary: ReviewSummary;
}

const MAX_HISTORY_PER_SESSION = 20;
const MAX_ARCHIVED_SESSIONS = 32;

export function pendingReviews(changed: (sessionID: string) => void) {
	const entries = new Map<string, Entry>();
	const archives = new Map<string, HistoryRecord[]>();
	let closed = false;

	function toReviewMeta(
		rev: Review,
		fileMetas: readonly ReviewFileMeta[],
	): ReviewMeta {
		return {
			id: rev.id,
			...(rev.messageID ? { messageID: rev.messageID } : {}),
			...(rev.status ? { status: rev.status } : {}),
			scope: rev.scope,
			baseline: rev.baseline,
			summary: rev.summary,
			files: fileMetas,
			annotations: rev.annotations,
			comments: rev.comments,
		};
	}

	function toSummary(
		rev: Review,
		fileMetas: readonly ReviewFileMeta[],
		status: ReviewStatus,
	): ReviewSummary {
		let additions = 0;
		let deletions = 0;
		for (const file of fileMetas) {
			additions += file.additions;
			deletions += file.deletions;
		}
		return {
			id: rev.id,
			...(rev.messageID ? { messageID: rev.messageID } : {}),
			scope: rev.scope,
			summary: rev.summary,
			status,
			stats: {
				files: fileMetas.length,
				additions,
				deletions,
				annotations: rev.annotations.length,
				comments: rev.comments.length,
			},
		};
	}

	function upsertHistory(
		sessionID: string,
		rev: Review,
		fileMetas: readonly ReviewFileMeta[],
		status: ReviewStatus,
	): ReviewSummary {
		const recordReview: Review = { ...rev, status };
		const summary = toSummary(recordReview, fileMetas, status);
		const list = archives.get(sessionID) ?? [];
		const idx = list.findIndex((item) => item.review.id === rev.id);
		if (idx >= 0) {
			list[idx] = { review: recordReview, fileMetas, summary };
		} else {
			list.push({ review: recordReview, fileMetas, summary });
			if (list.length > MAX_HISTORY_PER_SESSION) {
				list.splice(0, list.length - MAX_HISTORY_PER_SESSION);
			}
		}
		// Refresh insertion order for LRU eviction across sessions.
		archives.delete(sessionID);
		archives.set(sessionID, list);
		while (archives.size > MAX_ARCHIVED_SESSIONS) {
			const oldest = archives.keys().next().value;
			if (oldest === undefined) break;
			archives.delete(oldest);
		}
		return summary;
	}

	function current(sessionID: string, reviewID: string) {
		const entry = entries.get(sessionID);
		return entry?.review?.id === reviewID && !entry.signal.aborted
			? entry
			: undefined;
	}
	return {
		async run(
			sessionID: string,
			cwd: string,
			input: typeof request.Type,
			signal: AbortSignal,
			isLocal: () => Promise<boolean> = async () => true,
			options?: {
				messageID?: string;
				onUpdate?: (summary: ReviewSummary) => void;
			},
		): Promise<Verdict> {
			if (closed || signal.aborted) return failed("Review cancelled.");
			if (entries.has(sessionID) || entries.size >= 8)
				return failed(
					"Too many pending reviews; finish or cancel an existing review first.",
				);
			const summary = input.summary.trim();
			const annotations = input.annotations ?? [];
			if (
				!validText(summary, 4000) ||
				annotations.length > 20 ||
				annotations.some(
					(note) => !validText(note.text, 200) || /[\n\t]/.test(note.text),
				)
			)
				return failed(
					"Provide a non-empty summary (at most 4000 characters) and at most 20 short single-line annotations.",
				);
			const controller = new AbortController();
			const active = AbortSignal.any([signal, controller.signal]);
			const result = Promise.withResolvers<Verdict>();
			const settle = (verdict: Verdict, nextStatus?: ReviewStatus) => {
				if (entries.get(sessionID) !== entry) return;
				entries.delete(sessionID);
				active.removeEventListener("abort", entry.stop);
				if (entry.review) {
					const status: ReviewStatus =
						nextStatus ??
						(verdict.status === "accepted"
							? "accepted"
							: verdict.findings?.length
								? "changes_requested"
								: "cancelled");
					const fileMetas =
						entry.fileMetas ?? entry.review.files.map(summarizeReviewFile);
					const summaryRecord = upsertHistory(
						sessionID,
						entry.review,
						fileMetas,
						status,
					);
					entry.onUpdate?.(summaryRecord);
				}
				result.resolve(verdict);
				if (entry.review) changed(sessionID);
			};
			const entry: Entry = {
				signal: active,
				onUpdate: options?.onUpdate,
				stop: () => {
					controller.abort();
					settle(failed("Review cancelled."), "cancelled");
				},
				settle,
			};
			entries.set(sessionID, entry);
			active.addEventListener("abort", entry.stop, { once: true });
			try {
				// Reserve before lookup so a move/delete can invalidate even a stale positive response.
				const local = await Promise.race([isLocal(), result.promise]);
				if (active.aborted) return result.promise;
				if (local !== true) {
					settle(
						failed("The session is not available in this review's worktree."),
					);
					return result.promise;
				}
				const snapshot = await capture(
					cwd,
					input.mode,
					input.branchOff,
					active,
				);
				if (active.aborted) return result.promise;
				const anchors: NonNullable<Entry["anchors"]> = new Map();
				for (const file of snapshot.files) {
					for (const block of splitPatchBlocks(file.patch)) {
						const hunks = new Map<number, object>();
						for (const [index, row] of diffRows(file.path, block).entries()) {
							if (!row.anchor) continue;
							const hunk = hunks.get(row.hunk) ?? {};
							hunks.set(row.hunk, hunk);
							anchors.set(key(row.anchor), { anchor: row.anchor, hunk, index });
						}
					}
				}
				if (
					annotations.some((annotation) => !anchors.has(key(annotation.anchor)))
				) {
					settle(
						failed(
							"An agent annotation does not match an exact captured diff line.",
						),
					);
				} else {
					const fileMetas = snapshot.files.map(summarizeReviewFile);
					entry.anchors = anchors;
					entry.fileMetas = fileMetas;
					entry.review = {
						id: randomUUID(),
						...(options?.messageID ? { messageID: options.messageID } : {}),
						status: "pending",
						scope:
							input.mode === "direct"
								? "Uncommitted checkout changes"
								: "Checkout changes since feature branch-off",
						baseline: snapshot.baseline,
						summary,
						files: snapshot.files,
						annotations,
						comments: [],
					};
					const summaryRecord = upsertHistory(
						sessionID,
						entry.review,
						fileMetas,
						"pending",
					);
					entry.onUpdate?.(summaryRecord);
					changed(sessionID);
				}
			} catch (error) {
				settle(
					failed(
						error instanceof Error
							? error.message
							: "Unable to capture review.",
					),
				);
			}
			return result.promise;
		},
		get(sessionID: string) {
			return entries.get(sessionID)?.review ?? null;
		},
		getMeta(sessionID: string): ReviewMeta | null {
			const entry = entries.get(sessionID);
			if (!entry?.review) return null;
			const fileMetas =
				entry.fileMetas ?? entry.review.files.map(summarizeReviewFile);
			return toReviewMeta(entry.review, fileMetas);
		},
		history(sessionID: string): readonly ReviewSummary[] {
			return (archives.get(sessionID) ?? []).map((item) => item.summary);
		},
		getReview(sessionID: string, reviewID: string): Review | null {
			const live = entries.get(sessionID)?.review;
			if (live?.id === reviewID) return live;
			return (
				archives.get(sessionID)?.find((item) => item.review.id === reviewID)
					?.review ?? null
			);
		},
		getReviewMeta(sessionID: string, reviewID: string): ReviewMeta | null {
			const live = entries.get(sessionID);
			if (live?.review?.id === reviewID) {
				const fileMetas =
					live.fileMetas ?? live.review.files.map(summarizeReviewFile);
				return toReviewMeta(live.review, fileMetas);
			}
			const archived = archives
				.get(sessionID)
				?.find((item) => item.review.id === reviewID);
			return archived
				? toReviewMeta(archived.review, archived.fileMetas)
				: null;
		},
		getFilePatch(
			sessionID: string,
			reviewID: string,
			path: string,
		): ReviewFilePatch | null {
			const rev =
				entries.get(sessionID)?.review?.id === reviewID
					? entries.get(sessionID)?.review
					: archives.get(sessionID)?.find((item) => item.review.id === reviewID)
							?.review;
			if (!rev) return null;
			const file = rev.files.find((item) => item.path === path);
			return file ? { path: file.path, patch: file.patch } : null;
		},
		comment(sessionID: string, reviewID: string, note: Note | RangeNote) {
			const entry = current(sessionID, reviewID);
			if (!entry?.review)
				return { error: "Review is no longer pending in this session." };
			const { text } = note;
			if (!validText(text) || entry.review.comments.length >= 50)
				return {
					error:
						"Comment is empty, unsafe, or exceeds the review's comment count limit.",
				};
			let saved: Note | RangeNote;
			if ("range" in note) {
				const start = entry.anchors?.get(key(note.range.start));
				const end = entry.anchors?.get(key(note.range.end));
				if (
					!start ||
					!end ||
					start.hunk !== end.hunk ||
					start.index === end.index
				)
					return {
						error: "Select multiple frozen diff lines within one hunk.",
					};
				const [first, last] =
					start.index < end.index ? [start, end] : [end, start];
				saved = { text, range: { start: first.anchor, end: last.anchor } };
			} else {
				const anchor =
					note.anchor && entry.anchors?.get(key(note.anchor))?.anchor;
				if (!anchor)
					return { error: "Comment targets an invalid frozen diff line." };
				saved = { text, anchor };
			}
			entry.review = {
				...entry.review,
				comments: [...entry.review.comments, saved],
			};
			const fileMetas =
				entry.fileMetas ?? entry.review.files.map(summarizeReviewFile);
			const summaryRecord = upsertHistory(
				sessionID,
				entry.review,
				fileMetas,
				"pending",
			);
			entry.onUpdate?.(summaryRecord);
			changed(sessionID);
			return {};
		},
		finish(sessionID: string, reviewID: string, draft?: string) {
			const entry = current(sessionID, reviewID);
			if (!entry?.review)
				return { error: "Review is no longer pending in this session." };
			const text = draft?.trim() ? draft : undefined;
			if (text && (!validText(text) || entry.review.comments.length >= 50))
				return { error: "General feedback exceeds the review limits." };
			const findings = text
				? [...entry.review.comments, { text }]
				: entry.review.comments;
			if (text) {
				entry.review = {
					...entry.review,
					comments: [...entry.review.comments, { text }],
				};
			}
			entry.settle(
				findings.length
					? {
							status: "failed",
							instruction:
								"Address the developer findings before requesting another review.",
							findings,
						}
					: { status: "accepted" },
				findings.length ? "changes_requested" : "accepted",
			);
			return {};
		},
		finishAndCreatePR(sessionID: string, reviewID: string) {
			const entry = current(sessionID, reviewID);
			if (!entry?.review)
				return { error: "Review is no longer pending in this session." };
			if (entry.review.comments.length > 0) {
				return {
					error:
						"Remove or submit comments as changes requested instead of approving to create a PR.",
				};
			}
			entry.settle(
				{
					status: "accepted",
					action: "create_pr",
					instruction:
						"The developer approved this review and requested opening a pull request / merge request remotely (follow the repository's Git delivery and publication confirmation rules).",
				},
				"accepted",
			);
			return {};
		},
		cancel(sessionID: string) {
			entries.get(sessionID)?.stop();
		},
		forget(sessionID: string) {
			const live = entries.get(sessionID);
			if (live) {
				live.review = undefined;
				live.stop();
			}
			archives.delete(sessionID);
		},
		close() {
			closed = true;
			for (const entry of entries.values()) entry.stop();
			archives.clear();
		},
	};
}
