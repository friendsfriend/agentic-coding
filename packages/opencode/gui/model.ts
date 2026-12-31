export type EnvTab = "apps" | "provider" | "history";
export type ProviderSubTab = "issues" | "changes" | "pipelines";
export type GitSubTab = "changes" | "branches" | "history" | "worktrees";
export type GitBranchSubTab = "local" | "remote" | "tags";
export type GitHistorySubTab = "commits" | "stashes";
export type GitDiffSide = "all" | "staged" | "worktree";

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
	readonly openUrls: readonly string[];
}

export interface AppSummary {
	readonly id: string;
	readonly kind: string;
	readonly repository: string;
	readonly status: string;
	readonly ownedCount: number;
	readonly defaultRunTarget?: string;
	readonly endpoints: readonly string[];
	readonly openUrls: readonly string[];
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

export interface GitFileChange {
	readonly status: string;
	readonly path: string;
	readonly originalPath?: string;
	readonly staged: boolean;
	readonly worktree: boolean;
	readonly additions?: number;
	readonly deletions?: number;
}

export interface GitBranchInfo {
	readonly name: string;
	readonly current: boolean;
	readonly upstream?: string;
	readonly ahead: number;
	readonly behind: number;
	readonly gone?: boolean;
}

export interface GitRemoteBranchInfo {
	readonly name: string;
	readonly remote: string;
	readonly branch: string;
}

export interface GitStatusSummary {
	readonly repository: string;
	readonly branch: string;
	readonly upstream?: string;
	readonly ahead: number;
	readonly behind: number;
	readonly clean: boolean;
	readonly truncated?: boolean;
	readonly note?: string;
	readonly files: readonly GitFileChange[];
	readonly branches: readonly string[];
	readonly localBranches: readonly GitBranchInfo[];
	readonly remoteBranches: readonly GitRemoteBranchInfo[];
}

export interface GitDiffPayload {
	readonly path: string;
	readonly side: GitDiffSide;
	readonly diff: string;
	readonly binary: boolean;
	readonly truncated: boolean;
	readonly note?: string;
}

export interface GitCherryPlan {
	readonly repository: string;
	readonly target: string;
	readonly source: string;
	readonly targetCommits: readonly GitCommitSummary[];
	readonly sourceCommits: readonly GitCommitSummary[];
	readonly missing: readonly string[];
	readonly present: readonly string[];
	readonly merges: readonly string[];
	readonly targetOnly: readonly string[];
	readonly note?: string;
}

export interface GitCommitSummary {
	readonly sha: string;
	readonly shortSha: string;
	readonly subject: string;
	readonly author: string;
	readonly date?: string;
	readonly refs: readonly string[];
	readonly parents: readonly string[];
	readonly squashParents?: readonly string[];
}

export interface GitGraphEdge {
	readonly fromCol: number;
	readonly toCol: number;
	readonly colorIdx: number;
	readonly dashed?: boolean;
}

export interface GitGraphLaneLine {
	readonly col: number;
	readonly colorIdx: number;
}

export interface GitGraphRow {
	readonly commit: GitCommitSummary;
	readonly lane: number;
	readonly colorIdx: number;
	readonly branch?: string;
	readonly isMerge: boolean;
	readonly isSquashMerge: boolean;
	readonly hasTop: boolean;
	readonly hasBottom: boolean;
	readonly passThrough: readonly GitGraphLaneLine[];
	readonly incoming: readonly GitGraphEdge[];
	readonly outgoing: readonly GitGraphEdge[];
	readonly laneCount: number;
}

export interface GitCommitDetail extends GitCommitSummary {
	readonly email?: string;
	readonly body: string;
	readonly diff: string;
	readonly truncated: boolean;
	readonly note?: string;
	readonly files: readonly {
		readonly path: string;
		readonly additions?: number;
		readonly deletions?: number;
		readonly binary?: boolean;
	}[];
}

export interface GitTagInfo {
	readonly name: string;
	readonly sha: string;
	readonly annotated: boolean;
	readonly date?: string;
	readonly subject?: string;
}

export interface GitStashInfo {
	readonly index: number;
	readonly ref: string;
	readonly branch?: string;
	readonly message: string;
	readonly date?: string;
}

export interface GitWorktreeInfo {
	readonly path: string;
	readonly head?: string;
	readonly branch?: string;
	readonly detached: boolean;
	readonly bare: boolean;
	readonly main: boolean;
	readonly current: boolean;
	readonly locked?: string;
	readonly prunable?: string;
	readonly updatedAt?: string;
	readonly merged?: boolean;
}

export interface GitRemoteInfo {
	readonly name: string;
	readonly fetchUrl: string;
	readonly pushUrl: string;
}

export interface GitOperationInfo {
	readonly operation: "cherry-pick" | "rebase" | "merge" | "revert";
	readonly current?: string;
	readonly source?: string;
	readonly onto?: string;
	readonly conflicts: readonly string[];
}

export type GitWriteOutcomeParsed =
	| {
			readonly status: "confirmation-required";
			readonly digest: string;
			readonly action: string;
			readonly target: string;
			readonly repository: string;
	  }
	| {
			readonly status: "completed" | "replayed";
			readonly digest: string;
			readonly outcomeStatus: string;
			readonly output: string;
			readonly reason?: string;
	  };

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

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && value >= -1e308 && value <= 1e308;
}

function isPortNumber(port: number): boolean {
	return (
		isFiniteNumber(port) &&
		Math.floor(port) === port &&
		port > 0 &&
		port <= 65535
	);
}

function addUnique(list: string[], value: string) {
	if (!list.includes(value)) list.push(value);
}

function normalizeHttpUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
		return trimmed;
	}
	return null;
}

function buildLocalPortUrl(port: number, address?: string): string | null {
	if (!isPortNumber(port)) return null;
	const cleanAddr = address?.trim() ?? "";
	const rawHost =
		cleanAddr && cleanAddr !== "0.0.0.0" && cleanAddr !== "::"
			? cleanAddr
			: "localhost";
	const host =
		rawHost.includes(":") && !rawHost.startsWith("[")
			? `[${rawHost}]`
			: rawHost;
	return `http://${host}:${port}`;
}

function stripQuotes(raw: string): string {
	let s = raw.trim();
	if (
		s.length >= 2 &&
		((s.startsWith('"') && s.endsWith('"')) ||
			(s.startsWith("'") && s.endsWith("'")))
	) {
		s = s.slice(1, -1).trim();
	}
	return s;
}

function parseComposePortToken(token: string): string | null {
	let cleaned = stripQuotes(token);
	if (!cleaned) return null;
	const slash = cleaned.indexOf("/");
	if (slash >= 0) cleaned = cleaned.slice(0, slash).trim();
	const parts = cleaned.split(":");
	if (parts.length === 2) {
		const hostPort = Number(parts[0]?.trim());
		return buildLocalPortUrl(hostPort);
	}
	if (parts.length === 3) {
		const address = parts[0]?.trim();
		const hostPort = Number(parts[1]?.trim());
		return buildLocalPortUrl(hostPort, address);
	}
	return null;
}

function charAt(str: string, index: number): string {
	return str.slice(index, index + 1);
}

function findNextKey(slice: string, key: string, from: number): number {
	const plain = slice.indexOf(`${key}:`, from);
	const quoted = slice.indexOf(`"${key}":`, from);
	if (plain < 0) return quoted;
	if (quoted < 0) return plain;
	return Math.min(plain, quoted);
}

function keyAfterColon(slice: string, key: string, idx: number): number {
	return charAt(slice, idx) === '"'
		? idx + key.length + 3
		: idx + key.length + 1;
}

function extractPortsFromSlice(slice: string, out: string[]) {
	let cursor = 0;
	while (cursor < slice.length) {
		const idx = findNextKey(slice, "ports", cursor);
		if (idx < 0) break;
		let pos = keyAfterColon(slice, "ports", idx);
		while (
			pos < slice.length &&
			(charAt(slice, pos) === " " || charAt(slice, pos) === "\t")
		) {
			pos += 1;
		}
		if (charAt(slice, pos) === "[") {
			const end = slice.indexOf("]", pos + 1);
			if (end < 0) break;
			const inner = slice.slice(pos + 1, end);
			for (const entry of inner.split(",")) {
				const url = parseComposePortToken(entry);
				if (url) addUnique(out, url);
			}
			cursor = end + 1;
			continue;
		}
		if (charAt(slice, pos) === "\n" || charAt(slice, pos) === "\r") {
			const rest = slice.slice(pos + 1);
			const lines = rest.split("\n");
			for (const line of lines) {
				const trimmed = line.trim();
				if (!trimmed) continue;
				if (!trimmed.startsWith("-")) break;
				const url = parseComposePortToken(trimmed.slice(1));
				if (url) addUnique(out, url);
			}
		}
		cursor = pos + 1;
	}
}

