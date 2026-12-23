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

export type ReviewStatus =
	| "pending"
	| "accepted"
	| "changes_requested"
	| "cancelled";

export interface ReviewStats {
	readonly files: number;
	readonly additions: number;
	readonly deletions: number;
	readonly annotations: number;
	readonly comments: number;
}

export interface ReviewSummary {
	readonly id: string;
	readonly messageID?: string;
	readonly scope: string;
	readonly summary: string;
	readonly status: ReviewStatus;
	readonly stats: ReviewStats;
}

export interface ParsedFile {
	readonly path: string;
	readonly indicator: "A" | "D" | "M" | "R";
	readonly additions: number;
	readonly deletions: number;
	readonly hunkRowIndices: readonly number[];
}

export interface Review {
	readonly id: string;
	readonly messageID?: string;
	readonly status?: ReviewStatus;
	readonly scope: string;
	readonly baseline: string;
	readonly summary: string;
	readonly files: readonly ParsedFile[];
	readonly annotations: readonly ReviewAnnotation[];
	readonly comments: readonly ReviewComment[];
}

export function parseReviewSummaryList(raw: unknown): ReviewSummary[] {
	if (!Array.isArray(raw)) return [];
	const out: ReviewSummary[] = [];
	for (const entry of raw) {
		if (!entry || typeof entry !== "object") continue;
		const item = entry as Partial<ReviewSummary>;
		if (
			typeof item.id !== "string" ||
			typeof item.scope !== "string" ||
			typeof item.summary !== "string" ||
			!item.stats ||
			typeof item.stats !== "object"
		) {
			continue;
		}
		const status: ReviewStatus =
			item.status === "accepted" ||
			item.status === "changes_requested" ||
			item.status === "cancelled"
				? item.status
				: "pending";
		const stats = item.stats as Partial<ReviewStats>;
		out.push({
			id: item.id,
			...(typeof item.messageID === "string"
				? { messageID: item.messageID }
				: {}),
			scope: item.scope,
			summary: item.summary,
			status,
			stats: {
				files: typeof stats.files === "number" ? stats.files : 0,
				additions: typeof stats.additions === "number" ? stats.additions : 0,
				deletions: typeof stats.deletions === "number" ? stats.deletions : 0,
				annotations:
					typeof stats.annotations === "number" ? stats.annotations : 0,
				comments: typeof stats.comments === "number" ? stats.comments : 0,
			},
		});
	}
	return out;
}

export interface DiffRow {
	readonly index: number;
	readonly text: string;
	readonly kind: "meta" | "hunk" | "add" | "del" | "context";
	readonly hunk: number;
	readonly anchor?: Anchor;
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

export function parseReviewFileRows(path: string, patch: string): DiffRow[] {
	let oldLine = 0;
	let newLine = 0;
	let oldRemaining = 0;
	let newRemaining = 0;
	let hunk = -1;

	const lines = patch ? patch.replace(/\n$/, "").split("\n") : [];
	const rows: DiffRow[] = [];

	for (let index = 0; index < lines.length; index++) {
		const text = lines[index] ?? "";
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
				path,
				...(isOld ? { oldLine: oldLine++ } : {}),
				...(isNew ? { newLine: newLine++ } : {}),
			};
			if (isOld) oldRemaining--;
			if (isNew) newRemaining--;
			const kind =
				text[0] === "+" ? "add" : text[0] === "-" ? "del" : "context";
			rows.push({ index, text, kind, hunk, anchor });
			continue;
		}
		rows.push({ index, text, kind: "meta", hunk });
	}

	return rows;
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

export interface NavTarget {
	readonly path: string;
	readonly rowIndex: number;
}

export function collectHunkTargets(files: readonly ParsedFile[]): NavTarget[] {
	const targets: NavTarget[] = [];
	for (const file of files) {
		for (const rowIndex of file.hunkRowIndices) {
			targets.push({ path: file.path, rowIndex });
		}
	}
	return targets;
}

export interface FeedbackTarget {
	readonly path: string;
	readonly anchor: Anchor;
	readonly key: string;
}

