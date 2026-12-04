import { randomUUID } from "node:crypto";
import {
	type Anchor,
	diffRows,
	anchorKey as key,
	type Note,
	type RangeNote,
	type Review,
	type request,
	splitPatchBlocks,
} from "./protocol";
import { capture } from "./snapshot";

type Verdict =
	| { status: "accepted" }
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
	anchors?: Map<string, { anchor: Anchor; hunk: object; index: number }>;
	stop: () => void;
	settle: (result: Verdict) => void;
	signal: AbortSignal;
};

export function pendingReviews(changed: (sessionID: string) => void) {
	const entries = new Map<string, Entry>();
	let closed = false;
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
		): Promise<Verdict> {
			if (closed || signal.aborted) return failed("Review cancelled.");
			if (entries.has(sessionID) || entries.size >= 8)
				return failed(
					"Too many pending reviews; finish or cancel an existing review first.",
				);
			const summary = input.summary.trim();
			const annotations = input.annotations ?? [];
			if (
				!validText(summary, 300) ||
				/[\n\t]/.test(summary) ||
				annotations.length > 20 ||
				annotations.some(
					(note) => !validText(note.text, 200) || /[\n\t]/.test(note.text),
				)
			)
				return failed(
					"Provide a short single-line summary and at most 20 short single-line annotations.",
				);
			const controller = new AbortController();
			const active = AbortSignal.any([signal, controller.signal]);
			const result = Promise.withResolvers<Verdict>();
			const settle = (verdict: Verdict) => {
				if (entries.get(sessionID) !== entry) return;
				entries.delete(sessionID);
				active.removeEventListener("abort", entry.stop);
				result.resolve(verdict);
				if (entry.review) changed(sessionID);
			};
			const entry: Entry = {
				signal: active,
				stop: () => {
					controller.abort();
					settle(failed("Review cancelled."));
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
					entry.anchors = anchors;
					entry.review = {
						id: randomUUID(),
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
			entry.settle(
				findings.length
					? {
							status: "failed",
							instruction:
								"Address the developer findings before requesting another review.",
							findings,
						}
					: { status: "accepted" },
			);
			return {};
		},
		cancel(sessionID: string) {
			entries.get(sessionID)?.stop();
		},
		close() {
			closed = true;
			for (const entry of entries.values()) entry.stop();
		},
	};
}