function findServiceBlock(source: string, serviceName: string): string | null {
	if (!serviceName) return null;
	let searchFrom = 0;
	while (searchFrom < source.length) {
		const idx = findNextKey(source, serviceName, searchFrom);
		if (idx < 0) return null;
		const prev = idx > 0 ? charAt(source, idx - 1) : " ";
		const validPrefix =
			prev === " " ||
			prev === "\t" ||
			prev === "\n" ||
			prev === "{" ||
			prev === ",";
		let after = keyAfterColon(source, serviceName, idx);
		while (
			after < source.length &&
			(charAt(source, after) === " " || charAt(source, after) === "\t")
		) {
			after += 1;
		}
		if (validPrefix && charAt(source, after) === "{") {
			let depth = 0;
			for (let i = after; i < source.length; i += 1) {
				const ch = charAt(source, i);
				if (ch === "{") depth += 1;
				else if (ch === "}") {
					depth -= 1;
					if (depth === 0) {
						return source.slice(after, i + 1);
					}
				}
			}
			return source.slice(after);
		}
		if (
			validPrefix &&
			(charAt(source, after) === "\n" || charAt(source, after) === "\r")
		) {
			return source.slice(after);
		}
		searchFrom = after;
	}
	return null;
}

function extractComposeUrls(source: string, appId: string): string[] {
	const urls: string[] = [];
	const serviceBlock = findServiceBlock(source, appId);
	if (serviceBlock) {
		extractPortsFromSlice(serviceBlock, urls);
	}
	extractPortsFromSlice(source, urls);
	return urls;
}

function extractTargetOpenUrls(
	target: Record<string, unknown>,
	targetEndpoints: readonly string[],
	appId: string,
): string[] {
	const urls: string[] = [];
	for (const endpoint of targetEndpoints) {
		const normalized = normalizeHttpUrl(endpoint);
		if (normalized) addUnique(urls, normalized);
	}
	const executable = asRecord(target.executable);
	if (executable) {
		const kind = asString(executable.kind);
		if (kind === "container-run" && Array.isArray(executable.ports)) {
			for (const entry of executable.ports) {
				const rec = asRecord(entry);
				if (!rec) continue;
				const host = typeof rec.host === "number" ? rec.host : Number(rec.host);
				const address = asString(rec.address);
				const url = buildLocalPortUrl(host, address);
				if (url) addUnique(urls, url);
			}
		} else if (kind === "compose") {
			const source = asString(executable.source);
			if (source) {
				for (const url of extractComposeUrls(source, appId)) {
					addUnique(urls, url);
				}
			}
		} else if (kind === "process") {
			const readyUrl = normalizeHttpUrl(asString(executable.readyUrl));
			if (readyUrl) addUnique(urls, readyUrl);
		}
	}
	return urls;
}

export function firstOpenUrlForApp(app: AppSummary): string | null {
	const defaultRun = app.defaultRunTarget;
	const runningTargets = app.targets.filter(
		(target) => target.status.toLowerCase() === "running",
	);
	const orderedCandidates: AppTargetSummary[] = [
		...runningTargets.filter(
			(target) => defaultRun && target.id === defaultRun,
		),
		...runningTargets.filter(
			(target) => target.action === "run" && target.id !== defaultRun,
		),
		...runningTargets.filter((target) => target.action !== "run"),
		...app.targets.filter((target) => defaultRun && target.id === defaultRun),
		...app.targets.filter(
			(target) => target.action === "run" && target.id !== defaultRun,
		),
		...app.targets,
	];
	for (const target of orderedCandidates) {
		if (target.openUrls.length > 0) {
			return target.openUrls[0] ?? null;
		}
		for (const ep of target.endpoints) {
			const normalized = normalizeHttpUrl(ep);
			if (normalized) return normalized;
		}
	}
	if (app.openUrls.length > 0) return app.openUrls[0] ?? null;
	for (const ep of app.endpoints) {
		const normalized = normalizeHttpUrl(ep);
		if (normalized) return normalized;
	}
	return null;
}

export function formatUrlPortLabel(url: string): string | null {
	const schemeIdx = url.indexOf("://");
	if (schemeIdx < 0) return null;
	const hostStart = schemeIdx + 3;
	const slashIdx = url.indexOf("/", hostStart);
	const authority =
		slashIdx >= 0 ? url.slice(hostStart, slashIdx) : url.slice(hostStart);
	const colonIdx = authority.lastIndexOf(":");
	if (colonIdx < 0) return null;
	const portStr = authority.slice(colonIdx + 1).trim();
	const port = Number(portStr);
	if (!isPortNumber(port)) return null;
	return `:${port}`;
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
		const defaults = asRecord(rec.defaults);
		const defaultRunTarget = asString(defaults?.run);
		const endpointsList: string[] = [];
		const openUrlsList: string[] = [];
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
							addUnique(endpointsList, value);
						}
					}
				}
				const targetOpenUrls = extractTargetOpenUrls(t, targetEndpoints, id);
				for (const url of targetOpenUrls) addUnique(openUrlsList, url);
				const profile = asString(t.profile);
				targets.push({
					id: tid,
					action: asString(t.action, "run"),
					runtime: asString(t.runtime, "unknown"),
					...(profile ? { profile } : {}),
					status: "stopped",
					endpoints: targetEndpoints,
					openUrls: targetOpenUrls,
				});
			}
		}
		apps.push({
			id,
			kind,
			repository,
			status: "stopped",
			ownedCount: 0,
			...(defaultRunTarget ? { defaultRunTarget } : {}),
			endpoints: endpointsList,
			openUrls: openUrlsList,
			targets,
		});
	}
	const nextOffset = isFiniteNumber(root.nextOffset) ? root.nextOffset : null;
	return { apps, nextOffset };
}

function targetMatchesOwnedKind(
	target: AppTargetSummary,
	kind: string,
): boolean {
	if (target.action !== "run") return false;
	const normalizedKind = kind.toLowerCase();
	const runtime = target.runtime.toLowerCase();
	if (normalizedKind === "container" || normalizedKind === "compose") {
		return (
			runtime === "compose" || runtime === "docker" || runtime === "container"
		);
	}
	if (normalizedKind === "process") {
		return (
			runtime === "shell" || runtime === "systemshell" || runtime === "process"
		);
	}
	if (normalizedKind === "helm-release") {
		return runtime === "helm" || runtime === "kubernetes";
	}
	if (normalizedKind === "image" || normalizedKind === "network") {
		return false;
	}
	return true;
}

export function parseStartedTargetsFromHistory(
	payload: unknown,
): Record<string, string> {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.operations) ? root.operations : [];
	const candidates: Array<{
		app: string;
		target: string;
		createdAt: number;
		order: number;
	}> = [];
	for (let i = 0; i < raw.length; i += 1) {
		const rec = asRecord(raw[i]);
		if (!rec || rec.historical === true) continue;
		const state = asString(rec.state).toLowerCase();
		if (state !== "completed" && state !== "running" && state !== "issued") {
			continue;
		}
		const kind = asString(rec.kind).toLowerCase();
		if (kind === "stop") continue;
		const subject = asRecord(rec.subject);
		if (!subject) continue;
		const action = asString(subject.action).toLowerCase();
		if (action === "build" || action === "test") continue;
		const app = asString(subject.app);
		const target = asString(subject.target);
		if (!app || !target) continue;
		candidates.push({
			app,
			target,
			createdAt: asNumber(rec.createdAt, 0),
			order: i,
		});
	}
	candidates.sort((a, b) => b.createdAt - a.createdAt || a.order - b.order);
	const result: Record<string, string> = {};
	for (const entry of candidates) {
		if (!result[entry.app]) {
			result[entry.app] = entry.target;
		}
	}
	return result;
}

