import {
	type Anchor,
	diffRows,
	type Review,
	splitPatchBlocks,
} from "./protocol";

const anchorKey = ({ path, oldLine, newLine }: Anchor) =>
	JSON.stringify([path, oldLine, newLine]);

export function reviewFiles(review: Review) {
	const marked = new Set(
		review.annotations.map(({ anchor }) => anchorKey(anchor)),
	);
	return review.files.map(({ path, patch }) => {
		let additions = 0;
		let deletions = 0;
		let created = false;
		let deleted = false;
		let annotated = false;
		for (const block of splitPatchBlocks(patch)) {
			for (const { anchor, text, hunk } of diffRows(path, block)) {
				if (anchor) {
					if (anchor.oldLine === undefined) additions++;
					if (anchor.newLine === undefined) deletions++;
					annotated ||= marked.has(anchorKey(anchor));
				} else if (hunk === -1) {
					created ||= text.startsWith("new file mode ");
					deleted ||= text.startsWith("deleted file mode ");
				}
			}
		}
		return {
			path,
			patch,
			additions,
			deletions,
			marker: annotated ? "◆" : undefined,
			indicator: created ? (deleted ? "T" : "A") : deleted ? "D" : "M",
		};
	});
}

export type ReviewFile = ReturnType<typeof reviewFiles>[number];

type Note = { text: string; agent: boolean };
type Source = { anchor: Anchor; notes: Note[]; text: string; index: number };
export type Segment = {
	kind: "source";
	patch: string;
	rows: Source[];
	trailing: string[];
};
type Part = Segment | { kind: "landmark"; text: string };

export function prepareDiff(
	file: Pick<ReviewFile, "path" | "patch">,
	review: Pick<Review, "annotations" | "comments">,
) {
	const notes = new Map<string, Note[]>();
	const add = (anchor: Anchor, note: Note) => {
		const key = anchorKey(anchor);
		const list = notes.get(key) ?? [];
		list.push(note);
		notes.set(key, list);
	};
	for (const { anchor, text } of review.annotations)
		add(anchor, { text, agent: true });
	for (const { anchor, text } of review.comments)
		if (anchor) add(anchor, { text, agent: false });

	const parts: Part[] = [];
	const targets: { segment: Segment; line: number; anchor: Anchor }[] = [];
	let digits = 1;
	let rows: Source[] = [];
	let trailing: string[] = [];
	const emit = () => {
		if (!rows.length) return;
		// Use one synthetic hunk per logical row *within* a native segment.
		// The public hunk offsets then expose the laid-out row locations after wrap.
		const patch = rows
			.map(
				({ anchor, text }) =>
					`@@ -${anchor.oldLine ?? 0},${Number(anchor.oldLine !== undefined)} +${anchor.newLine ?? 0},${Number(anchor.newLine !== undefined)} @@\n${text}\n`,
			)
			.join("");
		const segment: Segment = {
			kind: "source",
			patch: `--- a/file\n+++ b/file\n${patch}`,
			rows,
			trailing,
		};
		parts.push(segment);
		for (const [line, { anchor }] of rows.entries())
			targets.push({ segment, line, anchor });
		rows = [];
		trailing = [];
	};
	for (const block of splitPatchBlocks(file.patch)) {
		for (const { text, anchor } of diffRows(file.path, block)) {
			if (rows.length && text === "\\ No newline at end of file") {
				trailing.push(text);
				emit();
			} else if (anchor) {
				if (rows.at(-1)?.notes.length) emit();
				digits = Math.max(
					digits,
					String(anchor.oldLine ?? 0).length,
					String(anchor.newLine ?? 0).length,
				);
				rows.push({
					anchor,
					text,
					notes: notes.get(anchorKey(anchor)) ?? [],
					index: targets.length + rows.length,
				});
			} else {
				emit();
				parts.push({ kind: "landmark", text });
			}
		}
		emit();
	}
	return { parts, targets, digits };
}

export function describeAnchor(anchor: Anchor) {
	return `old ${anchor.oldLine ?? "–"} / new ${anchor.newLine ?? "–"}`;
}
