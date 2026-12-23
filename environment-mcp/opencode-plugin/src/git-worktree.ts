import path from "node:path";

export type GitWorktreeSelectionState = {
	readonly sessionDirectory: string;
	readonly worktree: string | null;
	readonly directory: string;
};

export type GitWorktreeSelectionOptions = {
	readonly sessionDirectory: (sessionID: string) => Promise<string | undefined>;
	readonly listWorktrees: (
		directory: string,
		signal?: AbortSignal,
	) => Promise<readonly string[]>;
	readonly canonicalize?: (absolutePath: string) => Promise<string>;
	readonly load?: (sessionID: string) => Promise<string | undefined>;
	readonly save?: (sessionID: string, worktree: string | null) => Promise<void>;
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

export function worktreePathsFromResult(value: unknown): string[] {
	const root = record(value);
	const entries = root && Array.isArray(root.worktrees) ? root.worktrees : [];
	return entries.flatMap((entry) => {
		const worktreePath = nonEmpty(record(entry)?.path);
		return worktreePath ? [worktreePath] : [];
	});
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
	const selected = new Map<string, string | null>();
	const loaded = new Set<string>();
	const loading = new Map<string, Promise<string | null>>();
	const versions = new Map<string, number>();
	const writes = new Map<string, Promise<void>>();

	function bump(sessionID: string) {
		const next = (versions.get(sessionID) ?? 0) + 1;
		versions.set(sessionID, next);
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

	async function matchFamily(
		family: readonly string[],
		canonicalCandidate: string,
	): Promise<string | undefined> {
		const entries = await canonicalFamily(family);
		const matched = worktreePathInFamily(
			entries.map((entry) => entry.canonical),
			canonicalCandidate,
		);
		if (!matched) return undefined;
		return entries.find((entry) => entry.canonical === matched)?.path;
	}

	function loadSelection(sessionID: string): Promise<string | null> {
		if (loaded.has(sessionID))
			return Promise.resolve(selected.get(sessionID) ?? null);
		const existing = loading.get(sessionID);
		if (existing) return existing;
		const started = versions.get(sessionID) ?? 0;
		const pending = (async () => {
			let stored: string | null = null;
			if (options.load) {
				try {
					const normalized = normalizeAbsolutePath(
						await options.load(sessionID),
					);
					stored = normalized ? await canonicalPath(normalized) : null;
				} catch {
					stored = null;
				}
			}
			if (
				(versions.get(sessionID) ?? 0) === started &&
				!loaded.has(sessionID)
			) {
				selected.set(sessionID, stored);
				loaded.add(sessionID);
				return stored;
			}
			return loaded.has(sessionID) ? (selected.get(sessionID) ?? null) : null;
		})().finally(() => {
			loading.delete(sessionID);
		});
		loading.set(sessionID, pending);
		return pending;
	}

	async function persist(sessionID: string, value: string | null) {
		if (!options.save) return;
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

	function remember(sessionID: string, value: string | null) {
		bump(sessionID);
		selected.set(sessionID, value);
		loaded.add(sessionID);
	}

	function fallback(sessionDirectory: string): GitWorktreeSelectionState {
		return { sessionDirectory, worktree: null, directory: sessionDirectory };
	}

	return {
		async state(
			sessionID: string,
			signal?: AbortSignal,
		): Promise<GitWorktreeSelectionState | undefined> {
			const started = versions.get(sessionID) ?? 0;
			const sessionDirectory = await options.sessionDirectory(sessionID);
			if (!sessionDirectory) return undefined;
			const stored = await loadSelection(sessionID);
			if (!stored) return fallback(sessionDirectory);
			const canonicalStored = await canonicalPath(stored);
			let family: readonly string[];
			try {
				family = await options.listWorktrees(sessionDirectory, signal);
			} catch {
				return fallback(sessionDirectory);
			}
			const kept = await matchFamily(family, canonicalStored);
			if (!kept) {
				if ((versions.get(sessionID) ?? 0) !== started)
					return fallback(sessionDirectory);
				remember(sessionID, null);
				const committed = versions.get(sessionID) ?? 0;
				await persist(sessionID, null);
				const next = fallback(sessionDirectory);
				if ((versions.get(sessionID) ?? 0) === committed)
					options.onChange?.(sessionID, next);
				return next;
			}
			return { sessionDirectory, worktree: kept, directory: kept };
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
			let next: GitWorktreeSelectionState;
			if (candidate === null || candidate.trim() === "") {
				remember(sessionID, null);
				committed = versions.get(sessionID) ?? 0;
				await persist(sessionID, null);
				ensureCommitted();
				next = fallback(sessionDirectory);
			} else {
				const target = normalizeAbsolutePath(candidate);
				if (!target) throw new Error("Worktree path must be absolute.");
				const canonicalTarget = await canonicalPath(target);
				ensureCurrent();
				let family: readonly string[];
				try {
					family = await options.listWorktrees(
						sessionDirectory,
						callOptions.signal,
					);
				} catch {
					throw new Error(
						"Could not inspect the session directory's worktree family.",
					);
				}
				ensureCurrent();
				const kept = await matchFamily(family, canonicalTarget);
				ensureCurrent();
				if (!kept)
					throw new Error(
						"Worktree is not in the session directory's repository family.",
					);
				remember(sessionID, kept);
				committed = versions.get(sessionID) ?? 0;
				await persist(sessionID, kept);
				ensureCommitted();
				next = { sessionDirectory, worktree: kept, directory: kept };
			}
			options.onChange?.(sessionID, next);
			return next;
		},
		async clear(sessionID: string) {
			remember(sessionID, null);
			await persist(sessionID, null);
		},
		async forget(sessionID: string) {
			bump(sessionID);
			selected.delete(sessionID);
			loaded.delete(sessionID);
			await persist(sessionID, null);
		},
	};
}

export type GitWorktreeSelection = ReturnType<
	typeof createGitWorktreeSelection
>;