export function applyOwnedStatus(
	apps: readonly AppSummary[],
	owned: readonly OwnedResourceSummary[],
	startedTargetsByApp?: Readonly<Record<string, string>>,
): AppSummary[] {
	return apps.map((app) => {
		const matching = owned.filter((item) => item.app === app.id);
		const runningTargetIds = new Set<string>();
		for (const item of matching) {
			if (item.target) {
				runningTargetIds.add(item.target);
				continue;
			}
			const compatible = app.targets.filter((target) =>
				targetMatchesOwnedKind(target, item.kind),
			);
			const startedId = startedTargetsByApp?.[app.id];
			if (startedId && compatible.some((target) => target.id === startedId)) {
				runningTargetIds.add(startedId);
			} else if (
				app.defaultRunTarget &&
				compatible.some((target) => target.id === app.defaultRunTarget)
			) {
				runningTargetIds.add(app.defaultRunTarget);
			} else if (compatible.length === 1 && compatible[0]) {
				runningTargetIds.add(compatible[0].id);
			}
		}
		const targets = app.targets.map((target) => ({
			...target,
			status: runningTargetIds.has(target.id) ? "running" : "stopped",
		}));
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
	const files: GitFileChange[] = [];
	for (const entry of rawChanges) {
		const f = asRecord(entry);
		if (!f) continue;
		const path = asString(f.path);
		if (!path) continue;
		const originalPath = asString(f.originalPath);
		const additions =
			typeof f.additions === "number" && Number.isFinite(f.additions)
				? f.additions
				: undefined;
		const deletions =
			typeof f.deletions === "number" && Number.isFinite(f.deletions)
				? f.deletions
				: undefined;
		files.push({
			status: asString(f.kind, "modified"),
			path,
			...(originalPath ? { originalPath } : {}),
			staged: f.staged === true,
			worktree: f.worktree === true,
			...(additions !== undefined ? { additions } : {}),
			...(deletions !== undefined ? { deletions } : {}),
		});
	}

	const bRoot = asRecord(branchesPayload) ?? {};
	const rawBranches = Array.isArray(bRoot.branches) ? bRoot.branches : [];
	const rawRemotes = Array.isArray(bRoot.remoteBranches)
		? bRoot.remoteBranches
		: [];
	let branch = asString(bRoot.current, "HEAD");
	let upstream: string | undefined;
	let ahead = 0;
	let behind = 0;
	const branches: string[] = [];
	const localBranches: GitBranchInfo[] = [];
	for (const entry of rawBranches) {
		const bRec = asRecord(entry);
		if (!bRec) continue;
		const name = asString(bRec.name);
		if (!name) continue;
		branches.push(name);
		const bUpstream = asString(bRec.upstream);
		const bAhead = asNumber(bRec.ahead, 0);
		const bBehind = asNumber(bRec.behind, 0);
		const isCurrent = bRec.current === true;
		localBranches.push({
			name,
			current: isCurrent,
			...(bUpstream ? { upstream: bUpstream } : {}),
			ahead: bAhead,
			behind: bBehind,
			...(bRec.gone === true ? { gone: true } : {}),
		});
		if (isCurrent) {
			branch = name;
			upstream = bUpstream || undefined;
			ahead = bAhead;
			behind = bBehind;
		}
	}

	const remoteBranches: GitRemoteBranchInfo[] = [];
	for (const entry of rawRemotes) {
		const rRec = asRecord(entry);
		if (!rRec) continue;
		const name = asString(rRec.name);
		if (!name) continue;
		remoteBranches.push({
			name,
			remote: asString(rRec.remote),
			branch: asString(rRec.branch, name),
		});
	}

	const note = asString(changesRoot.note);
	return {
		repository: asString(changesRoot.repository, repository),
		branch,
		...(upstream ? { upstream } : {}),
		ahead,
		behind,
		clean: files.length === 0,
		...(changesRoot.truncated === true ? { truncated: true } : {}),
		...(note ? { note } : {}),
		files,
		branches,
		localBranches,
		remoteBranches,
	};
}

export function parseGitDiff(payload: unknown): GitDiffPayload | null {
	const rec = asRecord(payload);
	if (!rec) return null;
	const path = asString(rec.path);
	if (!path) return null;
	const side: GitDiffSide =
		rec.side === "staged" || rec.side === "worktree" ? rec.side : "all";
	const note = asString(rec.note);
	return {
		path,
		side,
		diff: asString(rec.diff),
		binary: rec.binary === true,
		truncated: rec.truncated === true,
		...(note ? { note } : {}),
	};
}

function parseGitCommitList(raw: unknown): GitCommitSummary[] {
	const entries = Array.isArray(raw) ? raw : [];
	const commits: GitCommitSummary[] = [];
	for (const entry of entries) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const sha = asString(rec.sha);
		if (!sha) continue;
		const date = asString(rec.date);
		const refs = Array.isArray(rec.refs)
			? rec.refs.filter((r): r is string => typeof r === "string" && Boolean(r))
			: [];
		const parents = Array.isArray(rec.parents)
			? rec.parents.filter(
					(p): p is string => typeof p === "string" && Boolean(p),
				)
			: [];
		const squashParents = Array.isArray(rec.squashParents)
			? rec.squashParents.filter(
					(p): p is string => typeof p === "string" && Boolean(p),
				)
			: [];
		commits.push({
			sha,
			shortSha: asString(rec.shortSha, sha.slice(0, 7)),
			subject: asString(rec.subject, "(no subject)"),
			author: asString(rec.author),
			...(date ? { date } : {}),
			refs,
			parents,
			...(squashParents.length > 0 ? { squashParents } : {}),
		});
	}
	return commits;
}

export function parseGitLog(payload: unknown): GitCommitSummary[] {
	const root = asRecord(payload);
	return parseGitCommitList(root?.commits);
}

function asStringList(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter(
				(item): item is string => typeof item === "string" && Boolean(item),
			)
		: [];
}

export function parseGitCherryPlan(payload: unknown): GitCherryPlan | null {
	const rec = asRecord(payload);
	if (!rec) return null;
	const source = asString(rec.source);
	if (!source) return null;
	const note = asString(rec.note);
	return {
		repository: asString(rec.repository),
		target: asString(rec.target, "HEAD"),
		source,
		targetCommits: parseGitCommitList(rec.targetCommits),
		sourceCommits: parseGitCommitList(rec.sourceCommits),
		missing: asStringList(rec.missing),
		present: asStringList(rec.present),
		merges: asStringList(rec.merges),
		targetOnly: asStringList(rec.targetOnly),
		...(note ? { note } : {}),
	};
}

export function orderedCherryPickShas(
	plan: GitCherryPlan,
	marked: ReadonlySet<string>,
): string[] {
	const missing = new Set(plan.missing);
	const merges = new Set(plan.merges);
	return [...plan.sourceCommits]
		.reverse()
		.filter(
			(commit) =>
				marked.has(commit.sha) &&
				missing.has(commit.sha) &&
				!merges.has(commit.sha),
		)
		.map((commit) => commit.sha);
}

const DEFAULT_REMOTE_NAMES: ReadonlySet<string> = new Set(["origin"]);

export function classifyGitRef(
	ref: string,
	remoteNames: ReadonlySet<string> = DEFAULT_REMOTE_NAMES,
): {
	readonly label: string;
	readonly kind: "head" | "local" | "remote" | "tag";
} {
	const trimmed = ref.trim();
	if (trimmed.startsWith("HEAD -> ")) {
		return { label: trimmed.slice("HEAD -> ".length), kind: "head" };
	}
	if (trimmed === "HEAD") {
		return { label: "HEAD", kind: "head" };
	}
	if (trimmed.startsWith("tag: ")) {
		return { label: trimmed.slice("tag: ".length), kind: "tag" };
	}
	const slash = trimmed.indexOf("/");
	if (slash > 0 && remoteNames.has(trimmed.slice(0, slash))) {
		return { label: trimmed, kind: "remote" };
	}
	return { label: trimmed, kind: "local" };
}

function primaryBranchFromRefs(
	refs: readonly string[],
	remoteNames?: ReadonlySet<string>,
): string | undefined {
	let localFallback: string | undefined;
	let remoteFallback: string | undefined;
	for (const ref of refs) {
		const info = classifyGitRef(ref, remoteNames);
		if (info.kind === "head") return info.label;
		if (info.kind === "local" && !localFallback) localFallback = info.label;
		if (info.kind === "remote" && !remoteFallback) remoteFallback = info.label;
	}
	return localFallback ?? remoteFallback;
}

export function buildGitGraphRows(
	commits: readonly GitCommitSummary[],
	remoteNames?: ReadonlySet<string>,
): GitGraphRow[] {
	interface ActiveLane {
		sha: string;
		colorIdx: number;
		branch?: string;
	}

	const lanes: (ActiveLane | null)[] = [];
	let nextColor = 0;
	const rows: GitGraphRow[] = [];

	const allocLane = (entry: ActiveLane): number => {
		const emptyIdx = lanes.indexOf(null);
		if (emptyIdx >= 0) {
			lanes[emptyIdx] = entry;
			return emptyIdx;
		}
		lanes.push(entry);
		return lanes.length - 1;
	};

	for (const commit of commits) {
		const matching: number[] = [];
		for (let i = 0; i < lanes.length; i += 1) {
			if (lanes[i]?.sha === commit.sha) {
				matching.push(i);
			}
		}

		const hasTop = matching.length > 0;
		let lane: number;
		let laneColor: number;
		let laneBranch: string | undefined;
		const incoming: GitGraphEdge[] = [];

		if (matching.length > 0) {
			lane = matching[0] ?? 0;
			const primary = lanes[lane];
			laneColor = primary?.colorIdx ?? nextColor++;
			laneBranch = primary?.branch;
			for (const idx of matching.slice(1)) {
				const extra = lanes[idx];
				if (extra) {
					incoming.push({
						fromCol: idx,
						toCol: lane,
						colorIdx: extra.colorIdx,
					});
				}
				lanes[idx] = null;
			}
			lanes[lane] = null;
		} else {
			laneColor = nextColor++;
			lane = allocLane({ sha: commit.sha, colorIdx: laneColor });
			lanes[lane] = null;
		}

		const passThrough: GitGraphLaneLine[] = [];
		for (let i = 0; i < lanes.length; i += 1) {
			const active = lanes[i];
			if (active && i !== lane) {
				passThrough.push({ col: i, colorIdx: active.colorIdx });
			}
		}

		const refBranch = primaryBranchFromRefs(commit.refs, remoteNames);
		if (refBranch) {
			laneBranch = refBranch;
		}

		const firstParent = commit.parents[0];
		const hasBottom = Boolean(firstParent);
		if (firstParent) {
			lanes[lane] = {
				sha: firstParent,
				colorIdx: laneColor,
				...(laneBranch ? { branch: laneBranch } : {}),
			};
		}

		const outgoing: GitGraphEdge[] = [];
		const addOutgoingParent = (parent: string, dashed: boolean) => {
			if (parent === firstParent) return;
			const existing = lanes.findIndex((l) => l?.sha === parent);
			if (existing >= 0 && existing !== lane) {
				outgoing.push({
					fromCol: lane,
					toCol: existing,
					colorIdx: lanes[existing]?.colorIdx ?? laneColor,
					...(dashed ? { dashed: true } : {}),
				});
			} else {
				const color = nextColor++;
				const idx = allocLane({ sha: parent, colorIdx: color });
				outgoing.push({
					fromCol: lane,
					toCol: idx,
					colorIdx: color,
					...(dashed ? { dashed: true } : {}),
				});
			}
		};
		for (const parent of commit.parents.slice(1)) {
			addOutgoingParent(parent, false);
		}
		for (const squashParent of commit.squashParents ?? []) {
			if (commit.parents.includes(squashParent)) continue;
			addOutgoingParent(squashParent, true);
		}

		while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
			lanes.pop();
		}

		let maxCol = lane;
		for (const line of passThrough) {
			if (line.col > maxCol) maxCol = line.col;
		}
		for (const edge of incoming) {
			if (edge.fromCol > maxCol) maxCol = edge.fromCol;
			if (edge.toCol > maxCol) maxCol = edge.toCol;
		}
		for (const edge of outgoing) {
			if (edge.fromCol > maxCol) maxCol = edge.fromCol;
			if (edge.toCol > maxCol) maxCol = edge.toCol;
		}

		rows.push({
			commit,
			lane,
			colorIdx: laneColor,
			...(laneBranch ? { branch: laneBranch } : {}),
			isMerge: commit.parents.length > 1,
			isSquashMerge: (commit.squashParents?.length ?? 0) > 0,
			hasTop,
			hasBottom,
			passThrough,
			incoming,
			outgoing,
			laneCount: maxCol + 1,
		});
	}

	return rows;
}

