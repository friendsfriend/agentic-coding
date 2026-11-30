import type { GitChange, GitCommit, GitCommitFile } from "./model.ts";

export type GitTreeRow = {
	kind: "dir" | "file";
	name: string;
	path: string;
	depth: number;
	fileCount: number;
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
	return buildTreeRows(
		changes.map((change) => ({ path: change.path, value: change })),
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
					change: row.value,
				},
	);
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
