export type EnvTab = "apps" | "git" | "provider" | "history" | "telemetry";
export type ProviderSubTab = "issues" | "changes" | "pipelines";

export interface StreamHealth {
	readonly lifecycle: "connected" | "reconnecting" | "failed";
	readonly replay: "no-gap-observed" | "gap" | "reconciled";
}

export interface PushHealthSnapshot {
	readonly completion: StreamHealth;
	readonly runtimeExit: StreamHealth;
}

export interface AppTargetSummary {
	readonly id: string;
	readonly action: string;
	readonly runtime: string;
	readonly profile?: string;
	readonly status: string;
	readonly endpoints: readonly string[];
}

export interface AppSummary {
	readonly id: string;
	readonly kind: string;
	readonly repository: string;
	readonly status: string;
	readonly ownedCount: number;
	readonly endpoints: readonly string[];
	readonly targets: readonly AppTargetSummary[];
}

export interface OwnedResourceSummary {
	readonly id: string;
	readonly app: string;
	readonly target?: string;
	readonly kind: string;
}

export interface HistoryRow {
	readonly id: string;
	readonly action: string;
	readonly target: string;
	readonly status: string;
	readonly startedAt: string;
	readonly summary: string;
}

export interface ContainerStatRow {
	readonly name: string;
	readonly service: string;
	readonly app: string;
	readonly cpuPercent: number;
	readonly memoryBytes: number;
	readonly memoryLimitBytes: number;
}

export interface GitStatusSummary {
	readonly repository: string;
	readonly branch: string;
	readonly ahead: number;
	readonly behind: number;
	readonly clean: boolean;
	readonly files: readonly {
		readonly status: string;
		readonly path: string;
		readonly staged: boolean;
		readonly worktree: boolean;
	}[];
	readonly branches: readonly string[];
}

export interface ProviderMatch {
	readonly provider: string;
	readonly reference: string;
	readonly type: string;
	readonly host: string;
	readonly url: string;
}

