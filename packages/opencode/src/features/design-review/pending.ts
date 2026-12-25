import { randomUUID } from "node:crypto";
import {
	buildOutlineModel,
	CHAT_PROFILE,
	checkOutline,
	type DesignStats,
	filteredOutlineSource,
	type Issue,
	normalizeRemovedIds,
	removedElementDetails,
} from "../../../gui/design-review-model";
import type {
	Decision,
	DesignReview,
	DesignSummary,
	RemovedElement,
	ReviewStatus,
	request,
} from "./protocol";

export type DesignVerdict =
	| {
			status: "accepted";
			instruction: string;
			filteredSource: string;
			removedElements: RemovedElement[];
	  }
	| {
			status: "failed";
			instruction: string;
			issues?: readonly Issue[];
			comment?: string;
			filteredSource?: string;
			removedElements?: RemovedElement[];
	  };

const failed = (
	instruction: string,
	extra?: Partial<Extract<DesignVerdict, { status: "failed" }>>,
): DesignVerdict => ({
	status: "failed",
	instruction,
	...extra,
});

const MAX_SUMMARY = 4000;
const MAX_COMMENT = 4000;
const MAX_SOURCE_CHARS = 30_000;
const MAX_SOURCE_LINES = 400;
const MAX_REMOVED = 200;

// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject unsafe terminal/control input.
const unsafeControl = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u;

function validText(text: string, limit: number): boolean {
	const trimmed = text.trim();
	return (
		trimmed.length > 0 && text.length <= limit && !unsafeControl.test(text)
	);
}

function validMultiline(text: string, limit: number): boolean {
	return text.length <= limit && !unsafeControl.test(text);
}

function hasAllowedSourceText(source: string): boolean {
	return (
		source.trim().length > 0 &&
		source.length <= MAX_SOURCE_CHARS &&
		!unsafeControl.test(source) &&
		source.split("\n").length <= MAX_SOURCE_LINES
	);
}

function statsFor(source: string): DesignStats {
	return buildOutlineModel(source).stats;
}

type Entry = {
	review?: DesignReview;
	onUpdate?: (summary: DesignSummary) => void;
	stop: () => void;
	settle: (result: DesignVerdict, nextStatus?: ReviewStatus) => void;
	signal: AbortSignal;
};

interface HistoryRecord {
	review: DesignReview;
	summary: DesignSummary;
}

const MAX_HISTORY_PER_SESSION = 20;
const MAX_ARCHIVED_SESSIONS = 32;

