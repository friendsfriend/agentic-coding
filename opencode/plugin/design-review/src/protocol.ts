import { Rpc } from "@opencode/plugin/rpc";
import { Schema as S } from "effect";

const portable = S.toStandardSchemaV1;
const sessionID = S.String;
const identity = { sessionID, reviewID: S.String };

export const request = S.Struct({
	summary: S.String,
	source: S.String,
});
export type DesignReviewRequest = typeof request.Type;

export const reviewStatus = S.Literals([
	"pending",
	"accepted",
	"changes_requested",
	"cancelled",
]);
export type ReviewStatus = typeof reviewStatus.Type;

export const designStats = S.Struct({
	screens: S.Number,
	elements: S.Number,
});
export type DesignStats = typeof designStats.Type;

export const designSummary = S.Struct({
	id: S.String,
	messageID: S.optionalKey(S.String),
	summary: S.String,
	status: reviewStatus,
	stats: designStats,
});
export type DesignSummary = typeof designSummary.Type;

export const designReview = S.Struct({
	id: S.String,
	messageID: S.optionalKey(S.String),
	status: S.optionalKey(reviewStatus),
	summary: S.String,
	source: S.String,
	removed: S.Array(S.String),
	comment: S.String,
});
export type DesignReview = typeof designReview.Type;

export const removedElement = S.Struct({
	id: S.String,
	type: S.String,
	context: S.String,
});
export type RemovedElement = typeof removedElement.Type;

const reply = portable(S.Struct({ error: S.optionalKey(S.String) }));

export const decision = S.Literals(["accept", "request_changes"]);
export type Decision = typeof decision.Type;

export const rpc = Rpc.define({
	id: "design-review",
	methods: {
		pending: {
			input: portable(S.Struct({ sessionID })),
			output: portable(S.NullOr(designReview)),
		},
		history: {
			input: portable(S.Struct({ sessionID })),
			output: portable(S.Array(designSummary)),
		},
		getReview: {
			input: portable(S.Struct(identity)),
			output: portable(S.NullOr(designReview)),
		},
		finish: {
			input: portable(
				S.Struct({
					...identity,
					decision,
					comment: S.String,
					removed: S.Array(S.String),
				}),
			),
			output: reply,
		},
	},
	events: { changed: { schema: portable(S.Struct({ sessionID })) } },
});
