import fs from "node:fs";
import path from "node:path";
import {
	type GitChange,
	type GitChanges,
	type GitDiff,
	type GitDiffSide,
	type GitRepositoryStatus,
	parseGitChangesOutput,
	parseGitNumstatOutput,
	parseGitStatusOutput,
	unknownGitStatus,
} from "../../domain/git-status.ts";

const statusLimit = 256 * 1024;
const changesLimit = 512 * 1024;
const diffLimit = 48 * 1024;

export function gitPathContext(repository: string) {
	try {
		const dotGit = fs.lstatSync(path.join(repository, ".git"));
		if (dotGit.isDirectory() || dotGit.isFile()) {
			return {
				root: fs.realpathSync(repository),
				prefix: "",
			};
		}
	} catch {
		/* Subdirectory of a repository; resolve toplevel and prefix via git. */
	}
	const context = Bun.spawnSync(
		["git", "-C", repository, "rev-parse", "--show-toplevel", "--show-prefix"],
		{ stdin: "ignore", stdout: "pipe", stderr: "ignore" },
	);
	const [top, prefix = ""] =
		context.exitCode === 0 ? context.stdout.toString().trim().split("\n") : [];
	const raw = prefix.trim();
	return {
		root: top?.trim() || repository,
		prefix: raw ? (raw.endsWith("/") ? raw : `${raw}/`) : "",
	};
}

function stripPrefix(directory: string, prefix: string) {
	if (!prefix) return directory;
	return directory.startsWith(prefix)
		? directory.slice(prefix.length)
		: undefined;
}

async function readBounded(stream: ReadableStream<Uint8Array>, limit: number) {
	const reader = stream.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let bytes = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		bytes += value.byteLength;
		text += decoder.decode(value, { stream: true });
		if (bytes > limit) {
			truncated = true;
			await reader.cancel().catch(() => {});
			break;
		}
	}
	text += decoder.decode();
	return { text, truncated };
}

async function runGit(
	repository: string,
	args: readonly string[],
	signal: AbortSignal,
	timeoutMs: number,
	limit: number,
) {
	const timeout = AbortSignal.timeout(timeoutMs);
	const combined = AbortSignal.any([signal, timeout]);
	const child = Bun.spawn(["git", "-C", repository, ...args], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "ignore",
	});
	const stop = () => child.kill("SIGKILL");
	combined.addEventListener("abort", stop, { once: true });
	try {
		const [code, output] = await Promise.all([
			child.exited,
			readBounded(child.stdout, limit),
		]);
		return { code, ...output, timedOut: timeout.aborted };
	} finally {
		combined.removeEventListener("abort", stop);
	}
}

/** Read-only, bounded git observation. Never fetches, checks out or writes. */
export async function readGitStatus(
	repository: string,
	signal: AbortSignal,
): Promise<GitRepositoryStatus> {
	try {
		const result = await runGit(
			repository,
			["status", "--porcelain=v2", "--branch", "--untracked-files=normal"],
			signal,
			3000,
			statusLimit,
		);
		if (result.timedOut) return unknownGitStatus(repository, "timeout");
		if (result.code !== 0 && !result.text.includes("# branch."))
			return unknownGitStatus(repository, "not-a-repository");
		return parseGitStatusOutput(repository, result.text);
	} catch {
		return unknownGitStatus(repository, "unavailable");
	}
}

export async function readGitChanges(
	repository: string,
	signal: AbortSignal,
): Promise<GitChanges> {
	try {
		const result = await runGit(
			repository,
			["status", "--porcelain=v2", "--branch", "-z"],
			signal,
			3000,
			changesLimit,
		);
		if (result.timedOut || (result.code !== 0 && !result.text.includes("#")))
			return {
				repository,
				changes: [],
				truncated: false,
				note: "unavailable",
			};
		const parsed = parseGitChangesOutput(repository, result.text);
		const { prefix } = gitPathContext(repository);
		const changes = prefix
			? parsed.changes.flatMap((change) => {
					const relative = stripPrefix(change.path, prefix);
					if (!relative) return [];
					const original = change.originalPath
						? stripPrefix(change.originalPath, prefix)
						: undefined;
					return [
						{
							...change,
							path: relative,
							...(original ? { originalPath: original } : {}),
						},
					];
				})
			: parsed.changes;
		return {
			...parsed,
			changes,
			truncated: parsed.truncated || result.truncated,
		};
	} catch {
		return {
			repository,
			changes: [],
			truncated: false,
			note: "unavailable",
		};
	}
}

function safeRelativePath(value: string) {
	if (
		!value ||
		value.startsWith("/") ||
		value.includes("\0") ||
		value.split("/").includes("..")
	)
		return undefined;
	return value;
}

