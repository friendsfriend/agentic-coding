export type EnvTab = "apps" | "git" | "provider" | "history" | "telemetry";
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
}

export interface GitRemoteInfo {
	readonly name: string;
	readonly fetchUrl: string;
	readonly pushUrl: string;
}

export interface GitOperationInfo {
	readonly operation: "cherry-pick" | "rebase" | "merge";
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
		commits.push({
			sha,
			shortSha: asString(rec.shortSha, sha.slice(0, 7)),
			subject: asString(rec.subject, "(no subject)"),
			author: asString(rec.author),
			...(date ? { date } : {}),
			refs,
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
	if (kind !== "cherry-pick" && kind !== "rebase" && kind !== "merge") {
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
		action === "tag-delete" ||
		action === "stash-drop" ||
		action === "discard-paths"
	);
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
