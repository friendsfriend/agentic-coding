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
export const review = S.Struct({
	id: S.String,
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
	},
	events: { changed: { schema: portable(S.Struct({ sessionID })) } },
});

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
