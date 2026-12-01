import type { GitChange, GitCommit, GitCommitFile } from "./model.ts";

export type GitTreeRow = {
	kind: "dir" | "file";
	name: string;
	path: string;
	depth: number;
	fileCount: number;
	counts: GitChangeCounts;
	change?: GitChange;
	expanded?: boolean;
};

export type CommitTreeRow = {
	kind: "dir" | "file";
	name: string;
	path: string;
	depth: number;
	fileCount: number;
	file?: GitCommitFile;
	expanded?: boolean;
};

type Directory<T> = {
	name: string;
	path: string;
	directories: Map<string, Directory<T>>;
	files: { name: string; path: string; value: T }[];
};

type BuiltRow<T> =
	| {
			kind: "dir";
			name: string;
			path: string;
			depth: number;
			fileCount: number;
			expanded: boolean;
	  }
	| {
			kind: "file";
			name: string;
			path: string;
			depth: number;
			fileCount: number;
			value: T;
	  };

const directory = <T>(name: string, path: string): Directory<T> => ({
	name,
	path,
	directories: new Map(),
	files: [],
});

function countFiles<T>(entry: Directory<T>): number {
	return (
		entry.files.length +
		[...entry.directories.values()].reduce(
			(total, child) => total + countFiles(child),
			0,
		)
	);
}

function buildTreeRows<T>(
	items: readonly { path: string; value: T }[],
	collapsed: ReadonlySet<string>,
): BuiltRow<T>[] {
	const root = directory<T>("", "");
	for (const item of items) {
		const segments = item.path.split("/").filter(Boolean);
		if (!segments.length) continue;
		let current = root;
		let prefix = "";
		for (const segment of segments.slice(0, -1)) {
			prefix = prefix ? `${prefix}/${segment}` : segment;
			let child = current.directories.get(segment);
			if (!child) {
				child = directory<T>(segment, prefix);
				current.directories.set(segment, child);
			}
			current = child;
		}
		const name = segments[segments.length - 1];
		if (name) current.files.push({ name, path: item.path, value: item.value });
	}
	const rows: BuiltRow<T>[] = [];
	const walk = (entry: Directory<T>, depth: number) => {
		const directories = [...entry.directories.values()].sort((left, right) =>
			left.name.localeCompare(right.name),
		);
		for (const child of directories) {
			const expanded = !collapsed.has(child.path);
			rows.push({
				kind: "dir",
				name: child.name,
				path: child.path,
				depth,
				fileCount: countFiles(child),
				expanded,
			});
			if (expanded) walk(child, depth + 1);
		}
		const files = [...entry.files].sort((left, right) =>
			left.name.localeCompare(right.name),
		);
		for (const file of files) {
			rows.push({
				kind: "file",
				name: file.name,
				path: file.path,
				depth,
				fileCount: 1,
				value: file.value,
			});
		}
	};
	walk(root, 0);
	return rows;
}

export function buildGitTree(
	changes: readonly GitChange[],
	collapsed: ReadonlySet<string> = new Set(),
): GitTreeRow[] {
	if (!changes.length) return [];
	const countsByPath = new Map<string, GitChangeCounts>();
	for (const change of changes) {
		const segments = change.path.split("/").filter(Boolean);
		let prefix = "";
		for (const segment of segments) {
			prefix = prefix ? `${prefix}/${segment}` : segment;
			addGitChange(countsByPath, prefix, change);
		}
	}
	const rows: GitTreeRow[] = buildTreeRows(
		changes.map((change) => ({ path: change.path, value: change })),
		collapsed,
	).map((row) => {
		const counts = countsByPath.get(row.path) ?? emptyGitChangeCounts();
		return row.kind === "dir"
			? {
					kind: "dir",
					name: row.name,
					path: row.path,
					depth: row.depth + 1,
					fileCount: row.fileCount,
					counts,
					expanded: row.expanded,
				}
			: {
					kind: "file",
					name: row.name,
					path: row.path,
					depth: row.depth + 1,
					fileCount: row.fileCount,
					counts,
					change: row.value,
				};
	});
	const root: GitTreeRow = {
		kind: "dir",
		name: "/",
		path: "",
		depth: 0,
		fileCount: changes.length,
		counts: countGitChanges(changes),
		expanded: !collapsed.has(""),
	};
	return root.expanded ? [root, ...rows] : [root];
}

