import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { OperationRefusal } from "../domain/operation.ts";

export class AppRepositoryFamilyRefusal extends OperationRefusal {
	constructor(readonly guidance: string) {
		super("config-repository-family");
	}
}

type AppRepository = { id: string; repository: string };
export type RepositoryFamilyIssue = {
	issue: "linked-app-repository" | "duplicate-app-repository-family";
	apps: string[];
	primary?: string;
	repositories: string[];
};

export class AppRepositoryFamilyError extends Error {
	constructor(
		readonly issues: readonly RepositoryFamilyIssue[],
		private readonly primaryDirectories: ReadonlyMap<
			string,
			ReadonlySet<string>
		>,
	) {
		super("Use one configured app per Git family, at its primary checkout.");
	}

	refusal(repositories: readonly string[]) {
		const visible = repositories.find((repository) =>
			this.issues.some(
				(issue) =>
					issue.primary !== undefined &&
					(issue.primary === repository ||
						this.primaryDirectories.get(issue.primary)?.has(repository)),
			),
		);
		if (!visible) return new OperationRefusal("config-invalid");
		return new AppRepositoryFamilyRefusal(
			`Use the authorized repository directory ${JSON.stringify(visible)} in the primary checkout and retain one app for that Git family. Run the local configuration doctor for repair details.`,
		);
	}
}

// A cheap negative check avoids Git subprocesses for non-Git applications
// (including on hosts without Git). HEAD also covers bare/admin directories.
function hasGitMetadata(directory: string): boolean {
	for (let current = directory; ; current = path.dirname(current)) {
		if (
			fs.lstatSync(path.join(current, ".git"), { throwIfNoEntry: false }) ||
			fs.lstatSync(path.join(current, "HEAD"), { throwIfNoEntry: false })
		)
			return true;
		if (path.dirname(current) === current) return false;
	}
}

function checkout(repository: string) {
	if (!hasGitMetadata(repository)) return undefined;
	const resolved = git(repository, [
		"rev-parse",
		"--path-format=absolute",
		"--is-bare-repository",
		"--absolute-git-dir",
		"--git-common-dir",
		"--show-toplevel",
	]);
	if (
		resolved.status === 128 &&
		resolved.stderr.includes("not a git repository")
	)
		return undefined;
	const [bare, gitDirectory, commonPath, top, ...extra] = resolved.stdout
		.replace(/\n$/, "")
		.split("\n");
	if (
		!gitDirectory ||
		!commonPath ||
		extra.length ||
		(bare === "false"
			? resolved.status !== 0 || !top
			: bare !== "true" ||
				!resolved.stderr.includes("must be run in a work tree"))
	)
		throw new Error("Git repository identity unavailable");
	const common = fs.realpathSync(commonPath);
	return {
		common,
		root: top ? fs.realpathSync(top) : repository,
		linked: fs.realpathSync(gitDirectory) !== common,
		bare: bare === "true",
	};
}

function listedPrimary(repository: string, common: string) {
	// With a separate Git directory the first row can name metadata, not
	// source. Verify that the candidate actually opens the primary checkout.
	const listed = git(repository, ["worktree", "list", "--porcelain", "-z"]);
	const first = listed.stdout.split("\0", 1)[0];
	let primary: string | undefined;
	if (listed.status === 0 && first?.startsWith("worktree ")) {
		try {
			const directory = fs.realpathSync(first.slice(9));
			const candidate = checkout(directory);
			const proposed =
				candidate && !candidate.bare
					? candidate.root === directory
						? candidate
						: checkout(candidate.root)
					: undefined;
			if (
				proposed &&
				!proposed.linked &&
				!proposed.bare &&
				proposed.root === candidate?.root &&
				proposed.common === common
			)
				primary = proposed.root;
		} catch {
			// A missing or unusable primary must not become repair guidance.
		}
	}
	return primary;
}

// Use Git's local metadata, never ambient repository-selection overrides.
function git(directory: string, args: string[]) {
	const env = Object.fromEntries(
		Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
	);
	return spawnSync("git", args, {
		cwd: directory,
		env: { ...env, LC_ALL: "C" },
		encoding: "utf8",
		timeout: 2000,
		maxBuffer: 256 * 1024,
	});
}

/** Call only after canonical repository allowlist validation. */
export function validateAppRepositoryFamilies(
	apps: readonly AppRepository[],
	repositories: readonly string[],
) {
	const cache = new Map<string, ReturnType<typeof checkout>>();
	const primaryDirectories = new Map<string, Set<string>>();
	const rememberPrimary = (root: string, repository: string) => {
		const directories = primaryDirectories.get(root) ?? new Set<string>();
		directories.add(repository);
		primaryDirectories.set(root, directories);
	};
	const groups = new Map<
		string,
		{ primary?: string; apps: AppRepository[]; linked: AppRepository[] }
	>();
	for (const app of apps) {
		if (!cache.has(app.repository))
			cache.set(app.repository, checkout(app.repository));
		const identity = cache.get(app.repository);
		if (!identity) continue;
		const group = groups.get(identity.common) ?? {
			primary: undefined,
			apps: [],
			linked: [],
		};
		group.apps.push(app);
		if (!identity.linked && !identity.bare) {
			group.primary ??= identity.root;
			rememberPrimary(identity.root, app.repository);
		}
		groups.set(identity.common, group);
		if (identity.linked) group.linked.push(app);
	}
	for (const repository of repositories) {
		if (
			![...groups.values()].some(
				(group) => group.linked.length || group.apps.length > 1,
			)
		)
			break;
		if (cache.has(repository)) continue;
		try {
			const candidate = checkout(repository);
			if (!candidate || candidate.linked || candidate.bare) continue;
			const group = groups.get(candidate.common);
			if (group) {
				group.primary ??= candidate.root;
				rememberPrimary(candidate.root, repository);
			}
		} catch {
			// An unrelated or unreadable authorized root is not repair evidence.
		}
	}
	for (const [common, group] of groups) {
		const linked = group.linked[0];
		if (linked && !group.primary)
			group.primary = listedPrimary(linked.repository, common);
	}
	const duplicates: RepositoryFamilyIssue[] = [];
	for (const group of groups.values())
		if (group.apps.length > 1)
			duplicates.push({
				issue: "duplicate-app-repository-family",
				apps: group.apps.map((app) => app.id),
				primary: group.primary,
				repositories: [...new Set(group.apps.map((app) => app.repository))],
			});
	const linked: RepositoryFamilyIssue[] = [...groups.values()].flatMap(
		(group) =>
			group.linked.map((app) => ({
				issue: "linked-app-repository",
				apps: [app.id],
				primary: group.primary,
				repositories: [app.repository],
			})),
	);
	if (duplicates.length || linked.length)
		throw new AppRepositoryFamilyError(
			[...duplicates, ...linked],
			primaryDirectories,
		);
}
