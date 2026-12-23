import path from "node:path";

export type GitWorktreeSelectionSnapshot = {
	readonly worktree: string | null;
	readonly recent: string[];
};

export type GitWorktreeSelectionState = GitWorktreeSelectionSnapshot & {
	readonly sessionDirectory: string;
	readonly directory: string;
};

export type GitWorktreeSelectionOptions = {
	readonly sessionDirectory: (sessionID: string) => Promise<string | undefined>;
	readonly listWorktrees: (
		directory: string,
		signal?: AbortSignal,
	) => Promise<readonly string[]>;
	readonly canonicalize?: (absolutePath: string) => Promise<string>;
	readonly load?: (sessionID: string) => Promise<unknown>;
	readonly save?: (
		sessionID: string,
		snapshot: GitWorktreeSelectionSnapshot,
	) => Promise<void>;
	readonly onChange?: (
		sessionID: string,
		state: GitWorktreeSelectionState,
	) => void;
};

function record(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function nonEmpty(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeAbsolutePath(value: unknown): string | undefined {
	const text = nonEmpty(value);
	if (!text || !path.isAbsolute(text)) return undefined;
	return path.resolve(text);
}

function normalizeRecent(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const recent: string[] = [];
	for (const entry of value) {
		const normalized = normalizeAbsolutePath(entry);
		if (normalized && !recent.includes(normalized)) recent.push(normalized);
	}
	return recent;
}

function promoteRecent(recent: readonly string[], worktree: string): string[] {
	const normalized = normalizeAbsolutePath(worktree);
	if (!normalized) return normalizeRecent(recent);
	return [
		normalized,
		...normalizeRecent(recent).filter((entry) => entry !== normalized),
	];
}

function parseSelectionSnapshot(value: unknown): GitWorktreeSelectionSnapshot {
	if (typeof value === "string") {
		const worktree = normalizeAbsolutePath(value) ?? null;
		return { worktree, recent: worktree ? [worktree] : [] };
	}
	const stored = record(value);
	if (!stored) return { worktree: null, recent: [] };
	const worktree = normalizeAbsolutePath(stored.worktree) ?? null;
	const recent = normalizeRecent(stored.recent);
	return {
		worktree,
		recent: worktree ? promoteRecent(recent, worktree) : recent,
	};
}

function samePathList(left: readonly string[], right: readonly string[]) {
	return (
		left.length === right.length &&
		left.every((entry, index) => entry === right[index])
	);
}

export function worktreePathsFromResult(value: unknown): string[] {
	const root = record(value);
	const entries = root && Array.isArray(root.worktrees) ? root.worktrees : [];
	return entries.flatMap((entry) => {
		const worktreePath = nonEmpty(record(entry)?.path);
		return worktreePath ? [worktreePath] : [];
	});
}

export function worktreePrimaryPathFromResult(
	value: unknown,
): string | undefined {
	const root = record(value);
	const entries = root && Array.isArray(root.worktrees) ? root.worktrees : [];
	for (const entry of entries) {
		const worktree = record(entry);
		if (worktree?.main !== true) continue;
		return nonEmpty(worktree.path);
	}
	return undefined;
}

export function worktreePrunePrompt(primaryDirectory: string): string {
	return [
		`You are pruning already-merged Git worktrees for the repository whose primary worktree is ${primaryDirectory}.`,
		[
			"Task:",
			"1. Inspect the repository's worktrees and branches from the primary worktree.",
			"2. Identify linked worktrees whose branches have already been merged and can be removed safely.",
			"3. First suggest the list of worktrees to keep (always including the primary worktree) and the merged worktrees you propose removing, then ask the user to confirm.",
			"4. Do not remove any worktree until the user explicitly confirms. If the user changes the keep list, honor it.",
			"5. After confirmation, remove only the confirmed merged worktrees. Never remove the primary worktree, the current worktree, unmerged or locked worktrees, or worktrees with uncommitted changes. Leave branches intact unless the user asks otherwise.",
		].join("\n"),
		"Report the worktrees removed and the worktrees kept when finished.",
	].join("\n\n");
}

export function worktreeFamilyUnavailable(value: unknown): boolean {
	const note = record(value)?.note;
	return typeof note === "string" && note.length > 0;
}

export function worktreePathInFamily(
	family: readonly string[],
	candidate: string,
): string | undefined {
	const target = normalizeAbsolutePath(candidate);
	if (!target) return undefined;
	for (const entry of family) {
		const normalized = normalizeAbsolutePath(entry);
		if (normalized && normalized === target) return normalized;
	}
	return undefined;
}

function toolNamed(name: string, expected: string): boolean {
	if (name === expected) return true;
	for (const separator of ["/", ".", ":"])
		if (name.endsWith(`${separator}${expected}`)) return true;
	return name.length > expected.length && name.endsWith(`_${expected}`);
}

export function worktreeCreationPath(input: {
	readonly tools: readonly string[];
	readonly input: unknown;
	readonly output: unknown;
	readonly metadata?: unknown;
}): string | undefined {
	const tools = input.tools.filter(
		(name) => typeof name === "string" && name.length > 0,
	);
	const has = (name: string) => tools.some((tool) => toolNamed(tool, name));
	const request = record(input.input);
	const rawOutput = record(input.output);
	const output = record(rawOutput?.structuredContent) ?? rawOutput;
	const metadata = record(input.metadata);
	if (has("create_worktree"))
		return nonEmpty(output?.directory) ?? nonEmpty(metadata?.directory);
	if (has("start_agent")) {
		if (!request || record(request.worktree) === undefined) return undefined;
		return nonEmpty(output?.directory) ?? nonEmpty(metadata?.directory);
	}
	if (has("env_git_action")) {
		if (request?.action !== "worktree-add") return undefined;
		if (output?.status !== "completed") return undefined;
		return nonEmpty(output.path) ?? nonEmpty(request.path);
	}
	return undefined;
}

export function createGitWorktreeSelection(
	options: GitWorktreeSelectionOptions,
) {
	type LoadedSelection = {
		readonly snapshot: GitWorktreeSelectionSnapshot;
		readonly version: number;
		readonly historyReset: number;
	};
	type PendingLoad = {
		readonly version: number;
		readonly historyReset: number;
		promise?: Promise<LoadedSelection>;
	};
	type MatchedRecent = {
		readonly matched: string[];
		readonly candidates: string[];
	};
	const selected = new Map<string, GitWorktreeSelectionSnapshot>();
	const loaded = new Set<string>();
	const loading = new Map<string, PendingLoad>();
	const versions = new Map<string, number>();
	const historyResets = new Map<string, number>();
	const writes = new Map<string, Promise<void>>();
	const empty: GitWorktreeSelectionSnapshot = { worktree: null, recent: [] };

	function cloneSnapshot(
		snapshot: GitWorktreeSelectionSnapshot,
	): GitWorktreeSelectionSnapshot {
		return {
			worktree: snapshot.worktree,
			recent: [...snapshot.recent],
		};
	}

	function bump(sessionID: string) {
		const next = (versions.get(sessionID) ?? 0) + 1;
		versions.set(sessionID, next);
	}

	function resetHistory(sessionID: string) {
		const next = (historyResets.get(sessionID) ?? 0) + 1;
		historyResets.set(sessionID, next);
	}

	async function canonicalPath(normalized: string): Promise<string> {
		if (!options.canonicalize) return normalized;
		try {
			const canonical = await options.canonicalize(normalized);
			return normalizeAbsolutePath(canonical) ?? normalized;
		} catch {
			return normalized;
		}
	}

	async function canonicalFamily(
		family: readonly string[],
	): Promise<{ path: string; canonical: string }[]> {
		const entries = await Promise.all(
			family.map(async (entry) => {
				const path = normalizeAbsolutePath(entry);
				if (!path) return undefined;
				return { path, canonical: await canonicalPath(path) };
			}),
		);
		return entries.filter(
			(entry): entry is { path: string; canonical: string } =>
				entry !== undefined,
		);
	}

	function matchFamilyEntries(
		entries: readonly { path: string; canonical: string }[],
		canonicalCandidate: string,
	): string | undefined {
		const matched = worktreePathInFamily(
			entries.map((entry) => entry.canonical),
			canonicalCandidate,
		);
		if (!matched) return undefined;
		return entries.find((entry) => entry.canonical === matched)?.path;
	}

	async function matchRecentEntries(
		entries: readonly { path: string; canonical: string }[],
		recent: readonly string[],
	): Promise<string[]> {
		const matches = await Promise.all(
			recent.map(async (candidate) => {
				const canonical = await canonicalPath(candidate);
				return matchFamilyEntries(entries, canonical);
			}),
		);
		const matched: string[] = [];
		for (const entry of matches) {
			if (entry && !matched.includes(entry)) matched.push(entry);
		}
		return matched;
	}

	function recentCandidates(
		sessionID: string,
		baseRecent: readonly string[],
	): string[] {
		return normalizeRecent([
			...(selected.get(sessionID)?.recent ?? []),
			...baseRecent,
		]);
	}

	async function matchCurrentRecent(
		sessionID: string,
		entries: readonly { path: string; canonical: string }[],
		baseRecent: readonly string[],
		started: number,
	): Promise<MatchedRecent | undefined> {
		let candidates = recentCandidates(sessionID, baseRecent);
		for (;;) {
			const matched = await matchRecentEntries(entries, candidates);
			if ((versions.get(sessionID) ?? 0) !== started) return undefined;
			const latestCandidates = recentCandidates(sessionID, baseRecent);
			if (!samePathList(latestCandidates, candidates)) {
				candidates = latestCandidates;
				continue;
			}
			return { matched, candidates };
		}
	}

	async function persist(
		sessionID: string,
		snapshot: GitWorktreeSelectionSnapshot,
	) {
		if (!options.save) return;
		const value = cloneSnapshot(snapshot);
		const previous = writes.get(sessionID) ?? Promise.resolve();
		const next = previous
			.catch(() => {})
			.then(async () => {
				try {
					await options.save?.(sessionID, value);
				} catch {
					// Selection remains usable in memory for this process.
				}
			})
			.finally(() => {
				if (writes.get(sessionID) === next) writes.delete(sessionID);
			});
		writes.set(sessionID, next);
		await next;
	}

	function remember(sessionID: string, snapshot: GitWorktreeSelectionSnapshot) {
		bump(sessionID);
		selected.set(sessionID, cloneSnapshot(snapshot));
		loaded.add(sessionID);
	}

	function fallback(
		sessionDirectory: string,
		recent: readonly string[] = [],
	): GitWorktreeSelectionState {
		return {
			sessionDirectory,
			worktree: null,
			directory: sessionDirectory,
			recent: [...recent],
		};
	}

	function stateFor(
		sessionDirectory: string,
		snapshot: GitWorktreeSelectionSnapshot,
	): GitWorktreeSelectionState {
		if (!snapshot.worktree) return fallback(sessionDirectory, snapshot.recent);
		return {
			sessionDirectory,
			worktree: snapshot.worktree,
			directory: snapshot.worktree,
			recent: [...snapshot.recent],
		};
	}

	function currentState(
		sessionID: string,
		sessionDirectory: string,
	): GitWorktreeSelectionState {
		return stateFor(sessionDirectory, selected.get(sessionID) ?? empty);
	}

	async function reconcileLoadedRecent(
		sessionID: string,
		sessionDirectory: string,
		loadedSnapshot: GitWorktreeSelectionSnapshot,
	) {
		const current = selected.get(sessionID);
		if (!current) return;
		const mergedRecent = normalizeRecent([
			...current.recent,
			...loadedSnapshot.recent,
		]);
		if (samePathList(current.recent, mergedRecent)) return;
		const nextSnapshot: GitWorktreeSelectionSnapshot = {
			worktree: current.worktree,
			recent: mergedRecent,
		};
		selected.set(sessionID, nextSnapshot);
		const mergedState = stateFor(sessionDirectory, nextSnapshot);
		await persist(sessionID, nextSnapshot);
		const latest = selected.get(sessionID);
		if (
			latest &&
			latest.worktree === nextSnapshot.worktree &&
			samePathList(latest.recent, nextSnapshot.recent)
		)
			options.onChange?.(sessionID, mergedState);
	}

	function loadSelection(
		sessionID: string,
		sessionDirectory: string,
	): Promise<LoadedSelection> {
		if (loaded.has(sessionID)) {
			const snapshot = selected.get(sessionID) ?? empty;
			return Promise.resolve({
				snapshot: cloneSnapshot(snapshot),
				version: versions.get(sessionID) ?? 0,
				historyReset: historyResets.get(sessionID) ?? 0,
			});
		}
		const existing = loading.get(sessionID);
		if (existing?.promise) return existing.promise;
		const started = versions.get(sessionID) ?? 0;
		const startedHistoryReset = historyResets.get(sessionID) ?? 0;
		const entry: PendingLoad = {
			version: started,
			historyReset: startedHistoryReset,
		};
		const pending = (async (): Promise<LoadedSelection> => {
			let snapshot: GitWorktreeSelectionSnapshot = empty;
			if (options.load) {
				try {
					snapshot = parseSelectionSnapshot(await options.load(sessionID));
				} catch {
					snapshot = empty;
				}
			}
			const normalized = cloneSnapshot(snapshot);
			const currentVersion = versions.get(sessionID) ?? 0;
			const currentHistoryReset = historyResets.get(sessionID) ?? 0;
			if (currentVersion === started && !loaded.has(sessionID)) {
				selected.set(sessionID, normalized);
				loaded.add(sessionID);
			} else if (
				currentHistoryReset === startedHistoryReset &&
				loaded.has(sessionID)
			) {
				await reconcileLoadedRecent(sessionID, sessionDirectory, normalized);
			}
			return {
				snapshot: normalized,
				version: started,
				historyReset: startedHistoryReset,
			};
		})().finally(() => {
			if (loading.get(sessionID) === entry) loading.delete(sessionID);
		});
		entry.promise = pending;
		loading.set(sessionID, entry);
		return pending;
	}

	return {
		async state(
			sessionID: string,
			signal?: AbortSignal,
		): Promise<GitWorktreeSelectionState | undefined> {
			const started = versions.get(sessionID) ?? 0;
			const sessionDirectory = await options.sessionDirectory(sessionID);
			if (!sessionDirectory) return undefined;
			const loadedResult = await loadSelection(sessionID, sessionDirectory);
			if (
				(versions.get(sessionID) ?? 0) !== started ||
				loadedResult.version !== started
			)
				return currentState(sessionID, sessionDirectory);
			const snapshot = loadedResult.snapshot;
			if (!snapshot.worktree)
				return fallback(sessionDirectory, snapshot.recent);
			let entries: { path: string; canonical: string }[];
			try {
				entries = await canonicalFamily(
					await options.listWorktrees(sessionDirectory, signal),
				);
			} catch {
				if ((versions.get(sessionID) ?? 0) !== started)
					return currentState(sessionID, sessionDirectory);
				const latest = selected.get(sessionID);
				return fallback(
					sessionDirectory,
					latest
						? normalizeRecent([...latest.recent, ...snapshot.recent])
						: snapshot.recent,
				);
			}
			if ((versions.get(sessionID) ?? 0) !== started)
				return currentState(sessionID, sessionDirectory);
			const canonicalStored = await canonicalPath(snapshot.worktree);
			const kept = matchFamilyEntries(entries, canonicalStored);
			if (!kept) {
				if ((versions.get(sessionID) ?? 0) !== started)
					return currentState(sessionID, sessionDirectory);
				let recent: string[] = [];
				for (;;) {
					const matched = await matchCurrentRecent(
						sessionID,
						entries,
						snapshot.recent,
						started,
					);
					if (!matched || (versions.get(sessionID) ?? 0) !== started)
						return currentState(sessionID, sessionDirectory);
					if (
						!samePathList(
							recentCandidates(sessionID, snapshot.recent),
							matched.candidates,
						)
					)
						continue;
					recent = matched.matched;
					break;
				}
				const nextSnapshot: GitWorktreeSelectionSnapshot = {
					worktree: null,
					recent,
				};
				remember(sessionID, nextSnapshot);
				const committed = versions.get(sessionID) ?? 0;
				await persist(sessionID, nextSnapshot);
				const next = fallback(sessionDirectory, recent);
				if ((versions.get(sessionID) ?? 0) === committed)
					options.onChange?.(sessionID, next);
				return next;
			}
			let recent: string[] = [];
			for (;;) {
				const matched = await matchCurrentRecent(
					sessionID,
					entries,
					snapshot.recent,
					started,
				);
				if (!matched || (versions.get(sessionID) ?? 0) !== started)
					return currentState(sessionID, sessionDirectory);
				if (
					!samePathList(
						recentCandidates(sessionID, snapshot.recent),
						matched.candidates,
					)
				)
					continue;
				recent = promoteRecent(matched.matched, kept);
				break;
			}
			if (
				snapshot.worktree !== kept ||
				!samePathList(snapshot.recent, recent)
			) {
				selected.set(sessionID, { worktree: kept, recent: [...recent] });
				const committed = versions.get(sessionID) ?? 0;
				await persist(sessionID, { worktree: kept, recent });
				if ((versions.get(sessionID) ?? 0) !== committed)
					return currentState(sessionID, sessionDirectory);
			}
			return {
				sessionDirectory,
				worktree: kept,
				directory: kept,
				recent,
			};
		},
		async set(
			sessionID: string,
			candidate: string | null,
			callOptions: { readonly signal?: AbortSignal } = {},
		): Promise<GitWorktreeSelectionState> {
			const started = versions.get(sessionID) ?? 0;
			let committed = started;
			const ensureCurrent = () => {
				if ((versions.get(sessionID) ?? 0) !== started)
					throw new Error("Session changed while selecting a Git worktree.");
			};
			const ensureCommitted = () => {
				if ((versions.get(sessionID) ?? 0) !== committed)
					throw new Error("Session changed while selecting a Git worktree.");
			};
			const sessionDirectory = await options.sessionDirectory(sessionID);
			if (!sessionDirectory) throw new Error("Session is unavailable.");
			ensureCurrent();
			let snapshot: GitWorktreeSelectionSnapshot;
			if (loaded.has(sessionID)) {
				snapshot = selected.get(sessionID) ?? empty;
			} else if (loading.has(sessionID)) {
				snapshot = selected.get(sessionID) ?? empty;
			} else {
				const loadedResult = await loadSelection(sessionID, sessionDirectory);
				ensureCurrent();
				snapshot = loadedResult.snapshot;
			}
			if (candidate === null || candidate.trim() === "") {
				const latest = selected.get(sessionID) ?? snapshot;
				const nextSnapshot: GitWorktreeSelectionSnapshot = {
					worktree: null,
					recent: [...latest.recent],
				};
				remember(sessionID, nextSnapshot);
				committed = versions.get(sessionID) ?? 0;
				await persist(sessionID, nextSnapshot);
				ensureCommitted();
				const next = fallback(sessionDirectory, nextSnapshot.recent);
				options.onChange?.(sessionID, next);
				return next;
			}
			const target = normalizeAbsolutePath(candidate);
			if (!target) throw new Error("Worktree path must be absolute.");
			const canonicalTarget = await canonicalPath(target);
			ensureCurrent();
			let entries: { path: string; canonical: string }[];
			try {
				entries = await canonicalFamily(
					await options.listWorktrees(sessionDirectory, callOptions.signal),
				);
			} catch {
				throw new Error(
					"Could not inspect the session directory's worktree family.",
				);
			}
			ensureCurrent();
			const kept = matchFamilyEntries(entries, canonicalTarget);
			ensureCurrent();
			if (!kept)
				throw new Error(
					"Worktree is not in the session directory's repository family.",
				);
			let recent: string[] = [];
			for (;;) {
				const matched = await matchCurrentRecent(
					sessionID,
					entries,
					snapshot.recent,
					started,
				);
				ensureCurrent();
				if (!matched)
					throw new Error("Session changed while selecting a Git worktree.");
				if (
					!samePathList(
						recentCandidates(sessionID, snapshot.recent),
						matched.candidates,
					)
				)
					continue;
				recent = promoteRecent(matched.matched, kept);
				break;
			}
			const nextSnapshot: GitWorktreeSelectionSnapshot = {
				worktree: kept,
				recent,
			};
			remember(sessionID, nextSnapshot);
			committed = versions.get(sessionID) ?? 0;
			await persist(sessionID, nextSnapshot);
			ensureCommitted();
			const next = stateFor(sessionDirectory, nextSnapshot);
			options.onChange?.(sessionID, next);
			return next;
		},
		async clear(sessionID: string) {
			resetHistory(sessionID);
			const nextSnapshot: GitWorktreeSelectionSnapshot = {
				worktree: null,
				recent: [],
			};
			remember(sessionID, nextSnapshot);
			await persist(sessionID, nextSnapshot);
		},
		async forget(sessionID: string) {
			resetHistory(sessionID);
			bump(sessionID);
			selected.delete(sessionID);
			loaded.delete(sessionID);
			await persist(sessionID, empty);
		},
	};
}

export type GitWorktreeSelection = ReturnType<
	typeof createGitWorktreeSelection
>;