function readUntrackedLineStat(
	root: string,
	prefix: string,
	relative: string,
	limit: number,
): { additions: number; size: number } | undefined {
	const safe = safeRelativePath(relative);
	if (!safe) return undefined;
	const absolute = path.join(root, prefix, safe);
	try {
		const stat = fs.lstatSync(absolute);
		if (!stat.isFile() || stat.size > limit) return undefined;
		const buffer = fs.readFileSync(absolute);
		if (buffer.includes(0)) return undefined;
		let additions = 0;
		for (const byte of buffer) if (byte === 0x0a) additions += 1;
		if (buffer.length > 0 && buffer[buffer.length - 1] !== 0x0a) additions += 1;
		return { additions, size: stat.size };
	} catch {
		return undefined;
	}
}

/** Read changes with added/deleted line counts for UI display. Internal git
 * actions keep using readGitChanges so writes do not pay for numstat. */
export async function readGitChangesWithStats(
	repository: string,
	signal: AbortSignal,
): Promise<GitChanges> {
	const changes = await readGitChanges(repository, signal);
	if (changes.note || !changes.changes.length) return changes;
	try {
		const [unstaged, staged] = await Promise.all([
			runGit(
				repository,
				["diff", "--numstat", "-z", "--no-ext-diff"],
				signal,
				3000,
				changesLimit,
			),
			runGit(
				repository,
				["diff", "--cached", "--numstat", "-z", "--no-ext-diff"],
				signal,
				3000,
				changesLimit,
			),
		]);
		const { root, prefix } = gitPathContext(repository);
		const stats = new Map<string, { additions: number; deletions: number }>();
		const collect = (output: string) => {
			if (!output) return;
			for (const stat of parseGitNumstatOutput(output)) {
				const relative = prefix ? stripPrefix(stat.path, prefix) : stat.path;
				if (!relative) continue;
				const current = stats.get(relative);
				stats.set(relative, {
					additions: (current?.additions ?? 0) + stat.additions,
					deletions: (current?.deletions ?? 0) + stat.deletions,
				});
			}
		};
		if (!unstaged.timedOut) collect(unstaged.text);
		if (!staged.timedOut) collect(staged.text);
		const untrackedFileLimit = 64 * 1024;
		let untrackedBudget = 2 * 1024 * 1024;
		let untrackedCount = 0;
		const enriched = changes.changes.map((change) => {
			const stat = stats.get(change.path);
			if (stat) return { ...change, ...stat };
			if (
				change.kind === "untracked" &&
				untrackedCount < 50 &&
				untrackedBudget > 0
			) {
				const untracked = readUntrackedLineStat(
					root,
					prefix,
					change.path,
					Math.min(untrackedFileLimit, untrackedBudget),
				);
				if (untracked) {
					untrackedCount += 1;
					untrackedBudget -= untracked.size;
					return {
						...change,
						additions: untracked.additions,
						deletions: 0,
					};
				}
			}
			return change;
		});
		return { ...changes, changes: enriched };
	} catch {
		return changes;
	}
}

export async function readGitDiff(
	repository: string,
	change: GitChange,
	signal: AbortSignal,
	side: GitDiffSide = "all",
): Promise<GitDiff> {
	const relative = safeRelativePath(change.path);
	const unavailable = (note: GitDiff["note"]): GitDiff => ({
		repository,
		path: change.path,
		side,
		diff: "",
		binary: false,
		truncated: false,
		...(note ? { note } : {}),
	});
	if (!relative) return unavailable("invalid-path");
	const context = gitPathContext(repository);
	const rootRelative = context.prefix
		? `${context.prefix}${relative}`
		: relative;
	let args: string[];
	if (change.kind === "untracked") {
		const absolute = path.join(context.root, rootRelative);
		let stat: fs.Stats;
		try {
			stat = fs.lstatSync(absolute);
		} catch {
			return unavailable("unavailable");
		}
		if (stat.isSymbolicLink()) return unavailable("symlink");
		if (!stat.isFile()) return unavailable("directory");
		args = [
			"diff",
			"--no-index",
			"--no-ext-diff",
			"--no-textconv",
			"--unified=3",
			"--",
			"/dev/null",
			absolute,
		];
	} else {
		const revision =
			side === "staged"
				? ["--cached"]
				: side === "worktree"
					? []
					: (
								await runGit(
									context.root,
									["rev-parse", "--verify", "HEAD"],
									signal,
									3000,
									256,
								)
							).code === 0
						? ["HEAD"]
						: ["--cached"];
		args = [
			"diff",
			"--no-ext-diff",
			"--no-textconv",
			"--unified=3",
			...revision,
			"--",
			rootRelative,
		];
	}
	try {
		const result = await runGit(context.root, args, signal, 10_000, diffLimit);
		if (result.timedOut) return unavailable("unavailable");
		if (result.code !== 0 && result.code !== 1 && !result.text)
			return unavailable("unavailable");
		const binary =
			result.text.includes("Binary files ") ||
			result.text.includes("GIT binary patch");
		return {
			repository,
			path: change.path,
			side,
			diff: result.text,
			binary,
			truncated: result.truncated,
			...(result.text ? {} : { note: "no-change" }),
		};
	} catch {
		return unavailable("unavailable");
	}
}