export function parseGitCommitDetail(payload: unknown): GitCommitDetail | null {
	const rec = asRecord(payload);
	if (!rec) return null;
	const sha = asString(rec.sha);
	if (!sha) return null;
	const date = asString(rec.date);
	const email = asString(rec.email);
	const note = asString(rec.note);
	const refs = Array.isArray(rec.refs)
		? rec.refs.filter((r): r is string => typeof r === "string" && Boolean(r))
		: [];
	const rawFiles = Array.isArray(rec.files) ? rec.files : [];
	const files: {
		path: string;
		additions?: number;
		deletions?: number;
		binary?: boolean;
	}[] = [];
	for (const entry of rawFiles) {
		const f = asRecord(entry);
		if (!f) continue;
		const path = asString(f.path);
		if (!path) continue;
		files.push({
			path,
			...(typeof f.additions === "number" ? { additions: f.additions } : {}),
			...(typeof f.deletions === "number" ? { deletions: f.deletions } : {}),
			...(f.binary === true ? { binary: true } : {}),
		});
	}
	return {
		sha,
		shortSha: asString(rec.shortSha, sha.slice(0, 7)),
		subject: asString(rec.subject, "(no subject)"),
		author: asString(rec.author),
		...(email ? { email } : {}),
		...(date ? { date } : {}),
		refs,
		parents: asStringList(rec.parents),
		body: asString(rec.body),
		diff: asString(rec.diff),
		truncated: rec.truncated === true,
		...(note ? { note } : {}),
		files,
	};
}

export function parseGitTags(payload: unknown): GitTagInfo[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.tags) ? root.tags : [];
	const tags: GitTagInfo[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const name = asString(rec.name);
		if (!name) continue;
		const date = asString(rec.date);
		const subject = asString(rec.subject);
		tags.push({
			name,
			sha: asString(rec.sha),
			annotated: rec.annotated === true,
			...(date ? { date } : {}),
			...(subject ? { subject } : {}),
		});
	}
	return tags;
}

export function parseGitStashes(payload: unknown): GitStashInfo[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.stashes) ? root.stashes : [];
	const stashes: GitStashInfo[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const ref = asString(rec.ref);
		if (!ref) continue;
		const branch = asString(rec.branch);
		const date = asString(rec.date);
		stashes.push({
			index: asNumber(rec.index, stashes.length),
			ref,
			...(branch ? { branch } : {}),
			message: asString(rec.message, ref),
			...(date ? { date } : {}),
		});
	}
	return stashes;
}

export function parseGitWorktrees(payload: unknown): GitWorktreeInfo[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.worktrees) ? root.worktrees : [];
	const worktrees: GitWorktreeInfo[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const path = asString(rec.path);
		if (!path) continue;
		const head = asString(rec.head);
		const branch = asString(rec.branch);
		const locked = asString(rec.locked);
		const prunable = asString(rec.prunable);
		const updatedAt = asString(rec.updatedAt);
		worktrees.push({
			path,
			...(head ? { head } : {}),
			...(branch ? { branch } : {}),
			detached: rec.detached === true,
			bare: rec.bare === true,
			main: rec.main === true,
			current: rec.current === true,
			...(locked ? { locked } : {}),
			...(prunable ? { prunable } : {}),
			...(updatedAt ? { updatedAt } : {}),
			...(rec.merged === true ? { merged: true } : {}),
		});
	}
	return worktrees;
}

export function parseGitRemotes(payload: unknown): GitRemoteInfo[] {
	const root = asRecord(payload);
	const raw = Array.isArray(root?.remotes) ? root.remotes : [];
	const remotes: GitRemoteInfo[] = [];
	for (const entry of raw) {
		const rec = asRecord(entry);
		if (!rec) continue;
		const name = asString(rec.name);
		if (!name) continue;
		remotes.push({
			name,
			fetchUrl: asString(rec.fetchUrl || rec.url),
			pushUrl: asString(rec.pushUrl || rec.fetchUrl || rec.url),
		});
	}
	return remotes;
}

export function parseGitOperation(payload: unknown): GitOperationInfo | null {
	const rec = asRecord(payload);
	const op = asRecord(rec?.operation) ?? rec;
	if (!op) return null;
	const kind = op.operation;
	if (
		kind !== "cherry-pick" &&
		kind !== "rebase" &&
		kind !== "merge" &&
		kind !== "revert"
	) {
		return null;
	}
	const current = asString(op.current);
	const source = asString(op.source);
	const onto = asString(op.onto);
	const conflicts = Array.isArray(op.conflicts)
		? op.conflicts.filter(
				(c): c is string => typeof c === "string" && Boolean(c),
			)
		: [];
	return {
		operation: kind,
		...(current ? { current } : {}),
		...(source ? { source } : {}),
		...(onto ? { onto } : {}),
		conflicts,
	};
}

export function parseGitWriteOutcome(
	payload: unknown,
): GitWriteOutcomeParsed | null {
	const rec = asRecord(payload);
	if (!rec) return null;
	const digest = asString(rec.digest);
	if (rec.status === "confirmation-required" && digest) {
		const intent = asRecord(rec.intent);
		return {
			status: "confirmation-required",
			digest,
			action: asString(intent?.action),
			target: asString(intent?.target),
			repository: asString(intent?.repository),
		};
	}
	if ((rec.status === "completed" || rec.status === "replayed") && digest) {
		const outcome = asRecord(rec.outcome);
		const reason = asString(outcome?.reason);
		return {
			status: rec.status,
			digest,
			outcomeStatus: asString(outcome?.status, "completed"),
			output: asString(outcome?.output),
			...(reason ? { reason } : {}),
		};
	}
	return null;
}

export function gitWriteNeedsConfirmation(action: string): boolean {
	return (
		action === "push-force" ||
		action === "rebase" ||
		action === "rebase-interactive" ||
		action === "revert" ||
		action === "tag-delete" ||
		action === "stash-drop" ||
		action === "discard-paths"
	);
}

export type GitRebaseAction = "pick" | "reword" | "squash" | "fixup" | "drop";

export interface GitRebasePlanItem {
	readonly sha: string;
	readonly shortSha: string;
	readonly subject: string;
	readonly author: string;
	readonly action: GitRebaseAction;
	readonly message?: string;
}

