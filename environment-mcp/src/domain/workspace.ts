import path from "node:path";
import type { GitWorktree } from "./git-actions.ts";

/** Canonical Git context for one requested directory. The common directory is
 * the repository family identity; worktree paths are linked checkouts. */
export type RepositoryFamily = {
	requested: string;
	root: string;
	directory: string;
	commonDirectory: string;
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
	const primary = main?.path ?? family.root;
	const browsed = input.browsed ? path.resolve(input.browsed) : undefined;
	const allApplications = (input.apps ?? []).filter(
		(app) =>
			app.commonDirectory === family.commonDirectory &&
			path.isAbsolute(app.repository) &&
			(inside(primary, path.resolve(app.repository)) ||
				inside(path.resolve(app.repository), primary)),
	);
	const applications = allApplications.slice(0, 32);
	const listedWorktrees = family.worktrees.slice(0, 64);
	const workspaces = listedWorktrees.map((worktree) => {
		const root = path.resolve(worktree.path);
		const appBindings: WorkspaceAppBinding[] = [];
		for (const app of applications) {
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
			browsed: browsed !== undefined && inside(root, browsed),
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
		...(family.worktrees.length > listedWorktrees.length ||
		allApplications.length > applications.length
			? { truncated: true }
			: {}),
	};
}
