import {
	type Anchor,
	anchorKey,
	diffRows,
	type Range,
	type Review,
	splitPatchBlocks,
} from "./protocol";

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

type Note = { text: string; agent: boolean; range?: Range };
type Source = {
	anchor: Anchor;
	notes: Note[];
	text: string;
	index: number;
	hunk: number;
};
export type Segment = {
	kind: "source";
	patch: string;
	rows: Source[];
	trailing: string[];
};
type Part = Segment | { kind: "landmark"; text: string };

export function pairSourceRows(rows: readonly Source[]) {
	const pairs: [Source | undefined, Source | undefined][] = [];
	for (let i = 0; i < rows.length; ) {
		const row = rows[i];
		if (row.anchor.oldLine !== undefined && row.anchor.newLine !== undefined) {
			pairs.push([row, row]);
			i++;
			continue;
		}
		const removed: Source[] = [];
		const added: Source[] = [];
		while (i < rows.length && rows[i].hunk === row.hunk) {
			const next = rows[i];
			if (next.anchor.oldLine === undefined) added.push(next);
			else if (next.anchor.newLine === undefined) removed.push(next);
			else break;
			i++;
		}
		for (let j = 0; j < Math.max(removed.length, added.length); j++)
			pairs.push([removed[j], added[j]]);
	}
	return pairs;
}

export function prepareDiff(
	file: Pick<ReviewFile, "path" | "patch">,
	review: Pick<Review, "annotations" | "comments">,
	editingEndpoint?: string,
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
	for (const comment of review.comments) {
		if ("range" in comment)
			add(comment.range.end, { ...comment, agent: false });
		else if (comment.anchor)
			add(comment.anchor, { text: comment.text, agent: false });
	}

	const parts: Part[] = [];
	const targets: {
		segment: Segment;
		line: number;
		anchor: Anchor;
		hunk: number;
	}[] = [];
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
		for (const [line, { anchor, hunk }] of rows.entries())
			targets.push({ segment, line, anchor, hunk });
		rows = [];
		trailing = [];
	};
	let hunk = -1;
	for (const block of splitPatchBlocks(file.patch)) {
		for (const row of diffRows(file.path, block)) {
			const { text, anchor } = row;
			if (row.header) hunk++;
			if (rows.length && text === "\\ No newline at end of file") {
				trailing.push(text);
				emit();
			} else if (anchor) {
				const previous = rows.at(-1);
				if (
					previous &&
					(previous.notes.length ||
						anchorKey(previous.anchor) === editingEndpoint)
				)
					emit();
				digits = Math.max(
					digits,
					String(anchor.oldLine ?? 0).length,
					String(anchor.newLine ?? 0).length,
				);
				rows.push({
					anchor,
					hunk,
					text,
					notes: notes.get(anchorKey(anchor)) ?? [],
					index: targets.length + rows.length,
				});
			} else {
				emit();
				const metadata =
					!row.header &&
					!/^(?:diff --git |index |--- |\+\+\+ )/.test(text) &&
					text;
				if (metadata) parts.push({ kind: "landmark", text: metadata });
			}
		}
		emit();
	}
	return { parts, targets, digits };
}

export function describeAnchor(anchor: Anchor) {
	return `old ${anchor.oldLine ?? "–"} / new ${anchor.newLine ?? "–"}`;
}