export interface GitLinearRebaseRange {
	readonly headSha: string;
	readonly onto: string;
	readonly commits: readonly GitCommitSummary[];
}

export function collectLinearRebaseRange(
	commits: readonly GitCommitSummary[],
	targetSha: string,
): GitLinearRebaseRange | null {
	if (!targetSha || commits.length === 0) return null;
	const bySha = new Map<string, GitCommitSummary>();
	let headCommit: GitCommitSummary | undefined;
	for (const c of commits) {
		bySha.set(c.sha, c);
		if (!headCommit && c.refs.some((r) => classifyGitRef(r).kind === "head")) {
			headCommit = c;
		}
	}
	if (!headCommit) return null;
	const chain: GitCommitSummary[] = [];
	const visited = new Set<string>();
	let cursor: GitCommitSummary | undefined = headCommit;
	while (cursor && chain.length < 50) {
		if (visited.has(cursor.sha)) return null;
		visited.add(cursor.sha);
		if (cursor.parents.length > 1) return null;
		chain.push(cursor);
		if (cursor.sha === targetSha) {
			const onto = cursor.parents[0] ?? "--root";
			return {
				headSha: headCommit.sha,
				onto,
				commits: chain.reverse(),
			};
		}
		const parentSha: string | undefined = cursor.parents[0];
		cursor = parentSha ? bySha.get(parentSha) : undefined;
	}
	return null;
}

export function validateRebasePlan(
	onto: string,
	items: readonly GitRebasePlanItem[],
): string | null {
	if (items.length === 0) return "No commits in rebase plan.";
	let firstKept = false;
	for (const item of items) {
		if (item.action === "reword" && !item.message?.trim()) {
			return `Commit ${item.shortSha} requires a commit message.`;
		}
		if (item.action !== "drop") {
			if (!firstKept) {
				if (item.action === "squash" || item.action === "fixup") {
					return "First kept commit cannot be squash or fixup.";
				}
				firstKept = true;
			}
		}
	}
	if (onto === "--root" && !firstKept) {
		return "Root rebase must keep at least one commit.";
	}
	return null;
}

function expandNumstatRenamePaths(filePath: string): string[] {
	const clean = (value: string) =>
		value.replace(/\/{2,}/g, "/").replace(/^\/+/, "");
	const braced = /^(.*)\{([^{}]*) => ([^{}]*)\}(.*)$/.exec(filePath);
	if (braced) {
		const [, prefix = "", oldPart = "", newPart = "", suffix = ""] = braced;
		return [
			clean(`${prefix}${newPart}${suffix}`),
			clean(`${prefix}${oldPart}${suffix}`),
		].filter(Boolean);
	}
	const arrow = filePath.indexOf(" => ");
	if (arrow >= 0) {
		return [
			clean(filePath.slice(arrow + 4)),
			clean(filePath.slice(0, arrow)),
		].filter(Boolean);
	}
	return [clean(filePath)].filter(Boolean);
}

export function extractFileDiffFromPatch(
	diff: string,
	filePath: string,
): string {
	if (!diff || !filePath) return "";
	const sections = diff.split(/(?=^diff --git )/m);
	const candidates = expandNumstatRenamePaths(filePath);
	for (const section of sections) {
		if (!section.startsWith("diff --git ")) continue;
		const lines = section.split("\n", 8);
		const header = lines[0] ?? "";
		for (const candidate of candidates) {
			if (
				header.endsWith(` b/${candidate}`) ||
				header.endsWith(` "b/${candidate}"`) ||
				header.includes(` a/${candidate} b/`) ||
				header.includes(` "a/${candidate}" `)
			) {
				return section.trimEnd();
			}
			for (const line of lines.slice(1)) {
				if (
					line === `+++ b/${candidate}` ||
					line === `+++ "b/${candidate}"` ||
					line === `--- a/${candidate}` ||
					line === `--- "a/${candidate}"` ||
					line === `rename to ${candidate}` ||
					line === `rename from ${candidate}`
				) {
					return section.trimEnd();
				}
			}
		}
	}
	return "";
}

export function filesInFolder<T>(
	files: readonly T[],
	getPath: (item: T) => string,
	folderId: string,
): T[] {
	const prefix = `${folderId}/`;
	return files.filter((item) => getPath(item).startsWith(prefix));
}

export function gitKindGlyph(kind: string): string {
	switch (kind) {
		case "modified":
			return "M";
		case "added":
			return "A";
		case "deleted":
			return "D";
		case "renamed":
			return "R";
		case "copied":
			return "C";
		case "conflicted":
			return "!";
		case "untracked":
			return "?";
		default:
			return kind.slice(0, 1).toUpperCase() || "•";
	}
}

export function gitKindVariant(
	kind: string,
): "success" | "warning" | "danger" | "accent" | "neutral" {
	switch (kind) {
		case "added":
		case "untracked":
			return "success";
		case "deleted":
		case "conflicted":
			return "danger";
		case "modified":
		case "renamed":
		case "copied":
			return "warning";
		default:
			return "neutral";
	}
}

export function gitFileLineSummary(file: GitFileChange): string {
	const parts: string[] = [];
	if (typeof file.additions === "number" && file.additions > 0) {
		parts.push(`+${file.additions}`);
	}
	if (typeof file.deletions === "number" && file.deletions > 0) {
		parts.push(`-${file.deletions}`);
	}
	return parts.join(" ");
}

export function filterGitFiles(
	files: readonly GitFileChange[],
	query: string,
): GitFileChange[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return [...files];
	return files.filter(
		(file) =>
			file.path.toLowerCase().includes(needle) ||
			file.status.toLowerCase().includes(needle),
	);
}

export type PathTreeEntry<T> =
	| {
			readonly kind: "folder";
			readonly id: string;
			readonly name: string;
			readonly depth: number;
			readonly collapsed: boolean;
			readonly count: number;
	  }
	| {
			readonly kind: "item";
			readonly id: string;
			readonly name: string;
			readonly depth: number;
			readonly item: T;
	  };

interface PathTreeDirNode<T> {
	name: string;
	path: string;
	dirs: Map<string, PathTreeDirNode<T>>;
	items: { name: string; path: string; item: T }[];
}

function compactPathTreeDir<T>(node: PathTreeDirNode<T>): PathTreeDirNode<T> {
	const compactedChildren = new Map<string, PathTreeDirNode<T>>();
	for (const [, child] of node.dirs) {
		const next = compactPathTreeDir(child);
		compactedChildren.set(next.name, next);
	}
	node.dirs = compactedChildren;
	if (node.path && node.items.length === 0 && node.dirs.size === 1) {
		const only = [...node.dirs.values()][0];
		if (only) {
			return {
				name: `${node.name}/${only.name}`,
				path: only.path,
				dirs: only.dirs,
				items: only.items,
			};
		}
	}
	return node;
}

function countPathTreeItems<T>(node: PathTreeDirNode<T>): number {
	let total = node.items.length;
	for (const child of node.dirs.values()) {
		total += countPathTreeItems(child);
	}
	return total;
}

export function buildPathTree<T>(
	items: readonly T[],
	getPath: (item: T) => string,
	collapsedDirs: ReadonlySet<string>,
): PathTreeEntry<T>[] {
	const root: PathTreeDirNode<T> = {
		name: "",
		path: "",
		dirs: new Map(),
		items: [],
	};
	for (const item of items) {
		const fullPath = getPath(item);
		const parts = fullPath.split("/").filter(Boolean);
		if (parts.length === 0) continue;
		let node = root;
		let prefix = "";
		for (let i = 0; i < parts.length - 1; i += 1) {
			const seg = parts[i] ?? "";
			prefix = prefix ? `${prefix}/${seg}` : seg;
			let child = node.dirs.get(seg);
			if (!child) {
				child = { name: seg, path: prefix, dirs: new Map(), items: [] };
				node.dirs.set(seg, child);
			}
			node = child;
		}
		const leafName = parts[parts.length - 1] ?? fullPath;
		node.items.push({ name: leafName, path: fullPath, item });
	}

	const compacted = compactPathTreeDir(root);
	const entries: PathTreeEntry<T>[] = [];

	const walk = (node: PathTreeDirNode<T>, depth: number) => {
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
				count: countPathTreeItems(dir),
			});
			if (!collapsed) walk(dir, depth + 1);
		}
		const sortedItems = [...node.items].sort((a, b) =>
			a.name.localeCompare(b.name),
		);
		for (const entry of sortedItems) {
			entries.push({
				kind: "item",
				id: entry.path,
				name: entry.name,
				depth,
				item: entry.item,
			});
		}
	};

	walk(compacted, 0);
	return entries;
}

