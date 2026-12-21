export interface Anchor {
	readonly path: string;
	readonly oldLine?: number;
	readonly newLine?: number;
}

export interface Range {
	readonly start: Anchor;
	readonly end: Anchor;
}

export interface Note {
	readonly anchor?: Anchor;
	readonly text: string;
}

export interface RangeNote {
	readonly range: Range;
	readonly text: string;
}

export type ReviewComment = Note | RangeNote;

export interface ReviewAnnotation {
	readonly anchor: Anchor;
	readonly text: string;
}

export interface Review {
	readonly id: string;
	readonly scope: string;
	readonly baseline: string;
	readonly summary: string;
	readonly files: readonly { readonly path: string; readonly patch: string }[];
	readonly annotations: readonly ReviewAnnotation[];
	readonly comments: readonly ReviewComment[];
}

export interface DiffRow {
	readonly index: number;
	readonly text: string;
	readonly kind: "meta" | "hunk" | "add" | "del" | "context";
	readonly hunk: number;
	readonly anchor?: Anchor;
}

export interface ParsedFile {
	readonly path: string;
	readonly patch: string;
	readonly indicator: "A" | "D" | "M" | "R";
	readonly additions: number;
	readonly deletions: number;
	readonly rows: readonly DiffRow[];
}

export function anchorKey(a: Anchor): string {
	return JSON.stringify([a.path, a.oldLine, a.newLine]);
}

export function formatAnchor(a: Anchor): string {
	if (a.oldLine !== undefined && a.newLine !== undefined) {
		return `L${a.newLine}`;
	}
	if (a.newLine !== undefined) return `+L${a.newLine}`;
	if (a.oldLine !== undefined) return `-L${a.oldLine}`;
	return "line";
}

export function isRangeNote(comment: ReviewComment): comment is RangeNote {
	return "range" in comment;
}

export function commentPath(comment: ReviewComment): string | undefined {
	return isRangeNote(comment) ? comment.range.start.path : comment.anchor?.path;
}

export function parseReviewFile(file: {
	readonly path: string;
	readonly patch: string;
}): ParsedFile {
	let indicator: "A" | "D" | "M" | "R" = "M";
	let additions = 0;
	let deletions = 0;
	let oldLine = 0;
	let newLine = 0;
	let oldRemaining = 0;
	let newRemaining = 0;
	let hunk = -1;

	const lines = file.patch ? file.patch.replace(/\n$/, "").split("\n") : [];
	const rows: DiffRow[] = [];

	for (let index = 0; index < lines.length; index++) {
		const text = lines[index] ?? "";
		if (text.startsWith("new file mode ")) indicator = "A";
		else if (text.startsWith("deleted file mode ")) indicator = "D";
		else if (text.startsWith("rename from ")) indicator = "R";

		const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
		if (header) {
			oldLine = Number(header[1]);
			newLine = Number(header[3]);
			oldRemaining = Number(header[2] ?? 1);
			newRemaining = Number(header[4] ?? 1);
			hunk++;
			rows.push({ index, text, kind: "hunk", hunk });
			continue;
		}
		if ((oldRemaining || newRemaining) && /^[ +-]/.test(text)) {
			const isOld = text[0] !== "+";
			const isNew = text[0] !== "-";
			const anchor: Anchor = {
				path: file.path,
				...(isOld ? { oldLine: oldLine++ } : {}),
				...(isNew ? { newLine: newLine++ } : {}),
			};
			if (isOld) oldRemaining--;
			if (isNew) newRemaining--;
			const kind =
				text[0] === "+" ? "add" : text[0] === "-" ? "del" : "context";
			if (kind === "add") additions++;
			if (kind === "del") deletions++;
			rows.push({ index, text, kind, hunk, anchor });
			continue;
		}
		rows.push({ index, text, kind: "meta", hunk });
	}

	return {
		path: file.path,
		patch: file.patch,
		indicator,
		additions,
		deletions,
		rows,
	};
}

export interface SplitRow {
	readonly banner?: DiffRow;
	readonly left?: DiffRow;
	readonly right?: DiffRow;
}

export interface FileTreeFolderEntry {
	readonly kind: "folder";
	readonly id: string;
	readonly name: string;
	readonly depth: number;
	readonly collapsed: boolean;
}

export interface FileTreeFileEntry {
	readonly kind: "file";
	readonly id: string;
	readonly name: string;
	readonly depth: number;
	readonly file: ParsedFile;
}

export type FileTreeEntry = FileTreeFolderEntry | FileTreeFileEntry;

export function fileName(path: string): string {
	const idx = path.lastIndexOf("/");
	return idx >= 0 ? path.slice(idx + 1) : path;
}

export function buildSplitRows(rows: readonly DiffRow[]): SplitRow[] {
	const out: SplitRow[] = [];
	let i = 0;
	while (i < rows.length) {
		const row = rows[i];
		if (!row) break;
		if (row.kind === "meta" || row.kind === "hunk") {
			out.push({ banner: row });
			i += 1;
			continue;
		}
		if (row.kind === "context") {
			out.push({ left: row, right: row });
			i += 1;
			continue;
		}
		const dels: DiffRow[] = [];
		const adds: DiffRow[] = [];
		while (i < rows.length && rows[i]?.kind === "del") {
			const current = rows[i];
			if (current) dels.push(current);
			i += 1;
		}
		while (i < rows.length && rows[i]?.kind === "add") {
			const current = rows[i];
			if (current) adds.push(current);
			i += 1;
		}
		const count = Math.max(dels.length, adds.length);
		for (let j = 0; j < count; j += 1) {
			out.push({ left: dels[j], right: adds[j] });
		}
	}
	return out;
}

