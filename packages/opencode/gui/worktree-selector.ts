import type { GitWorktreeInfo } from "./model";

export const SESSION_WORKTREE_VALUE = "__session_directory__";

export type WorktreeSelectorGroup = "session" | "recent" | "worktrees";

export interface WorktreeSelectorOption {
	readonly value: string;
	readonly path: string | null;
	readonly label: string;
	readonly detail: string;
	readonly group: WorktreeSelectorGroup;
	readonly main: boolean;
	readonly current: boolean;
	readonly detached: boolean;
	readonly merged?: boolean;
	readonly updatedAt?: string;
	readonly reason?: string;
}

export function sameWorktreePath(left: string, right: string): boolean {
	const normalize = (value: string) =>
		value.trim().replace(/[\\/]+$/, "") || "/";
	return normalize(left) === normalize(right);
}

function pathKey(value: string): string {
	return value.trim().replace(/[\\/]+$/, "") || "/";
}

function relativeTime(
	value: string | undefined,
	now: number,
): string | undefined {
	if (!value) return undefined;
	const timestamp = Date.parse(value);
	if (!Number.isFinite(timestamp)) return undefined;
	const elapsed = Math.max(0, now - timestamp);
	const minute = 60_000;
	const hour = 60 * minute;
	const day = 24 * hour;
	if (elapsed < minute) return "just now";
	if (elapsed < hour) return `${Math.floor(elapsed / minute)}m ago`;
	if (elapsed < day) return `${Math.floor(elapsed / hour)}h ago`;
	if (elapsed < 30 * day) return `${Math.floor(elapsed / day)}d ago`;
	if (elapsed < 365 * day) return `${Math.floor(elapsed / (30 * day))}mo ago`;
	return `${Math.floor(elapsed / (365 * day))}y ago`;
}

export function worktreeReason(
	worktree: Pick<GitWorktreeInfo, "main" | "merged" | "updatedAt">,
	group: WorktreeSelectorGroup = "worktrees",
	now = Date.now(),
): string | undefined {
	const age = relativeTime(worktree.updatedAt, now);
	const parts: string[] = [];
	if (worktree.main) parts.push("Primary");
	else if (worktree.merged) parts.push("Merged");
	if (age) parts.push(parts.length > 0 ? `updated ${age}` : `Updated ${age}`);
	if (parts.length > 0) return parts.join(" · ");
	if (group === "recent") return "Recently used";
	if (group === "worktrees") return "By path";
	return undefined;
}

function updatedTimestamp(value: string | undefined): number | undefined {
	if (!value) return undefined;
	const timestamp = Date.parse(value);
	return Number.isFinite(timestamp) ? timestamp : undefined;
}

function optionFor(
	worktree: GitWorktreeInfo,
	group: WorktreeSelectorGroup,
	now: number,
): WorktreeSelectorOption {
	const reason = worktreeReason(worktree, group, now);
	return {
		value: worktree.path,
		path: worktree.path,
		label: worktree.branch || (worktree.detached ? "detached" : "worktree"),
		detail: worktree.path,
		group,
		main: worktree.main,
		current: worktree.current,
		detached: worktree.detached,
		merged: worktree.merged === true,
		...(worktree.updatedAt ? { updatedAt: worktree.updatedAt } : {}),
		...(reason ? { reason } : {}),
	};
}

export function buildWorktreeSelectorOptions(input: {
	readonly worktrees: readonly GitWorktreeInfo[];
	readonly recent: readonly string[];
	readonly sessionDirectory: string;
	readonly now?: number;
}): WorktreeSelectorOption[] {
	const now = input.now ?? Date.now();
	const seen = new Set<string>();
	const available: GitWorktreeInfo[] = [];
	for (const worktree of input.worktrees) {
		const key = pathKey(worktree.path);
		if (seen.has(key)) continue;
		seen.add(key);
		if (sameWorktreePath(worktree.path, input.sessionDirectory)) continue;
		available.push(worktree);
	}
	const used = new Set<string>();
	const recent: WorktreeSelectorOption[] = [];
	for (const recentPath of input.recent) {
		const match = available.find(
			(worktree) =>
				!used.has(pathKey(worktree.path)) &&
				sameWorktreePath(worktree.path, recentPath),
		);
		if (!match) continue;
		used.add(pathKey(match.path));
		recent.push(optionFor(match, "recent", now));
	}
	const others = available
		.filter((worktree) => !used.has(pathKey(worktree.path)))
		.sort((left, right) => {
			if (left.main !== right.main) return left.main ? -1 : 1;
			const leftTime = updatedTimestamp(left.updatedAt);
			const rightTime = updatedTimestamp(right.updatedAt);
			if (leftTime !== rightTime) {
				if (leftTime === undefined) return 1;
				if (rightTime === undefined) return -1;
				return rightTime - leftTime;
			}
			return (
				(left.branch ?? left.path).localeCompare(right.branch ?? right.path) ||
				left.path.localeCompare(right.path)
			);
		})
		.map((worktree) => optionFor(worktree, "worktrees", now));
	return [
		{
			value: SESSION_WORKTREE_VALUE,
			path: null,
			label: "Session directory",
			detail: input.sessionDirectory,
			group: "session",
			main: false,
			current: false,
			detached: false,
			merged: false,
		},
		...recent,
		...others,
	];
}

export function filterWorktreeSelectorOptions(
	options: readonly WorktreeSelectorOption[],
	query: string,
): WorktreeSelectorOption[] {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return [...options];
	return options.filter((option) => {
		const haystack = [
			option.label,
			option.detail,
			option.group === "session" ? "session directory reset" : "worktree",
			option.main ? "main" : "",
			option.current ? "current" : "",
			option.detached ? "detached" : "",
			option.merged ? "merged" : "",
			option.reason ?? "",
		]
			.join(" ")
			.toLowerCase();
		return terms.every((term) => haystack.includes(term));
	});
}

export function initialWorktreeSelectorValue(
	options: readonly WorktreeSelectorOption[],
	selected: string | null,
	sessionDirectory: string,
): string {
	if (options.length === 0) return "";
	if (!selected || sameWorktreePath(selected, sessionDirectory)) {
		return (
			options.find((option) => option.value === SESSION_WORKTREE_VALUE)
				?.value ??
			options[0]?.value ??
			""
		);
	}
	return (
		options.find(
			(option) =>
				option.path !== null && sameWorktreePath(option.path, selected),
		)?.value ??
		options[0]?.value ??
		""
	);
}