export function filterGitBranches<T extends { readonly name: string }>(
	branches: readonly T[],
	query: string,
): T[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return [...branches];
	return branches.filter((b) => b.name.toLowerCase().includes(needle));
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

export type LogTokenKind =
	| "plain"
	| "timestamp"
	| "error"
	| "warn"
	| "info"
	| "debug"
	| "success"
	| "url"
	| "string"
	| "key";

export interface LogToken {
	readonly text: string;
	readonly kind: LogTokenKind;
}

export function isJsonDocument(content: string): boolean {
	const trimmed = content.trim();
	if (
		!(trimmed.startsWith("{") && trimmed.endsWith("}")) &&
		!(trimmed.startsWith("[") && trimmed.endsWith("]"))
	) {
		return false;
	}
	try {
		JSON.parse(trimmed);
		return true;
	} catch {
		return false;
	}
}

const LOG_TOKEN_RE =
	/(\[\d{2}\/[A-Za-z]{3}\/\d{4}:\d{2}:\d{2}:\d{2}\s+[+-]\d{4}\]|\d{4}[/-]\d{2}[/-]\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)|(\[(?:error|crit|alert|emerg|fatal)\]|(?:\b(?:ERROR|FATAL|PANIC|CRITICAL|ERR)\b))|(\[(?:warn|warning)\]|(?:\b(?:WARN|WARNING)\b))|(\[(?:notice|info)\]|(?:\b(?:INFO|NOTICE)\b))|(\[(?:debug|trace)\]|(?:\b(?:DEBUG|TRACE)\b))|(\b(?:DONE|READY|PASSED|SUCCESS)\b)|(https?:\/\/[^\s"',)]+)|("[^"\n]*")|(\b(?:client|server|request|upstream|host|referrer|referer|status|error|duration|method|path|service|level|msg):)|((?<="\s)(?:[23]\d{2}|4\d{2}|5\d{2})(?=\s))/g;

export function tokenizeLogLine(line: string): LogToken[] {
	if (!line) return [];
	const tokens: LogToken[] = [];
	let lastIndex = 0;
	LOG_TOKEN_RE.lastIndex = 0;
	for (
		let match = LOG_TOKEN_RE.exec(line);
		match;
		match = LOG_TOKEN_RE.exec(line)
	) {
		const start = match.index;
		if (start > lastIndex) {
			tokens.push({ text: line.slice(lastIndex, start), kind: "plain" });
		}
		const text = match[0];
		let kind: LogTokenKind = "plain";
		if (match[1]) kind = "timestamp";
		else if (match[2]) kind = "error";
		else if (match[3]) kind = "warn";
		else if (match[4]) kind = "info";
		else if (match[5]) kind = "debug";
		else if (match[6]) kind = "success";
		else if (match[7]) kind = "url";
		else if (match[8]) kind = "string";
		else if (match[9]) kind = "key";
		else if (match[10]) {
			kind = text.startsWith("5")
				? "error"
				: text.startsWith("4")
					? "warn"
					: "success";
		}
		tokens.push({ text, kind });
		lastIndex = start + text.length;
	}
	if (lastIndex < line.length) {
		tokens.push({ text: line.slice(lastIndex), kind: "plain" });
	}
	return tokens;
}

export interface TelemetrySpanEvent {
	readonly time: number;
	readonly name: string;
	readonly attributes: Record<string, string>;
}

export interface TelemetrySpanNode {
	readonly spanId: string;
	readonly parentSpanId?: string;
	readonly name: string;
	readonly serviceName?: string;
	readonly kind?: string;
	readonly status: string;
	readonly statusMessage?: string;
	readonly startTime: number;
	readonly endTime: number;
	readonly durationMs: number;
	readonly attributes: Record<string, string>;
	readonly events: readonly TelemetrySpanEvent[];
	readonly children: readonly TelemetrySpanNode[];
}

export interface TelemetryWaterfallRow {
	readonly span: TelemetrySpanNode;
	readonly depth: number;
	readonly offsetMs: number;
	readonly offsetPct: number;
	readonly widthPct: number;
	readonly isError: boolean;
}

export interface TelemetryTraceSummary {
	readonly app: string;
	readonly traceId: string;
	readonly root: string;
	readonly serviceName?: string;
	readonly spanCount: number;
	readonly startTime: number;
	readonly endTime: number;
	readonly durationMs: number;
	readonly errors: number;
}

export interface TelemetryTraceDetail {
	readonly app: string;
	readonly traceId: string;
	readonly startTime: number;
	readonly endTime: number;
	readonly totalDurationMs: number;
	readonly spanCount: number;
	readonly errorCount: number;
	readonly tree: readonly TelemetrySpanNode[];
	readonly rows: readonly TelemetryWaterfallRow[];
}

export interface TelemetryMetricPoint {
	readonly time: number;
	readonly startTime?: number;
	readonly value?: number;
	readonly count?: number;
	readonly sum?: number;
	readonly min?: number;
	readonly max?: number;
	readonly attributes: Record<string, string>;
}

export interface TelemetryMetricRow {
	readonly app: string;
	readonly name: string;
	readonly description?: string;
	readonly unit?: string;
	readonly type: "gauge" | "sum" | "histogram" | "summary" | "unknown";
	readonly isMonotonic?: boolean;
	readonly serviceName?: string;
	readonly dataPoints: readonly TelemetryMetricPoint[];
	readonly latestValueDisplay: string;
	readonly latestTime: number;
}

export interface TelemetrySnapshotParsed {
	readonly app: string;
	readonly transport: string;
	readonly bytes: number;
	readonly traces: readonly TelemetryTraceSummary[];
	readonly metrics: readonly TelemetryMetricRow[];
}

export function isSpanError(status: string): boolean {
	const lower = status.trim().toLowerCase();
	return lower === "2" || lower === "error" || lower === "status_code_error";
}

export function formatSpanStatus(status: string): "error" | "ok" | "unset" {
	const lower = status.trim().toLowerCase();
	if (isSpanError(lower)) return "error";
	if (lower === "1" || lower === "ok" || lower === "status_code_ok") {
		return "ok";
	}
	return "unset";
}

export function formatDurationMs(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) return "0ms";
	if (ms < 1) return "<1ms";
	if (ms < 1000) return `${Math.round(ms)}ms`;
	if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`;
	return `${(ms / 60_000).toFixed(1)}m`;
}

export function formatTelemetryTime(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) return "—";
	const date = new Date(ms);
	if (Number.isNaN(date.getTime())) return "—";
	return date.toISOString().slice(11, 23);
}

function formatNumberCompact(value: number): string {
	if (!Number.isFinite(value)) return "—";
	if (Number.isInteger(value)) return String(value);
	if (Math.abs(value) >= 100) return value.toFixed(1);
	if (Math.abs(value) >= 1) return value.toFixed(2);
	return value.toPrecision(3);
}

export function formatMetricNumber(value: number, unit?: string): string {
	const suffix = unit && unit !== "1" ? ` ${unit}` : "";
	return `${formatNumberCompact(value)}${suffix}`;
}

export function formatMetricPointValue(
	point: TelemetryMetricPoint | undefined,
	unit?: string,
): string {
	if (!point) return "—";
	const suffix = unit && unit !== "1" ? ` ${unit}` : "";
	if (typeof point.value === "number") {
		return formatMetricNumber(point.value, unit);
	}
	const parts: string[] = [];
	if (typeof point.count === "number") {
		parts.push(`n=${formatNumberCompact(point.count)}`);
	}
	if (typeof point.sum === "number") {
		if (typeof point.count === "number" && point.count > 0) {
			parts.push(
				`avg=${formatNumberCompact(point.sum / point.count)}${suffix}`,
			);
		} else {
			parts.push(`sum=${formatNumberCompact(point.sum)}${suffix}`);
		}
	}
	if (typeof point.min === "number" && typeof point.max === "number") {
		parts.push(
			`${formatNumberCompact(point.min)}–${formatNumberCompact(point.max)}${suffix}`,
		);
	}
	return parts.length > 0 ? parts.join(" · ") : "—";
}

function parseAttributesRecord(raw: unknown): Record<string, string> {
	const rec = asRecord(raw);
	if (!rec) return {};
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(rec)) {
		if (typeof v === "string") out[k] = v;
		else if (typeof v === "number" || typeof v === "boolean") {
			out[k] = String(v);
		}
	}
	return out;
}

function parseSpanNode(raw: unknown, depth = 0): TelemetrySpanNode | null {
	if (depth > 32) return null;
	const rec = asRecord(raw);
	if (!rec) return null;
	const spanId = asString(rec.spanId);
	if (!spanId) return null;
	const startTime = asNumber(rec.startTime, 0);
	const endTime = asNumber(rec.endTime, startTime);
	const durationMs =
		typeof rec.durationMs === "number" && Number.isFinite(rec.durationMs)
			? Math.max(0, rec.durationMs)
			: Math.max(0, endTime - startTime);
	const parentSpanId = asString(rec.parentSpanId);
	const serviceName = asString(rec.serviceName);
	const kind = asString(rec.kind);
	const statusMessage = asString(rec.statusMessage);
	const rawEvents = Array.isArray(rec.events) ? rec.events : [];
	const events: TelemetrySpanEvent[] = [];
	for (const ev of rawEvents) {
		const evRec = asRecord(ev);
		if (!evRec) continue;
		const name = asString(evRec.name);
		if (!name) continue;
		events.push({
			time: asNumber(evRec.time, 0),
			name,
			attributes: parseAttributesRecord(evRec.attributes),
		});
	}
	const rawChildren = Array.isArray(rec.children) ? rec.children : [];
	const children: TelemetrySpanNode[] = [];
	for (const child of rawChildren) {
		const parsed = parseSpanNode(child, depth + 1);
		if (parsed) children.push(parsed);
	}
	return {
		spanId,
		...(parentSpanId ? { parentSpanId } : {}),
		name: asString(rec.name, "(unnamed)"),
		...(serviceName ? { serviceName } : {}),
		...(kind ? { kind } : {}),
		status: asString(rec.status, "unset"),
		...(statusMessage ? { statusMessage } : {}),
		startTime,
		endTime,
		durationMs,
		attributes: parseAttributesRecord(rec.attributes),
		events,
		children,
	};
}

export function flattenSpanTreeForWaterfall(
	tree: readonly TelemetrySpanNode[],
	traceStart: number,
	totalDurationMs: number,
): TelemetryWaterfallRow[] {
	const rows: TelemetryWaterfallRow[] = [];
	const denom = Math.max(1, totalDurationMs);
	const walk = (nodes: readonly TelemetrySpanNode[], depth: number) => {
		for (const span of nodes) {
			if (rows.length >= 500 || depth > 24) return;
			const offsetMs = Math.max(0, span.startTime - traceStart);
			const rawOffsetPct = (offsetMs / denom) * 100;
			const offsetPct = Math.max(0, Math.min(98, rawOffsetPct));
			const rawWidthPct = (Math.max(0, span.durationMs) / denom) * 100;
			const widthPct = Math.max(1.5, Math.min(100 - offsetPct, rawWidthPct));
			rows.push({
				span,
				depth,
				offsetMs,
				offsetPct: Math.round(offsetPct * 10) / 10,
				widthPct: Math.round(widthPct * 10) / 10,
				isError: isSpanError(span.status),
			});
			walk(span.children, depth + 1);
		}
	};
	walk(tree, 0);
	return rows;
}

export function parseTelemetrySnapshot(
	payload: unknown,
	fallbackApp: string,
): TelemetrySnapshotParsed {
	const rec = asRecord(payload);
	const app = asString(rec?.app, fallbackApp);
	const transport = asString(rec?.transport, "unknown");
	const bytes = asNumber(rec?.bytes, 0);
	const rawTraces = Array.isArray(rec?.traces) ? rec.traces : [];
	const traces: TelemetryTraceSummary[] = [];
	for (const item of rawTraces) {
		const t = asRecord(item);
		if (!t) continue;
		const traceId = asString(t.traceId);
		if (!traceId) continue;
		const startTime = asNumber(t.startTime, 0);
		const endTime = asNumber(t.endTime, startTime);
		const durationMs =
			typeof t.durationMs === "number" && Number.isFinite(t.durationMs)
				? Math.max(0, t.durationMs)
				: Math.max(0, endTime - startTime);
		const serviceName = asString(t.serviceName);
		traces.push({
			app,
			traceId,
			root: asString(t.root, "(unnamed)"),
			...(serviceName ? { serviceName } : {}),
			spanCount: asNumber(t.spanCount, 0),
			startTime,
			endTime,
			durationMs,
			errors: asNumber(t.errors, 0),
		});
	}

	const rawMetrics = Array.isArray(rec?.metrics) ? rec.metrics : [];
	const metrics: TelemetryMetricRow[] = [];
	for (const item of rawMetrics) {
		const m = asRecord(item);
		if (!m) continue;
		const name = asString(m.name);
		if (!name) continue;
		const rawType = asString(m.type, "unknown");
		const type: TelemetryMetricRow["type"] =
			rawType === "gauge" ||
			rawType === "sum" ||
			rawType === "histogram" ||
			rawType === "summary"
				? rawType
				: "unknown";
		const description = asString(m.description);
		const unit = asString(m.unit);
		const serviceName = asString(m.serviceName);
		const rawPoints = Array.isArray(m.dataPoints) ? m.dataPoints : [];
		const dataPoints: TelemetryMetricPoint[] = [];
		for (const pt of rawPoints) {
			const p = asRecord(pt);
			if (!p) continue;
			dataPoints.push({
				time: asNumber(p.time, 0),
				...(typeof p.startTime === "number" ? { startTime: p.startTime } : {}),
				...(typeof p.value === "number" ? { value: p.value } : {}),
				...(typeof p.count === "number" ? { count: p.count } : {}),
				...(typeof p.sum === "number" ? { sum: p.sum } : {}),
				...(typeof p.min === "number" ? { min: p.min } : {}),
				...(typeof p.max === "number" ? { max: p.max } : {}),
				attributes: parseAttributesRecord(p.attributes),
			});
		}
		const latest = dataPoints[dataPoints.length - 1];
		metrics.push({
			app,
			name,
			...(description ? { description } : {}),
			...(unit ? { unit } : {}),
			type,
			...(typeof m.isMonotonic === "boolean"
				? { isMonotonic: m.isMonotonic }
				: {}),
			...(serviceName ? { serviceName } : {}),
			dataPoints,
			latestValueDisplay: formatMetricPointValue(latest, unit),
			latestTime: latest?.time ?? 0,
		});
	}

	return { app, transport, bytes, traces, metrics };
}

export function parseTelemetryTraceDetail(
	payload: unknown,
	fallbackApp: string,
): TelemetryTraceDetail | null {
	const rec = asRecord(payload);
	if (!rec) return null;
	const app = asString(rec.app, fallbackApp);
	const traceRec = asRecord(rec.trace);
	if (!traceRec) return null;
	const traceId = asString(traceRec.traceId);
	if (!traceId) return null;
	const rawTree = Array.isArray(traceRec.tree) ? traceRec.tree : [];
	const tree: TelemetrySpanNode[] = [];
	for (const node of rawTree) {
		const parsed = parseSpanNode(node);
		if (parsed) tree.push(parsed);
	}
	const allSpans: TelemetrySpanNode[] = [];
	const collect = (nodes: readonly TelemetrySpanNode[]) => {
		for (const n of nodes) {
			allSpans.push(n);
			collect(n.children);
		}
	};
	collect(tree);
	const startTime =
		allSpans.length > 0 ? Math.min(...allSpans.map((s) => s.startTime)) : 0;
	const endTime =
		allSpans.length > 0
			? Math.max(...allSpans.map((s) => s.endTime))
			: startTime;
	const totalDurationMs = Math.max(0, endTime - startTime);
	const rows = flattenSpanTreeForWaterfall(tree, startTime, totalDurationMs);
	const errorCount = rows.filter((r) => r.isError).length;
	return {
		app,
		traceId,
		startTime,
		endTime,
		totalDurationMs,
		spanCount: rows.length,
		errorCount,
		tree,
		rows,
	};
}

export function filterTelemetryTraces(
	traces: readonly TelemetryTraceSummary[],
	appFilter: string,
	query: string,
	errorsOnly = false,
): TelemetryTraceSummary[] {
	const needle = query.trim().toLowerCase();
	return traces.filter((trace) => {
		if (errorsOnly && trace.errors <= 0) {
			return false;
		}
		if (appFilter && appFilter !== "all" && trace.app !== appFilter) {
			return false;
		}
		if (!needle) return true;
		return (
			trace.root.toLowerCase().includes(needle) ||
			trace.traceId.toLowerCase().includes(needle) ||
			trace.app.toLowerCase().includes(needle) ||
			(trace.serviceName?.toLowerCase().includes(needle) ?? false)
		);
	});
}

export function filterTelemetryAppOptions(
	appIds: readonly string[],
	query: string,
): Array<{ readonly value: string; readonly label: string }> {
	const needle = query.trim().toLowerCase();
	const unique = [...new Set(appIds.filter(Boolean))].sort((a, b) =>
		a.localeCompare(b),
	);
	const out: Array<{ readonly value: string; readonly label: string }> = [];
	if (!needle || "all apps".includes(needle)) {
		out.push({ value: "all", label: "All apps" });
	}
	for (const id of unique) {
		if (!needle || id.toLowerCase().includes(needle)) {
			out.push({ value: id, label: id });
		}
	}
	return out;
}

export function filterTelemetryMetrics(
	metrics: readonly TelemetryMetricRow[],
	appFilter: string,
	query: string,
): TelemetryMetricRow[] {
	const needle = query.trim().toLowerCase();
	return metrics.filter((metric) => {
		if (appFilter && appFilter !== "all" && metric.app !== appFilter) {
			return false;
		}
		if (!needle) return true;
		if (
			metric.name.toLowerCase().includes(needle) ||
			metric.app.toLowerCase().includes(needle) ||
			metric.type.toLowerCase().includes(needle) ||
			(metric.description?.toLowerCase().includes(needle) ?? false) ||
			(metric.unit?.toLowerCase().includes(needle) ?? false) ||
			(metric.serviceName?.toLowerCase().includes(needle) ?? false)
		) {
			return true;
		}
		return metric.dataPoints.some((pt) =>
			Object.entries(pt.attributes).some(
				([k, v]) =>
					k.toLowerCase().includes(needle) || v.toLowerCase().includes(needle),
			),
		);
	});
}

export interface TelemetryTraceStats {
	readonly total: number;
	readonly errorTraces: number;
	readonly errorRatePct: number;
	readonly p95DurationMs: number;
}

export function summarizeTelemetryTraces(
	traces: readonly TelemetryTraceSummary[],
	appFilter: string,
): TelemetryTraceStats {
	const scoped = filterTelemetryTraces(traces, appFilter, "");
	const total = scoped.length;
	const errorTraces = scoped.filter((t) => t.errors > 0).length;
	const durations = scoped
		.map((t) => t.durationMs)
		.filter((ms) => Number.isFinite(ms))
		.sort((a, b) => a - b);
	let p95DurationMs = 0;
	if (durations.length > 0) {
		const index = Math.min(
			durations.length - 1,
			Math.max(0, Math.ceil(durations.length * 0.95) - 1),
		);
		p95DurationMs = durations[index] ?? 0;
	}
	return {
		total,
		errorTraces,
		errorRatePct: total > 0 ? (errorTraces / total) * 100 : 0,
		p95DurationMs,
	};
}

export function formatTelemetryErrorRate(pct: number): string {
	if (!Number.isFinite(pct) || pct <= 0) return "0%";
	const fixed = pct.toFixed(1);
	return fixed.endsWith(".0") ? `${fixed.slice(0, -2)}%` : `${fixed}%`;
}

export interface TelemetryMetricsOverview {
	readonly total: number;
	readonly points: number;
	readonly apps: number;
}

export function summarizeTelemetryMetrics(
	metrics: readonly TelemetryMetricRow[],
	appFilter: string,
): TelemetryMetricsOverview {
	const scoped = filterTelemetryMetrics(metrics, appFilter, "");
	const appIds = new Set<string>();
	let points = 0;
	for (const metric of scoped) {
		appIds.add(metric.app);
		points += metric.dataPoints.length;
	}
	return { total: scoped.length, points, apps: appIds.size };
}

function metricPointNumber(
	point: TelemetryMetricPoint,
	type: TelemetryMetricRow["type"],
): number | null {
	const value =
		typeof point.value === "number" && Number.isFinite(point.value)
			? point.value
			: null;
	const count =
		typeof point.count === "number" && Number.isFinite(point.count)
			? point.count
			: null;
	const sum =
		typeof point.sum === "number" && Number.isFinite(point.sum)
			? point.sum
			: null;
	if (type === "histogram" || type === "summary") {
		if (count !== null && count > 0 && sum !== null) return sum / count;
		if (value !== null) return value;
		return sum;
	}
	if (value !== null) return value;
	if (count !== null && count > 0 && sum !== null) return sum / count;
	return sum;
}

export interface TelemetryMetricStats {
	readonly seriesValues: number[];
	readonly latestValue: number | null;
	readonly averageValue: number | null;
	readonly minValue: number | null;
	readonly maxValue: number | null;
	readonly pointCount: number;
}

export function summarizeTelemetryMetric(
	metric: TelemetryMetricRow,
): TelemetryMetricStats {
	const numbers: number[] = [];
	let minValue: number | null = null;
	let maxValue: number | null = null;
	const seeMin = (value: number | null) => {
		if (value === null || !Number.isFinite(value)) return;
		minValue = minValue === null ? value : Math.min(minValue, value);
	};
	const seeMax = (value: number | null) => {
		if (value === null || !Number.isFinite(value)) return;
		maxValue = maxValue === null ? value : Math.max(maxValue, value);
	};
	for (const point of metric.dataPoints) {
		const numeric = metricPointNumber(point, metric.type);
		if (numeric !== null) {
			numbers.push(numeric);
			seeMin(numeric);
			seeMax(numeric);
		}
		if (typeof point.min === "number" && Number.isFinite(point.min)) {
			seeMin(point.min);
		}
		if (typeof point.max === "number" && Number.isFinite(point.max)) {
			seeMax(point.max);
		}
	}
	const latestPoint = metric.dataPoints[metric.dataPoints.length - 1];
	const latestValue = latestPoint
		? metricPointNumber(latestPoint, metric.type)
		: null;
	const averageValue =
		numbers.length > 0
			? numbers.reduce((sum, value) => sum + value, 0) / numbers.length
			: null;
	return {
		seriesValues: numbers.slice(-16),
		latestValue,
		averageValue,
		minValue,
		maxValue,
		pointCount: metric.dataPoints.length,
	};
}

export function formatMetricRange(
	min: number,
	max: number,
	unit?: string,
): string {
	const suffix = unit && unit !== "1" ? ` ${unit}` : "";
	return `${formatNumberCompact(min)}–${formatNumberCompact(max)}${suffix}`;
}

export function formatMetricHeadlineValue(metric: TelemetryMetricRow): string {
	const latestPoint = metric.dataPoints[metric.dataPoints.length - 1];
	const numeric = latestPoint
		? metricPointNumber(latestPoint, metric.type)
		: null;
	if (metric.type === "histogram" || metric.type === "summary") {
		if (numeric !== null) {
			return `${formatMetricNumber(numeric, metric.unit)} avg`;
		}
		return metric.latestValueDisplay;
	}
	if (
		numeric !== null &&
		latestPoint &&
		(typeof latestPoint.value === "number" ||
			typeof latestPoint.sum === "number")
	) {
		return formatMetricNumber(numeric, metric.unit);
	}
	return metric.latestValueDisplay;
}

export function formatMetricLatestMeta(metric: TelemetryMetricRow): string {
	if (metric.type !== "histogram" && metric.type !== "summary") return "";
	const latestPoint = metric.dataPoints[metric.dataPoints.length - 1];
	if (!latestPoint) return "";
	const parts: string[] = [];
	if (
		typeof latestPoint.count === "number" &&
		Number.isFinite(latestPoint.count)
	) {
		parts.push(`n=${formatNumberCompact(latestPoint.count)}`);
	}
	if (
		typeof latestPoint.min === "number" &&
		typeof latestPoint.max === "number" &&
		Number.isFinite(latestPoint.min) &&
		Number.isFinite(latestPoint.max)
	) {
		parts.push(
			formatMetricRange(latestPoint.min, latestPoint.max, metric.unit),
		);
	}
	return parts.join(" · ");
}

export function formatMetricPointReading(
	point: TelemetryMetricPoint,
	type: TelemetryMetricRow["type"],
	unit?: string,
): string {
	const numeric = metricPointNumber(point, type);
	if (numeric !== null) return formatMetricNumber(numeric, unit);
	return formatMetricPointValue(point, unit);
}

export interface AgentGitToolEvent {
	readonly id: string;
	readonly active: boolean;
	readonly label: string;
}

const MUTATING_GIT_SHELL_RE =
	/(?:^|[;&|]\s*|\n\s*)git\s+(?:-[A-Za-z]\s+\S+\s+)*(commit|push|pull|fetch|checkout|switch|merge|rebase|cherry-pick|revert|reset|stash|add|rm|mv|tag|branch|worktree|apply|am|clean|restore)\b/i;

export function detectAgentGitToolPart(
	part: unknown,
): AgentGitToolEvent | null {
	const rec = asRecord(part);
	if (rec?.type !== "tool") return null;
	const id = asString(rec.callID) || asString(rec.id);
	if (!id) return null;
	const toolName = asString(rec.tool).toLowerCase();
	const state = asRecord(rec.state);
	const status = asString(state?.status).toLowerCase();
	if (
		status !== "pending" &&
		status !== "running" &&
		status !== "completed" &&
		status !== "error"
	) {
		return null;
	}
	const active = status === "pending" || status === "running";
	const input = asRecord(state?.input);

	if (
		toolName === "env_git_write" ||
		toolName === "env_git_action" ||
		toolName.endsWith("env_git_write") ||
		toolName.endsWith("env_git_action")
	) {
		const action = asString(input?.action);
		return {
			id,
			active,
			label: action ? `Agent: Git ${action}` : "Agent: Git operation",
		};
	}

	if (toolName === "shell" || toolName === "bash") {
		const command = asString(input?.command);
		const match = MUTATING_GIT_SHELL_RE.exec(command);
		if (!match) return null;
		const subcommand = match[1]?.toLowerCase() ?? "operation";
		return {
			id,
			active,
			label: `Agent: git ${subcommand}`,
		};
	}

	return null;
}