export interface ProviderItem {
	readonly id: string;
	readonly title: string;
	readonly state: string;
	readonly author: string;
	readonly url: string;
	readonly subtitle: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function asString(value: unknown, fallback = ""): string {
	return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function parsePushHealth(payload: unknown): PushHealthSnapshot | null {
	const rec = asRecord(payload);
	const completion = asRecord(rec?.completion);
	const runtimeExit = asRecord(rec?.runtimeExit);
	if (!completion || !runtimeExit) return null;
	const lifecycle = (value: unknown): StreamHealth["lifecycle"] | null =>
		value === "connected" || value === "reconnecting" || value === "failed"
			? value
			: null;
	const replay = (value: unknown): StreamHealth["replay"] | null =>
		value === "no-gap-observed" || value === "gap" || value === "reconciled"
			? value
			: null;
	const cLife = lifecycle(completion.lifecycle);
	const cReplay = replay(completion.replay);
	const rLife = lifecycle(runtimeExit.lifecycle);
	const rReplay = replay(runtimeExit.replay);
	if (!cLife || !cReplay || !rLife || !rReplay) return null;
	return {
		completion: { lifecycle: cLife, replay: cReplay },
		runtimeExit: { lifecycle: rLife, replay: rReplay },
	};
}

export function isPushHealthy(health: PushHealthSnapshot | null): boolean {
	if (!health?.completion || !health.runtimeExit) return true;
	return (
		health.completion.lifecycle === "connected" &&
		health.runtimeExit.lifecycle === "connected" &&
		health.completion.replay !== "gap" &&
		health.runtimeExit.replay !== "gap"
	);
}

export function statusBadgeVariant(
	status: string,
): "success" | "warning" | "danger" | "accent" | "neutral" {
	const normalized = status.toLowerCase();
	if (
		normalized === "running" ||
		normalized === "ready" ||
		normalized === "healthy" ||
		normalized === "succeeded" ||
		normalized === "completed" ||
		normalized === "passed" ||
		normalized === "success" ||
		normalized === "open" ||
		normalized === "connected"
	) {
		return "success";
	}
	if (
		normalized === "starting" ||
		normalized === "reconnecting" ||
		normalized === "pending" ||
		normalized === "in_progress" ||
		normalized === "queued"
	) {
		return "accent";
	}
	if (
		normalized === "degraded" ||
		normalized === "unknown" ||
		normalized === "warning" ||
		normalized === "paused" ||
		normalized === "cancelled" ||
		normalized === "canceled"
	) {
		return "warning";
	}
	if (
		normalized === "failed" ||
		normalized === "error" ||
		normalized === "unhealthy" ||
		normalized === "crashed" ||
		normalized === "exited"
	) {
		return "danger";
	}
	return "neutral";
}

export function parseOwnedFromStatus(payload: unknown): OwnedResourceSummary[] {
	const root = asRecord(payload);
	const rawOwned = Array.isArray(root?.owned) ? root.owned : [];
	const result: OwnedResourceSummary[] = [];
	for (const entry of rawOwned) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const id = asString(rec.id);
		const app = asString(rec.app);
		if (!id || !app) continue;
		const target = asString(rec.target);
		result.push({
			id,
			app,
			...(target ? { target } : {}),
			kind: asString(rec.kind, "resource"),
		});
	}
	return result;
}

export function parseListPage(payload: unknown): {
	apps: AppSummary[];
	nextOffset: number | null;
} {
	const root = asRecord(payload);
	if (!root) return { apps: [], nextOffset: null };
	const rawApps = Array.isArray(root.apps) ? root.apps : [];
	const apps: AppSummary[] = [];
	for (const entry of rawApps) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const id = asString(rec.id);
		if (!id) continue;
		const kind = asString(rec.kind, "app");
		const repository = asString(rec.repository);
		const endpointsSet = new Set<string>();
		const targets: AppTargetSummary[] = [];
		if (Array.isArray(rec.targets)) {
			for (const rawTarget of rec.targets) {
				const t = asRecord(rawTarget);
				if (!t) continue;
				const tid = asString(t.id);
				if (!tid) continue;
				const targetEndpoints: string[] = [];
				const epMap = asRecord(t.endpoints);
				if (epMap) {
					for (const value of Object.values(epMap)) {
						if (typeof value === "string" && value) {
							targetEndpoints.push(value);
							endpointsSet.add(value);
						}
					}
				}
				const profile = asString(t.profile);
				targets.push({
					id: tid,
					action: asString(t.action, "run"),
					runtime: asString(t.runtime, "unknown"),
					...(profile ? { profile } : {}),
					status: "stopped",
					endpoints: targetEndpoints,
				});
			}
		}
		apps.push({
			id,
			kind,
			repository,
			status: "stopped",
			ownedCount: 0,
			endpoints: [...endpointsSet],
			targets,
		});
	}
	const nextOffset =
		typeof root.nextOffset === "number" && Number.isFinite(root.nextOffset)
			? root.nextOffset
			: null;
	return { apps, nextOffset };
}

export function applyOwnedStatus(
	apps: readonly AppSummary[],
	owned: readonly OwnedResourceSummary[],
): AppSummary[] {
	return apps.map((app) => {
		const matching = owned.filter((item) => item.app === app.id);
		const targets = app.targets.map((target) => {
			const running = matching.some(
				(item) => !item.target || item.target === target.id,
			);
			return {
				...target,
				status: running ? "running" : "stopped",
			};
		});
		return {
			...app,
			status: matching.length > 0 ? "running" : "stopped",
			ownedCount: matching.length,
			targets,
		};
	});
}

export function filterApps(
	apps: readonly AppSummary[],
	query: string,
): AppSummary[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return [...apps];
	return apps.filter(
		(app) =>
			app.id.toLowerCase().includes(needle) ||
			app.kind.toLowerCase().includes(needle) ||
			app.repository.toLowerCase().includes(needle) ||
			app.status.toLowerCase().includes(needle),
	);
}

export function summarizeWorkloads(apps: readonly AppSummary[]): {
	total: number;
	running: number;
	ownedResources: number;
} {
	let running = 0;
	let ownedResources = 0;
	for (const app of apps) {
		if (app.status.toLowerCase() === "running") running++;
		ownedResources += app.ownedCount;
	}
	return { total: apps.length, running, ownedResources };
}

