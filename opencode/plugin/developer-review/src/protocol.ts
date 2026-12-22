import { Rpc } from "@opencode/plugin/rpc";
import { Schema as S } from "effect";

const portable = S.toStandardSchemaV1;
const sessionID = S.String;
const identity = { sessionID, reviewID: S.String };
export const anchor = S.Struct({
	path: S.String,
	oldLine: S.optionalKey(S.Number),
	newLine: S.optionalKey(S.Number),
});
export type Anchor = typeof anchor.Type;
export const range = S.Struct({ start: anchor, end: anchor });
export type Range = typeof range.Type;
export const note = S.Struct({ anchor: S.optionalKey(anchor), text: S.String });
export type Note = typeof note.Type;
const rangeNote = S.Struct({ range, text: S.String });
export type RangeNote = typeof rangeNote.Type;
export const request = S.Struct({
	mode: S.Literals(["direct", "feature"]),
	branchOff: S.optionalKey(S.String),
	summary: S.String,
	annotations: S.optionalKey(S.Array(S.Struct({ anchor, text: S.String }))),
});
export const reviewStatus = S.Literals([
	"pending",
	"accepted",
	"changes_requested",
	"cancelled",
]);
export type ReviewStatus = typeof reviewStatus.Type;

export const reviewStatsSchema = S.Struct({
	files: S.Number,
	additions: S.Number,
	deletions: S.Number,
	annotations: S.Number,
	comments: S.Number,
});
export type ReviewStats = typeof reviewStatsSchema.Type;

export const reviewSummary = S.Struct({
	id: S.String,
	messageID: S.optionalKey(S.String),
	scope: S.String,
	summary: S.String,
	status: reviewStatus,
	stats: reviewStatsSchema,
});
export type ReviewSummary = typeof reviewSummary.Type;

export const review = S.Struct({
	id: S.String,
	messageID: S.optionalKey(S.String),
	status: S.optionalKey(reviewStatus),
	scope: S.String,
	baseline: S.String,
	summary: S.String,
	files: S.Array(S.Struct({ path: S.String, patch: S.String })),
	annotations: S.Array(S.Struct({ anchor, text: S.String })),
	comments: S.Array(S.Union([rangeNote, note])),
});
export type Review = typeof review.Type;
const reply = portable(S.Struct({ error: S.optionalKey(S.String) }));
export const rpc = Rpc.define({
	id: "developer-review",
	methods: {
		pending: {
			input: portable(S.Struct({ sessionID })),
			output: portable(S.NullOr(review)),
		},
		history: {
			input: portable(S.Struct({ sessionID })),
			output: portable(S.Array(reviewSummary)),
		},
		getReview: {
			input: portable(S.Struct(identity)),
			output: portable(S.NullOr(review)),
		},
		comment: {
			input: portable(S.Struct({ ...identity, comment: note })),
			output: reply,
		},
		commentRange: {
			input: portable(S.Struct({ ...identity, comment: rangeNote })),
			output: reply,
		},
		finish: { input: portable(S.Struct(identity)), output: reply },
		// A distinct method prevents an older server from dropping the draft and accepting.
		finishWithDraft: {
			input: portable(S.Struct({ ...identity, draft: S.String })),
			output: reply,
		},
		finishAndCreatePR: { input: portable(S.Struct(identity)), output: reply },
	},
	events: { changed: { schema: portable(S.Struct({ sessionID })) } },
});

export function computeReviewStats(
	files: readonly { readonly path: string; readonly patch: string }[],
	annotations: readonly unknown[],
	comments: readonly unknown[],
): ReviewStats {
	let additions = 0;
	let deletions = 0;
	for (const file of files) {
		for (const block of splitPatchBlocks(file.patch)) {
			for (const row of diffRows(file.path, block)) {
				if (!row.anchor) continue;
				if (row.text.startsWith("+")) additions += 1;
				else if (row.text.startsWith("-")) deletions += 1;
			}
		}
	}
	return {
		files: files.length,
		additions,
		deletions,
		annotations: annotations.length,
		comments: comments.length,
	};
}

export function formatReviewTitle(
	status: ReviewStatus,
	stats: ReviewStats,
): string {
	const label =
		status === "pending"
			? "Pending review"
			: status === "accepted"
				? "Review accepted"
				: status === "changes_requested"
					? "Changes requested"
					: "Review cancelled";
	const parts = [
		`${stats.files} file${stats.files === 1 ? "" : "s"}`,
		`+${stats.additions} -${stats.deletions}`,
	];
	if (stats.annotations > 0) {
		parts.push(
			`${stats.annotations} note${stats.annotations === 1 ? "" : "s"}`,
		);
	}
	if (stats.comments > 0) {
		parts.push(`${stats.comments} comment${stats.comments === 1 ? "" : "s"}`);
	}
	return `${label}: ${parts.join(" · ")}`;
}

export function splitPatchBlocks(patch: string) {
	return patch ? patch.split(/(?<=\n)(?=diff --git )/) : [];
}

export const anchorKey = (a: Anchor) =>
	JSON.stringify([a.path, a.oldLine, a.newLine]);

export function diffRows(path: string, patch: string) {
	let oldLine = 0;
	let newLine = 0;
	let oldRemaining = 0;
	let newRemaining = 0;
	let hunk = -1;
	return patch
		.replace(/\n$/, "")
		.split("\n")
		.map((text) => {
			let anchor: Anchor | undefined;
			const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
			if (header) {
				oldLine = Number(header[1]);
				newLine = Number(header[3]);
				oldRemaining = Number(header[2] ?? 1);
				newRemaining = Number(header[4] ?? 1);
				hunk++;
			} else if ((oldRemaining || newRemaining) && /^[ +-]/.test(text)) {
				const old = text[0] !== "+";
				const next = text[0] !== "-";
				anchor = {
					path,
					...(old ? { oldLine: oldLine++ } : {}),
					...(next ? { newLine: newLine++ } : {}),
				};
				if (old) oldRemaining--;
				if (next) newRemaining--;
			}
			return { text, hunk, header: !!header, anchor };
		});
}