export function pendingDesignReviews(changed: (sessionID: string) => void) {
	const entries = new Map<string, Entry>();
	const archives = new Map<string, HistoryRecord[]>();
	let closed = false;

	function toSummary(
		review: DesignReview,
		status: ReviewStatus,
	): DesignSummary {
		return {
			id: review.id,
			...(review.messageID ? { messageID: review.messageID } : {}),
			summary: review.summary,
			status,
			stats: statsFor(review.source),
		};
	}

	function upsertHistory(
		sessionID: string,
		review: DesignReview,
		status: ReviewStatus,
	): DesignSummary {
		const recordReview: DesignReview = { ...review, status };
		const summary = toSummary(recordReview, status);
		const list = archives.get(sessionID) ?? [];
		const idx = list.findIndex((item) => item.review.id === review.id);
		if (idx >= 0) {
			list[idx] = { review: recordReview, summary };
		} else {
			list.push({ review: recordReview, summary });
			if (list.length > MAX_HISTORY_PER_SESSION) {
				list.splice(0, list.length - MAX_HISTORY_PER_SESSION);
			}
		}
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
			input: typeof request.Type,
			signal: AbortSignal,
			isLocal: () => Promise<boolean> = async () => true,
			options?: {
				messageID?: string;
				onUpdate?: (summary: DesignSummary) => void;
			},
		): Promise<DesignVerdict> {
			if (closed || signal.aborted) return failed("Design review cancelled.");
			if (entries.has(sessionID) || entries.size >= 8) {
				return failed(
					"Too many pending design reviews; finish or cancel an existing review first.",
				);
			}
			const summary = input.summary.trim();
			if (!validText(input.summary, MAX_SUMMARY)) {
				return failed(
					"Provide a non-empty Markdown summary of the design (at most 4000 characters, no control characters).",
				);
			}
			if (!hasAllowedSourceText(input.source)) {
				return failed(
					`Provide a non-empty \`ui\` outline source (at most ${MAX_SOURCE_CHARS} characters and ${MAX_SOURCE_LINES} lines, no control characters).`,
				);
			}
			const issues = checkOutline(input.source, CHAT_PROFILE);
			if (issues.length > 0) {
				return failed(
					`Fix the \`ui\` outline and call design_review again:\n${issues
						.map((issue) => `- line ${issue.line}: ${issue.msg}`)
						.join("\n")}`,
					{ issues },
				);
			}

			const controller = new AbortController();
			const active = AbortSignal.any([signal, controller.signal]);
			const result = Promise.withResolvers<DesignVerdict>();
			const settle = (verdict: DesignVerdict, nextStatus?: ReviewStatus) => {
				if (entries.get(sessionID) !== entry) return;
				entries.delete(sessionID);
				active.removeEventListener("abort", entry.stop);
				if (entry.review) {
					const status: ReviewStatus =
						nextStatus ??
						(verdict.status === "accepted" ? "accepted" : "cancelled");
					const updated: DesignReview = { ...entry.review, status };
					entry.review = updated;
					const summaryRecord = upsertHistory(sessionID, updated, status);
					entry.onUpdate?.(summaryRecord);
					changed(sessionID);
				}
				result.resolve(verdict);
			};
			const entry: Entry = {
				signal: active,
				onUpdate: options?.onUpdate,
				stop: () => {
					controller.abort();
					settle(
						failed("Design review was cancelled before a decision."),
						"cancelled",
					);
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
						failed(
							"The session is not available in this design review's workspace.",
						),
					);
					return result.promise;
				}
				const review: DesignReview = {
					id: randomUUID(),
					...(options?.messageID ? { messageID: options.messageID } : {}),
					status: "pending",
					summary,
					source: input.source,
					removed: [],
					comment: "",
				};
				entry.review = review;
				const summaryRecord = upsertHistory(sessionID, review, "pending");
				entry.onUpdate?.(summaryRecord);
				changed(sessionID);
			} catch (error) {
				settle(
					failed(
						error instanceof Error
							? error.message
							: "Unable to start design review.",
					),
				);
			}
			return result.promise;
		},
		get(sessionID: string) {
			return entries.get(sessionID)?.review ?? null;
		},
		history(sessionID: string): readonly DesignSummary[] {
			return (archives.get(sessionID) ?? []).map((item) => item.summary);
		},
		getReview(sessionID: string, reviewID: string): DesignReview | null {
			const live = entries.get(sessionID)?.review;
			if (live?.id === reviewID) return live;
			return (
				archives.get(sessionID)?.find((item) => item.review.id === reviewID)
					?.review ?? null
			);
		},
		finish(
			sessionID: string,
			reviewID: string,
			decision: Decision,
			comment: string,
			removed: readonly string[],
		) {
			const entry = current(sessionID, reviewID);
			if (!entry?.review) {
				return { error: "Design review is no longer pending in this session." };
			}
			const text = comment.trim();
			if (text && !validMultiline(comment, MAX_COMMENT)) {
				return {
					error:
						"Comment exceeds 4000 characters or contains control characters.",
				};
			}
			if (decision === "accept" && text.length > 0) {
				return {
					error:
						"Clear the comment before accepting the design, or request changes.",
				};
			}
			if (removed.length > MAX_REMOVED) {
				return { error: "Too many removed elements." };
			}
			const model = buildOutlineModel(entry.review.source);
			const uniqueRemoved = [...new Set(removed)];
			if (uniqueRemoved.some((id) => !model.byId.has(id))) {
				return {
					error:
						"One or more removed elements do not match the current outline.",
				};
			}
			const removedIds = normalizeRemovedIds(model, uniqueRemoved);
			const filteredSource = filteredOutlineSource(model, removedIds);
			const removedElements = removedElementDetails(model, removedIds);

			if (decision === "accept") {
				entry.review = {
					...entry.review,
					status: "accepted",
					removed: removedIds,
					comment: "",
				};
				entry.settle(
					{
						status: "accepted",
						instruction:
							"The developer accepted this design outline. Implement the accepted filtered outline; elements listed as removed are intentionally excluded.",
						filteredSource,
						removedElements,
					},
					"accepted",
				);
				return {};
			}

			entry.review = {
				...entry.review,
				status: "changes_requested",
				removed: removedIds,
				comment: text,
			};
			entry.settle(
				{
					status: "failed",
					instruction:
						text.length > 0 || removedElements.length > 0
							? "The developer requested changes to this design mockup. Revise the outline using the comment and removed elements, then call design_review again for another review."
							: "The developer requested changes to this design mockup without specific notes. Revise the outline, then call design_review again for another review.",
					comment: text,
					filteredSource,
					removedElements,
				},
				"changes_requested",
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
			for (const entry of entries.values()) {
				entry.review = undefined;
				entry.stop();
			}
			archives.clear();
		},
	};
}
