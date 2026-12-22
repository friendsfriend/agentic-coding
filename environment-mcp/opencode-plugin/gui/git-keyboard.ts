import type {
	EnvTab,
	GitBranchSubTab,
	GitHistorySubTab,
	GitSubTab,
	ProviderSubTab,
} from "./model";

export type GitWorktreeSubTab = "worktrees" | "remotes";

export type AppDetailSubTab = "targets" | "endpoints" | "logs" | "stats";

export type TelemetryTab = "traces" | "metrics";

export interface KeyboardTreeItem {
	readonly key: string;
	readonly kind: "folder" | "leaf";
	readonly depth: number;
}

export interface KeyboardMenuItem {
	readonly kind?: "item" | "separator";
	readonly id?: string;
	readonly title?: string;
	readonly icon?: string;
	readonly detail?: string;
	readonly danger?: boolean;
	readonly enabled?: boolean;
}

export const GIT_TABS: readonly GitSubTab[] = [
	"changes",
	"branches",
	"history",
	"worktrees",
];

export const GIT_BRANCH_SUBTABS: readonly GitBranchSubTab[] = [
	"local",
	"remote",
	"tags",
];

export const GIT_HISTORY_SUBTABS: readonly GitHistorySubTab[] = [
	"commits",
	"stashes",
];

export const GIT_WORKTREE_SUBTABS: readonly GitWorktreeSubTab[] = [
	"worktrees",
	"remotes",
];

export const ENV_TABS: readonly EnvTab[] = ["apps", "provider", "history"];

export const ENV_PROVIDER_SUBTABS: readonly ProviderSubTab[] = [
	"issues",
	"changes",
	"pipelines",
];

export const ENV_APP_DETAIL_SUBTABS: readonly AppDetailSubTab[] = [
	"targets",
	"endpoints",
	"logs",
	"stats",
];

export const TELEMETRY_TABS: readonly TelemetryTab[] = ["traces", "metrics"];

export function cycleValue<T>(
	values: readonly T[],
	current: T,
	delta: 1 | -1,
): T {
	if (values.length === 0) return current;
	const idx = values.indexOf(current);
	const base = Math.max(idx, 0);
	return values[(base + delta + values.length) % values.length] ?? current;
}

export function resolveActiveKey(
	keys: readonly string[],
	currentKey: string,
): string {
	if (keys.length === 0) return "";
	if (currentKey && keys.includes(currentKey)) return currentKey;
	return keys[0] ?? "";
}

export function stepListSelection(
	keys: readonly string[],
	currentKey: string,
	delta: 1 | -1,
): string {
	if (keys.length === 0) return "";
	const idx = keys.indexOf(currentKey);
	if (idx < 0) return keys[0] ?? "";
	const next = Math.max(0, Math.min(keys.length - 1, idx + delta));
	return keys[next] ?? "";
}

/**
 * Find the parent folder key for the currently selected item in a flattened tree.
 * Returns null if the item is already at the top level (no enclosing folder).
 */
export function findTreeParentKey(
	items: readonly KeyboardTreeItem[],
	currentKey: string,
): string | null {
	const idx = items.findIndex((item) => item.key === currentKey);
	if (idx <= 0) return null;
	const current = items[idx];
	if (!current || current.depth <= 0) return null;
	for (let i = idx - 1; i >= 0; i -= 1) {
		const candidate = items[i];
		if (
			candidate &&
			candidate.kind === "folder" &&
			candidate.depth < current.depth
		) {
			return candidate.key;
		}
	}
	return null;
}

export function isSelectableMenuItem(item: KeyboardMenuItem): boolean {
	return (
		item.kind !== "separator" && Boolean(item.id) && item.enabled !== false
	);
}

export function firstSelectableMenuIndex(
	items: readonly KeyboardMenuItem[],
): number {
	return items.findIndex(isSelectableMenuItem);
}

export function stepMenuIndex(
	items: readonly KeyboardMenuItem[],
	currentIndex: number,
	delta: 1 | -1,
): number {
	if (items.length === 0) return -1;
	const len = items.length;
	const start =
		currentIndex >= 0 && currentIndex < len ? currentIndex : delta > 0 ? -1 : 0;
	for (let step = 1; step <= len; step += 1) {
		const next = (start + delta * step + len * 2) % len;
		const item = items[next];
		if (item && isSelectableMenuItem(item)) return next;
	}
	return -1;
}

export function normalizeGitKeyName(raw: string | undefined): string {
	if (!raw) return "";
	if (raw === " " || raw === "Spacebar") return "Space";
	if (raw === "Shift+Tab") return "shift+Tab";
	return raw;
}