export function parseHistory(payload: unknown): HistoryRow[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.operations) ? root.operations : [];
	const rows: HistoryRow[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const id = asString(rec.id);
		if (!id) continue;
		const subject = asRecord(rec.subject);
		const action = asString(subject?.action || rec.kind, "operation");
		const app = asString(subject?.app);
		const target = asString(subject?.target);
		const targetLabel =
			app && target ? `${app}:${target}` : app || asString(rec.scope, "—");
		const createdAt = asNumber(rec.createdAt, 0);
		const startedAt =
			createdAt > 0
				? new Date(createdAt).toISOString().slice(11, 19)
				: asString(rec.createdAt, "");
		rows.push({
			id,
			action,
			target: targetLabel,
			status: asString(rec.state, "unknown"),
			startedAt,
			summary: asString(rec.result, ""),
		});
	}
	return rows;
}

export function parseContainerStats(payload: unknown): ContainerStatRow[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.containers) ? root.containers : [];
	const rows: ContainerStatRow[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const name = asString(rec.container);
		if (!name) continue;
		rows.push({
			name,
			service: asString(rec.service),
			app: asString(rec.app),
			cpuPercent: asNumber(rec.cpuPercent, 0),
			memoryBytes: asNumber(rec.memoryUsageBytes, 0),
			memoryLimitBytes: asNumber(rec.memoryLimitBytes, 0),
		});
	}
	return rows;
}

export function parseGitStatus(
	repository: string,
	changesPayload: unknown,
	branchesPayload: unknown,
): GitStatusSummary {
	const changesRoot = asRecord(changesPayload) ?? {};
	const rawChanges = Array.isArray(changesRoot.changes)
		? changesRoot.changes
		: [];
	const files: {
		status: string;
		path: string;
		staged: boolean;
		worktree: boolean;
	}[] = [];
	for (const entry of rawChanges) {
		const f = asRecord(entry);
		if (!f) continue;
		const path = asString(f.path);
		if (!path) continue;
		files.push({
			status: asString(f.kind, "modified"),
			path,
			staged: f.staged === true,
			worktree: f.worktree === true,
		});
	}

	const bRoot = asRecord(branchesPayload) ?? {};
	const rawBranches = Array.isArray(bRoot.branches) ? bRoot.branches : [];
	let branch = asString(bRoot.current, "HEAD");
	let ahead = 0;
	let behind = 0;
	const branches: string[] = [];
	for (const entry of rawBranches) {
		const bRec = asRecord(entry);
		if (!bRec) continue;
		const name = asString(bRec.name);
		if (!name) continue;
		branches.push(name);
		if (bRec.current === true) {
			branch = name;
			ahead = asNumber(bRec.ahead, 0);
			behind = asNumber(bRec.behind, 0);
		}
	}

	return {
		repository: asString(changesRoot.repository, repository),
		branch,
		ahead,
		behind,
		clean: files.length === 0,
		files,
		branches,
	};
}

export function parseProviderMatches(payload: unknown): ProviderMatch[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.matches) ? root.matches : [];
	const matches: ProviderMatch[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const provider = asString(rec.provider);
		const reference = asString(rec.reference);
		if (!provider || !reference) continue;
		matches.push({
			provider,
			reference,
			type: asString(rec.type),
			host: asString(rec.host),
			url: asString(rec.url),
		});
	}
	return matches;
}

export function parseProviderItems(
	payload: unknown,
	kind: ProviderSubTab,
): ProviderItem[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.[kind]) ? (root[kind] as unknown[]) : [];
	const items: ProviderItem[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const id = String(rec.number ?? rec.id ?? "");
		const title = asString(rec.title || rec.ref || rec.name, id || "Item");
		const state = asString(rec.state || rec.status, "open");
		const author = asString(rec.author);
		const url = asString(rec.url);
		const subtitle = asString(
			rec.sourceBranch || rec.ref || rec.updatedAt || rec.createdAt,
			"",
		);
		items.push({ id, title, state, author, url, subtitle });
	}
	return items;
}

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	const units = ["B", "KiB", "MiB", "GiB", "TiB"];
	let value = bytes;
	let index = 0;
	while (value >= 1024 && index < units.length - 1) {
		value /= 1024;
		index++;
	}
	return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

export function formatOutputText(result: unknown): string {
	if (typeof result === "string") return result;
	const rec = asRecord(result);
	if (rec) {
		if (typeof rec.logs === "string") return rec.logs;
		if (Array.isArray(rec.lines)) {
			return rec.lines.map((line) => String(line)).join("\n");
		}
		if (typeof rec.output === "string") return rec.output;
	}
	try {
		return JSON.stringify(result, null, 2);
	} catch {
		return String(result);
	}
}
