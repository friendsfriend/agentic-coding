import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

type Tool = {
	name: string;
	description: string;
	input: Record<string, unknown>;
	execute(
		input: Record<string, unknown>,
		context: { signal: AbortSignal },
	): Promise<{ content: string }>;
};

const reviewPath = (value: string) => {
	if (
		!value ||
		value.length > 1024 ||
		value.startsWith("/") ||
		value.startsWith("-") ||
		value.includes(":") ||
		/[\0\n\r]/.test(value)
	)
		return false;
	const parts = value.split("/");
	if (parts.some((part) => !part || part === "." || part === ".."))
		return false;
	if (parts.includes(".git")) return false;
	return !parts.some(
		(part) =>
			part === ".env" || part.endsWith(".env") || part.includes(".env."),
	);
};

export default {
	id: "agentic-coding.review-git",
	async setup(ctx: {
		location: { directory: string };
		tool: {
			transform(
				fn: (editor: { add(tool: Tool): void }) => void,
			): Promise<unknown>;
		};
	}) {
		await ctx.tool.transform((editor) => {
			editor.add({
				name: "review_git",
				description:
					"Inspect Git status, recent commits, the candidate diff, or a file at the exact base commit in this OpenCode checkout. For diff, optionally supply the exact base commit OID; without it compare tracked work against HEAD. Show requires the full base commit OID and a repo-relative path. Untracked files must be read separately.",
				input: {
					type: "object",
					properties: {
						operation: {
							type: "string",
							enum: ["status", "log", "diff", "show"],
						},
						base: {
							type: "string",
							description: "Full base commit OID for diff or show",
						},
						path: {
							type: "string",
							description: "Repo-relative path for show",
						},
					},
					required: ["operation"],
					additionalProperties: false,
				},
				async execute({ operation, base, path }, { signal }) {
					if (
						base !== undefined &&
						operation !== "diff" &&
						operation !== "show"
					)
						throw new Error("Only diff and show support an exact base OID");
					if (
						base !== undefined &&
						(typeof base !== "string" || !oid.test(base))
					)
						throw new Error("Base must be a full commit OID");
					if (path !== undefined && operation !== "show")
						throw new Error("Only show supports a path");

					const env = Object.fromEntries(
						Object.entries(process.env).filter(
							([key]) => !key.startsWith("GIT_"),
						),
					);
					env.GIT_OPTIONAL_LOCKS = "0";
					env.GIT_NO_REPLACE_OBJECTS = "1";
					env.GIT_NO_LAZY_FETCH = "1";
					env.GIT_ALLOW_PROTOCOL = "";
					if (process.env.GIT_CONFIG_NOSYSTEM === "1") {
						env.GIT_CONFIG_NOSYSTEM = "1";
					}
					if (process.env.GIT_CONFIG_GLOBAL === "/dev/null") {
						env.GIT_CONFIG_GLOBAL = "/dev/null";
					}
					const cwd = ctx.location.directory;
					const run = (args: string[]) =>
						exec(
							"git",
							[
								"--no-pager",
								"-c",
								"core.fsmonitor=false",
								"-c",
								"submodule.recurse=false",
								...args,
							],
							{
								cwd,
								env,
								signal,
								maxBuffer: 2 * 1024 * 1024,
							},
						);

					if (operation === "show") {
						if (
							typeof base !== "string" ||
							typeof path !== "string" ||
							!reviewPath(path)
						)
							throw new Error(
								"Show requires a full base commit OID and safe repo-relative path",
							);
						const { stdout: kind } = await run(["cat-file", "-t", base]);
						if (kind.trim() !== "commit")
							throw new Error("Base must identify a commit");
						const { stdout } = await run([
							"cat-file",
							"blob",
							`${base}:${path}`,
						]);
						if (stdout.includes("\0"))
							throw new Error("Refusing to show binary base content");
						return {
							content: `Checkout: ${cwd}\nBase: ${base}\nPath: ${path}\n\n${stdout}`,
						};
					}

					let args: string[];
					if (operation === "status")
						args = [
							"status",
							"--short",
							"--branch",
							"--untracked-files=all",
							"--ignore-submodules=dirty",
						];
					else if (operation === "log")
						args = [
							"log",
							"-20",
							"--format=%H %s",
							"--no-show-signature",
							"--no-notes",
							"HEAD",
							"--",
						];
					else if (operation === "diff")
						args = [
							"diff",
							"--no-color",
							"--no-ext-diff",
							"--no-textconv",
							"--no-renames",
							"--ignore-submodules=dirty",
							"--submodule=short",
							String(base ?? "HEAD"),
							"--",
							":(exclude,glob)**/*.env",
							":(exclude,glob)**/*.env.*",
						];
					else throw new Error("Unsupported Git review operation");

					// Worktree inspection can invoke configured clean/process filters.
					// Fail closed rather than run one or silently change diff semantics.
					if (operation !== "log") {
						const { stdout } = await run(["config", "--null", "--list"]);
						if (
							stdout
								.split("\0")
								.some((entry) =>
									/^filter\..+\.(?:clean|process)\n/i.test(entry),
								)
						)
							throw new Error(
								"Git filters are configured; ask the caller to supply the candidate diff and status.",
							);
					}
					const { stdout } = await run(args);
					const boundary =
						operation === "diff"
							? "Diff excludes environment files and nested submodule worktrees.\n"
							: "";
					return { content: `Checkout: ${cwd}\n${boundary}${stdout}` };
				},
			});
		});
	},
};