export function collectFeedbackTargets(
	files: readonly ParsedFile[],
	review: Review,
): FeedbackTarget[] {
	const anchorsByPath = new Map<string, Map<string, Anchor>>();
	const record = (anchor: Anchor | undefined) => {
		if (!anchor) return;
		let map = anchorsByPath.get(anchor.path);
		if (!map) {
			map = new Map<string, Anchor>();
			anchorsByPath.set(anchor.path, map);
		}
		const key = anchorKey(anchor);
		if (!map.has(key)) map.set(key, anchor);
	};
	for (const note of review.annotations) record(note.anchor);
	for (const comment of review.comments) {
		record(isRangeNote(comment) ? comment.range.end : comment.anchor);
	}

	const targets: FeedbackTarget[] = [];
	for (const file of files) {
		const map = anchorsByPath.get(file.path);
		if (!map || map.size === 0) continue;
		const sorted = [...map.entries()].sort(([, a], [, b]) => {
			const lineA = a.newLine ?? a.oldLine ?? 0;
			const lineB = b.newLine ?? b.oldLine ?? 0;
			return lineA - lineB;
		});
		for (const [key, anchor] of sorted) {
			targets.push({ path: file.path, anchor, key });
		}
	}
	return targets;
}

export function stepFeedbackTarget(
	targets: readonly FeedbackTarget[],
	currentPath: string,
	currentAnchorKey: string | undefined,
	direction: 1 | -1,
): { target: FeedbackTarget; index: number } | null {
	const count = targets.length;
	if (count === 0) return null;

	if (currentAnchorKey) {
		const exact = targets.findIndex(
			(t) => t.path === currentPath && t.key === currentAnchorKey,
		);
		if (exact >= 0) {
			const nextIdx = (exact + direction + count) % count;
			const target = targets[nextIdx];
			return target ? { target, index: nextIdx } : null;
		}
	}

	if (direction === 1) {
		const firstInFile = targets.findIndex((t) => t.path === currentPath);
		const idx = firstInFile >= 0 ? firstInFile : 0;
		const target = targets[idx];
		return target ? { target, index: idx } : null;
	}
	for (let i = count - 1; i >= 0; i--) {
		const t = targets[i];
		if (t && t.path === currentPath) {
			return { target: t, index: i };
		}
	}
	const last = targets[count - 1];
	return last ? { target: last, index: count - 1 } : null;
}

export function stepNavTarget(
	targets: readonly NavTarget[],
	currentPath: string,
	currentRowIndex: number | undefined,
	direction: 1 | -1,
): { target: NavTarget; index: number } | null {
	const count = targets.length;
	if (count === 0) return null;

	if (currentRowIndex !== undefined) {
		const exact = targets.findIndex(
			(t) => t.path === currentPath && t.rowIndex === currentRowIndex,
		);
		if (exact >= 0) {
			const nextIdx = (exact + direction + count) % count;
			const target = targets[nextIdx];
			return target ? { target, index: nextIdx } : null;
		}
		if (direction === 1) {
			const nextInFile = targets.findIndex(
				(t) => t.path === currentPath && t.rowIndex > currentRowIndex,
			);
			if (nextInFile >= 0) {
				const target = targets[nextInFile];
				return target ? { target, index: nextInFile } : null;
			}
		} else {
			for (let i = count - 1; i >= 0; i--) {
				const t = targets[i];
				if (t && t.path === currentPath && t.rowIndex < currentRowIndex) {
					return { target: t, index: i };
				}
			}
		}
	}

	if (direction === 1) {
		const firstInFile = targets.findIndex((t) => t.path === currentPath);
		const idx = firstInFile >= 0 ? firstInFile : 0;
		const target = targets[idx];
		return target ? { target, index: idx } : null;
	}
	for (let i = count - 1; i >= 0; i--) {
		const t = targets[i];
		if (t && t.path === currentPath) {
			return { target: t, index: i };
		}
	}
	const last = targets[count - 1];
	return last ? { target: last, index: count - 1 } : null;
}