export function pathsForGitRow(
	changes: readonly GitChange[],
	row: GitTreeRow,
): readonly string[] {
	if (row.kind === "file") return [row.path];
	if (!row.path) return changes.map((change) => change.path);
	return changes
		.filter(
			(change) =>
				change.path === row.path || change.path.startsWith(`${row.path}/`),
		)
		.map((change) => change.path);
}

export type GitChangeCounts = {
	modified: number;
	added: number;
	deleted: number;
	conflicted: number;
};

function emptyGitChangeCounts(): GitChangeCounts {
	return { modified: 0, added: 0, deleted: 0, conflicted: 0 };
}

function addChangeToCounts(counts: GitChangeCounts, change: GitChange) {
	if (change.kind === "deleted") counts.deleted += 1;
	else if (change.kind === "added" || change.kind === "untracked")
		counts.added += 1;
	else if (change.kind === "conflicted") counts.conflicted += 1;
	else counts.modified += 1;
}

function addGitChange(
	countsByPath: Map<string, GitChangeCounts>,
	path: string,
	change: GitChange,
) {
	const counts = countsByPath.get(path) ?? emptyGitChangeCounts();
	addChangeToCounts(counts, change);
	countsByPath.set(path, counts);
}

export function countGitChanges(
	changes: readonly GitChange[],
): GitChangeCounts {
	const counts = emptyGitChangeCounts();
	for (const change of changes) addChangeToCounts(counts, change);
	return counts;
}

export function formatGitChangeCounts(counts: GitChangeCounts): string {
	return [
		counts.modified ? `~${counts.modified}` : "",
		counts.added ? `+${counts.added}` : "",
		counts.deleted ? `-${counts.deleted}` : "",
		counts.conflicted ? `!${counts.conflicted}` : "",
	]
		.filter(Boolean)
		.join(" ");
}

export function gitChangeLineSummary(change: GitChange): string {
	const parts = [
		change.additions !== undefined ? `+${change.additions}` : "",
		change.deletions !== undefined ? `-${change.deletions}` : "",
	].filter(Boolean);
	return parts.length
		? parts.join(" ")
		: formatGitChangeCounts(countGitChanges([change]));
}

export function gitChangeSummary(changes: readonly GitChange[]): string {
	return formatGitChangeCounts(countGitChanges(changes));
}

export function buildCommitTree(
	files: readonly GitCommitFile[],
	collapsed: ReadonlySet<string> = new Set(),
): CommitTreeRow[] {
	return buildTreeRows(
		files.map((file) => ({ path: file.path, value: file })),
		collapsed,
	).map((row) =>
		row.kind === "dir"
			? {
					kind: "dir",
					name: row.name,
					path: row.path,
					depth: row.depth,
					fileCount: row.fileCount,
					expanded: row.expanded,
				}
			: {
					kind: "file",
					name: row.name,
					path: row.path,
					depth: row.depth,
					fileCount: row.fileCount,
					file: row.value,
				},
	);
}

export function filterGitChanges(
	changes: readonly GitChange[],
	query: string,
): readonly GitChange[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return changes;
	return changes.filter(
		(change) =>
			change.path.toLowerCase().includes(needle) ||
			change.kind.toLowerCase().includes(needle),
	);
}

export function filterCommitFiles(
	files: readonly GitCommitFile[],
	query: string,
): readonly GitCommitFile[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return files;
	return files.filter((file) => file.path.toLowerCase().includes(needle));
}

export function filterGitCommits(
	commits: readonly GitCommit[],
	query: string,
): readonly GitCommit[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return commits;
	return commits.filter((commit) =>
		[
			commit.shortSha,
			commit.sha,
			commit.subject,
			commit.author,
			...(commit.refs ?? []),
		].some((value) => value.toLowerCase().includes(needle)),
	);
}

export function commitDiffChunks(
	diff: string,
): readonly { path: string; diff: string }[] {
	return diff
		.split(/^diff --git /m)
		.filter((chunk) => chunk.trim())
		.slice(0, 50)
		.map((chunk) => {
			const full = `diff --git ${chunk}`;
			const match = /^diff --git a\/(.+?) b\/(.+)$/m.exec(full);
			return { path: match?.[2] ?? "file", diff: full };
		});
}

export function commitFilePatch(
	diff: string,
	path: string,
): string | undefined {
	return commitDiffChunks(diff).find(
		(chunk) =>
			chunk.path === path ||
			chunk.path.endsWith(`/${path}`) ||
			path.endsWith(`/${chunk.path}`),
	)?.diff;
}