interface TreeDirNode {
	name: string;
	path: string;
	dirs: Map<string, TreeDirNode>;
	files: ParsedFile[];
}

function compactDir(node: TreeDirNode): TreeDirNode {
	const compactedChildren = new Map<string, TreeDirNode>();
	for (const [, child] of node.dirs) {
		const next = compactDir(child);
		compactedChildren.set(next.name, next);
	}
	node.dirs = compactedChildren;
	if (node.path && node.files.length === 0 && node.dirs.size === 1) {
		const only = [...node.dirs.values()][0];
		if (only) {
			return {
				name: `${node.name}/${only.name}`,
				path: only.path,
				dirs: only.dirs,
				files: only.files,
			};
		}
	}
	return node;
}

export function buildFileTree(
	files: readonly ParsedFile[],
	collapsedDirs: ReadonlySet<string>,
): FileTreeEntry[] {
	const root: TreeDirNode = {
		name: "",
		path: "",
		dirs: new Map(),
		files: [],
	};
	for (const file of files) {
		const parts = file.path.split("/").filter(Boolean);
		let node = root;
		let prefix = "";
		for (let i = 0; i < parts.length - 1; i += 1) {
			const seg = parts[i] ?? "";
			prefix = prefix ? `${prefix}/${seg}` : seg;
			let child = node.dirs.get(seg);
			if (!child) {
				child = { name: seg, path: prefix, dirs: new Map(), files: [] };
				node.dirs.set(seg, child);
			}
			node = child;
		}
		node.files.push(file);
	}

	const compacted = compactDir(root);
	const entries: FileTreeEntry[] = [];

	const walk = (node: TreeDirNode, depth: number) => {
		const sortedDirs = [...node.dirs.values()].sort((a, b) =>
			a.name.localeCompare(b.name),
		);
		for (const dir of sortedDirs) {
			const collapsed = collapsedDirs.has(dir.path);
			entries.push({
				kind: "folder",
				id: dir.path,
				name: dir.name,
				depth,
				collapsed,
			});
			if (!collapsed) walk(dir, depth + 1);
		}
		const sortedFiles = [...node.files].sort((a, b) =>
			fileName(a.path).localeCompare(fileName(b.path)),
		);
		for (const file of sortedFiles) {
			entries.push({
				kind: "file",
				id: file.path,
				name: fileName(file.path),
				depth,
				file,
			});
		}
	};

	walk(compacted, 0);
	return entries;
}

export type FileFilter = "all" | "highlighted" | "commented";

export function filterReviewFiles(
	files: readonly ParsedFile[],
	counts: ReadonlyMap<string, { agent: number; developer: number }>,
	filter: FileFilter,
): ParsedFile[] {
	if (filter === "all") return [...files];
	return files.filter((file) => {
		const entry = counts.get(file.path);
		if (!entry) return false;
		return filter === "highlighted" ? entry.agent > 0 : entry.developer > 0;
	});
}

export interface SelectionSpan {
	readonly minIndex: number;
	readonly maxIndex: number;
	readonly start: Anchor;
	readonly end?: Anchor;
}

export function resolveSelectionSpan(
	rows: readonly DiffRow[],
	draftStart?: Anchor,
	draftEnd?: Anchor,
): SelectionSpan | null {
	if (!draftStart) return null;
	const startKey = anchorKey(draftStart);
	const startRow = rows.find(
		(row) => row.anchor && anchorKey(row.anchor) === startKey,
	);
	if (!startRow?.anchor) return null;
	if (!draftEnd) {
		return {
			minIndex: startRow.index,
			maxIndex: startRow.index,
			start: startRow.anchor,
		};
	}
	const endKey = anchorKey(draftEnd);
	const endRow = rows.find(
		(row) => row.anchor && anchorKey(row.anchor) === endKey,
	);
	if (!endRow?.anchor || endRow.hunk !== startRow.hunk) {
		return {
			minIndex: startRow.index,
			maxIndex: startRow.index,
			start: startRow.anchor,
		};
	}
	if (startRow.index <= endRow.index) {
		return {
			minIndex: startRow.index,
			maxIndex: endRow.index,
			start: startRow.anchor,
			end: startRow.index === endRow.index ? undefined : endRow.anchor,
		};
	}
	return {
		minIndex: endRow.index,
		maxIndex: startRow.index,
		start: endRow.anchor,
		end: startRow.anchor,
	};
}

export function fileFeedbackCounts(
	review: Review,
): Map<string, { agent: number; developer: number }> {
	const counts = new Map<string, { agent: number; developer: number }>();
	const bump = (path: string, kind: "agent" | "developer") => {
		const entry = counts.get(path) ?? { agent: 0, developer: 0 };
		entry[kind]++;
		counts.set(path, entry);
	};
	for (const note of review.annotations) bump(note.anchor.path, "agent");
	for (const note of review.comments) {
		const path = commentPath(note);
		if (path !== undefined) bump(path, "developer");
	}
	return counts;
}
