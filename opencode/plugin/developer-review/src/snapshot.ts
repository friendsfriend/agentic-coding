import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { splitPatchBlocks } from "./protocol";

const maxBytes = 512 * 1024;
const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
export type Mode = "direct" | "feature";

export async function capture(
	cwd: string,
	mode: Mode,
	branchOff: string | undefined,
	signal: AbortSignal,
) {
	const env = {
		PATH: process.env.PATH,
		HOME: process.env.HOME,
		XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
		LC_ALL: "C",
		GIT_NO_REPLACE_OBJECTS: "1",
		GIT_NO_LAZY_FETCH: "1",
		GIT_ALLOW_PROTOCOL: "",
		GIT_OPTIONAL_LOCKS: "0",
	};
	let directory = cwd;
	const git = async (args: string[], extra = {}, input?: string) => {
		try {
			const stdout = await new Promise<Buffer>((resolve, reject) => {
				const child = spawn(
					"git",
					[
						"-c",
						"core.fsmonitor=false",
						"-c",
						"core.hooksPath=/dev/null",
						...args,
					],
					{
						cwd: directory,
						env: { ...env, ...extra },
						signal,
						timeout: 15_000,
						killSignal: "SIGKILL",
						stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
					},
				);
				let failed = false;
				let size = 0;
				const chunks: Buffer[] = [];
				child.on("error", () => {
					failed = true;
				});
				child.stdout?.on("data", (chunk: Buffer) => {
					if (failed) return;
					size += chunk.length;
					if (size > maxBytes) {
						failed = true;
						child.kill("SIGKILL");
					} else chunks.push(chunk);
				});
				child.stdin?.on("error", () => {
					failed = true;
				});
				child.stdin?.end(input);
				// An abort emits 'error' before exit. Only close lets the caller remove the temporary index/objects.
				child.on("close", (code) => {
					if (failed || signal.aborted || code !== 0)
						reject(new Error("Git command did not complete"));
					else resolve(Buffer.concat(chunks, size));
				});
			});
			return decode.decode(stdout);
		} catch {
			throw new Error(
				`Git ${args[0]} failed, timed out, or exceeded the snapshot limit.`,
			);
		}
	};
	directory = (await git(["rev-parse", "--show-toplevel"])).replace(/\n$/, "");
	const head = (await git(["rev-parse", "--verify", "HEAD^{commit}"])).trim();
	const baseline = mode === "direct" ? head : branchOff;
	if (
		!baseline ||
		baseline.length !== head.length ||
		!/^[0-9a-f]+$/.test(baseline) ||
		(await git(["cat-file", "-t", baseline])).trim() !== "commit"
	) {
		throw new Error(
			"Feature review requires the exact full original branch-off commit SHA.",
		);
	}
	if (mode === "feature")
		await git(["merge-base", "--is-ancestor", baseline, head]);
	// An external clean/process filter could execute repository-configured commands.
	const keys = await git(["config", "--null", "--name-only", "--list"]);
	if (
		keys.split("\0").some((key) => /^filter\..*\.(clean|process)$/i.test(key))
	)
		throw new Error(
			"Review capture does not support configured Git clean/process filters.",
		);
	const objects = (
		await git(["rev-parse", "--path-format=absolute", "--git-path", "objects"])
	).replace(/\n$/, "");
	if (objects.includes(delimiter) || /[\r\n]/.test(objects))
		throw new Error("Unsupported Git object directory.");
	const temporary = await mkdtemp(join(tmpdir(), "developer-review-"));
	try {
		const objectDir = join(temporary, "objects");
		await mkdir(objectDir);
		const checkout = async () => {
			const flags = await git(["ls-files", "-v", "-z"]);
			if (flags.split("\0").some((entry) => /^[Sa-z] /.test(entry)))
				throw new Error(
					"Sparse and assume-unchanged index entries are unsupported.",
				);
			const entries = await git(["ls-files", "--stage", "-z"]);
			if (
				entries
					.split("\0")
					.some((entry) => /^(?:160000 |[^\t]+ [1-3]\t)/.test(entry))
			)
				throw new Error(
					"Submodules and unmerged index entries are unsupported.",
				);
			const before = await git([
				"status",
				"--porcelain=v1",
				"-z",
				"--untracked-files=all",
				"--no-renames",
			]);
			return { entries, before, flags };
		};
		const initial = await checkout();
		const captureTree = async (name: string) => {
			const isolated = {
				GIT_INDEX_FILE: join(temporary, name),
				GIT_OBJECT_DIRECTORY: objectDir,
				GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
			};
			// With the real index absent, seed tracked paths (including forced adds) via index-info.
			await git(
				["update-index", "-z", "--index-info"],
				isolated,
				initial.entries,
			);
			await git(
				[
					"-c",
					"core.ignoreStat=false",
					"-c",
					"core.sparseCheckout=false",
					"-c",
					"add.ignoreErrors=false",
					"add",
					"--all",
					"--",
					".",
				],
				isolated,
			);
			return { isolated, tree: (await git(["write-tree"], isolated)).trim() };
		};
		const { isolated, tree } = await captureTree("first");
		const next = await captureTree("second");
		const end = await checkout();
		if (
			tree !== next.tree ||
			initial.entries !== end.entries ||
			initial.flags !== end.flags ||
			initial.before !== end.before ||
			head !== (await git(["rev-parse", "--verify", "HEAD^{commit}"])).trim()
		)
			throw new Error("Checkout changed during review capture; try again.");
		const diff = [
			"-c",
			"diff.suppressBlankEmpty=false",
			"diff",
			"--no-ext-diff",
			"--no-textconv",
			"--no-renames",
			"--no-color",
			"--no-relative",
			"--ignore-submodules=none",
			baseline,
			tree,
		];
		const changes = (
			await git([...diff, "--name-status", "-z", "--"], isolated)
		)
			.split("\0")
			.slice(0, -1);
		const paths: { path: string; blocks: number }[] = [];
		for (let i = 0; i < changes.length; i += 2) {
			const status = changes[i];
			const path = changes[i + 1];
			if (!path || !/^[ADMT]$/.test(status))
				throw new Error("Review contains an unsupported Git change status.");
			// Git emits a deletion patch followed by an addition patch for a type change.
			paths.push({ path, blocks: status === "T" ? 2 : 1 });
		}
		if (paths.length > 100)
			throw new Error("Review exceeds 100 changed files.");
		const patch = await git(
			[
				...diff,
				"--patch",
				"--unified=3",
				"--diff-algorithm=myers",
				"--output-indicator-new=+",
				"--output-indicator-old=-",
				"--output-indicator-context= ",
				"--",
			],
			isolated,
		);
		const blocks = splitPatchBlocks(patch);
		if (patch.split("\n").length > 8_000)
			throw new Error("Review exceeds 8,000 diff lines.");
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject unsafe terminal output.
		const controls = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/u;
		if (
			blocks.length !== paths.reduce((total, file) => total + file.blocks, 0) ||
			/^(?:Binary files |GIT binary patch|(?:new|deleted) file mode 160000|index .* 160000|[+-]Subproject commit )/m.test(
				patch,
			) ||
			controls.test(patch) ||
			paths.some(({ path }) => controls.test(path) || /[\t\n]/.test(path))
		)
			throw new Error(
				"Review contains an unsupported diff (binary, submodule, or terminal control characters).",
			);
		let offset = 0;
		return {
			baseline,
			head,
			files: paths.map(({ path, blocks: count }) => {
				const patch = blocks.slice(offset, offset + count).join("");
				offset += count;
				return { path, patch };
			}),
		};
	} finally {
		await rm(temporary, { recursive: true, force: true });
	}
}
