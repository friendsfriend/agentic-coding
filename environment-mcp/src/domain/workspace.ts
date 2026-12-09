import path from "node:path";
import type { GitWorktree } from "./git-actions.ts";

/** Canonical Git context for one requested directory. The common directory is
 * the repository family identity; worktree paths are linked checkouts. */
export type RepositoryFamily = {
	requested: string;
	root: string;
	directory: string;
	commonDirectory: string;
	primarySource?: string;
	prefix: string;
	worktrees: readonly GitWorktree[];
	note?: "unavailable";
};

export type WorkspaceAppRef = {
	id: string;
	repository: string;
	/** Canonical Git common directory of the configured app repository. Apps
	 * without equal family identity are not associated with this workspace. */
	commonDirectory?: string;
	primarySource?: string;
};

export type WorkspaceAppBinding = {
	id: string;
	/** App-relative directory inside the selected worktree. */
	directory: string;
};

export type Workspace = {
	path: string;
	directory: string;
	branch?: string;
	head?: string;
	detached: boolean;
	bare: boolean;
	main: boolean;
	current: boolean;
	browsed: boolean;
	/** Configured execution authority is derived from the same repository
	 * family; Git browsing never grants it. */
	authorized: boolean;
	apps: readonly WorkspaceAppBinding[];
	locked?: string;
	prunable?: string;
};

export type WorkspaceSnapshot = {
	requested: string;
	current: string;
	primary: string;
	repositoryFamily: string;
	prefix: string;
	workspaces: readonly Workspace[];
	association?: { change?: string; session?: string };
	truncated?: boolean;
	note?: "unavailable";
};

/** Resolve the directory a workspace request should inspect. A caller may pass
 * an explicit directory (the plugin uses the supported host session context),
 * otherwise the process working directory is the honest fallback. */
export function resolveWorkspaceDirectory(input: {
	directory?: string;
	repository?: string;
}): string {
	const selected = input.directory ?? input.repository;
	if (selected?.trim()) return path.resolve(selected);
	return process.cwd();
}

function inside(parent: string, candidate: string) {
	if (candidate === parent) return true;
	return candidate.startsWith(`${parent}${path.sep}`);
}

/** Build a bounded workspace projection from a canonical family. Apps are
 * associated by the primary checkout and mapped into each linked worktree;
 * an app outside this family never becomes authorized here. */
export function buildWorkspaceSnapshot(input: {
	family: RepositoryFamily;
	apps?: readonly WorkspaceAppRef[];
	browsed?: string;
	browsedFamily?: RepositoryFamily;
	change?: string;
	session?: string;
}): WorkspaceSnapshot {
	const { family } = input;
	if (family.note === "unavailable" || !family.worktrees.length)
		return {
			requested: family.requested,
			current: family.root,
			primary: family.root,
			repositoryFamily: family.commonDirectory,
			prefix: family.prefix,
			workspaces: [],
			note: "unavailable",
		};
	const main =
		family.worktrees.find((worktree) => worktree.main) ?? family.worktrees[0];
	const primary =
		family.primarySource ??
		input.apps?.find(
			(app) =>
				app.commonDirectory === family.commonDirectory && app.primarySource,
		)?.primarySource ??
		main?.path ??
		family.root;
	const browsed = input.browsed ? path.resolve(input.browsed) : undefined;
	const allApplications = (input.apps ?? []).filter(
		(app) =>
			app.commonDirectory === family.commonDirectory &&
			path.isAbsolute(app.repository) &&
			(inside(primary, path.resolve(app.repository)) ||
				inside(path.resolve(app.repository), primary)),
	);
	// Reserve a slot for the active checkout regardless of display ordering.
	// Resolve bindings from the authorized app set, not an inventory slice.
	const rows = family.worktrees.map((row) =>
		row === main && row.path !== primary ? { ...row, path: primary } : row,
	);
	const active = rows.find(
		(worktree) => path.resolve(worktree.path) === family.root,
	) ?? {
		path: family.root,
		detached: false,
		bare: false,
		main: family.root === primary,
		current: true,
	};
	const eligible =
		browsed && allApplications.some((app) => inside(primary, app.repository));
	const browsedRow = eligible
		? rows
				.filter((row) => inside(path.resolve(row.path), browsed))
				.sort((a, b) => b.path.length - a.path.length)[0]
		: undefined;
	const verified = input.browsedFamily;
	const extraBrowsed =
		eligible &&
		verified &&
		!verified.note &&
		verified.commonDirectory === family.commonDirectory
			? (rows.find((row) => path.resolve(row.path) === verified.root) ??
				verified.worktrees.find(
					(row) => path.resolve(row.path) === verified.root,
				) ?? {
					path: verified.root,
					detached: false,
					bare: false,
					main: verified.root === primary,
					current: false,
				})
			: undefined;
	const selectedBrowsed = verified ? extraBrowsed : browsedRow;
	const reserved = new Set(
		[active, selectedBrowsed].filter((row) => row !== undefined),
	);
	const listedWorktrees = rows
		.filter((row) => !reserved.has(row))
		.slice(0, 64 - reserved.size);
	const selected = new Set([...listedWorktrees, ...reserved]);
	const projected = [
		...rows.filter((row) => selected.has(row)),
		...[...reserved].filter((row) => !rows.includes(row)),
	];
	const workspaces = projected.map((worktree) => {
		const root = path.resolve(worktree.path);
		const appBindings: WorkspaceAppBinding[] = [];
		for (const app of allApplications) {
			const repository = path.resolve(app.repository);
			if (!inside(primary, repository)) continue;
			const relative = path.relative(primary, repository);
			const directory = path.resolve(root, relative);
			appBindings.push({ id: app.id, directory });
		}
		return {
			path: root,
			directory: path.resolve(root, family.prefix),
			...(worktree.branch ? { branch: worktree.branch } : {}),
			...(worktree.head ? { head: worktree.head } : {}),
			detached: worktree.detached,
			bare: worktree.bare,
			main: worktree.main,
			current: root === family.root,
			browsed: selectedBrowsed
				? worktree === selectedBrowsed
				: !verified &&
					!eligible &&
					browsed !== undefined &&
					inside(root, browsed),
			authorized: appBindings.length > 0,
			apps: appBindings.slice(0, 8),
			...(worktree.locked ? { locked: worktree.locked } : {}),
			...(worktree.prunable ? { prunable: worktree.prunable } : {}),
		};
	});
	const association =
		input.change || input.session
			? {
					...(input.change ? { change: input.change } : {}),
					...(input.session ? { session: input.session } : {}),
				}
			: undefined;
	return {
		requested: family.requested,
		current: family.root,
		primary,
		repositoryFamily: family.commonDirectory,
		prefix: family.prefix,
		workspaces,
		...(association ? { association } : {}),
		...(rows.length > 64 || !rows.includes(active) || allApplications.length > 8
			? { truncated: true }
			: {}),
	};
}
