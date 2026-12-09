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
					"Inspect Git status, recent commits, or the candidate diff in this OpenCode checkout. For diff, optionally supply the exact base commit OID; without it compare tracked work against HEAD. Untracked files must be read separately.",
				input: {
					type: "object",
					properties: {
						operation: { type: "string", enum: ["status", "log", "diff"] },
						base: {
							type: "string",
							description: "Full base commit OID for diff",
						},
					},
					required: ["operation"],
					additionalProperties: false,
				},
				async execute({ operation, base }, { signal }) {
					if (
						base !== undefined &&
						(operation !== "diff" ||
							typeof base !== "string" ||
							!oid.test(base))
					)
						throw new Error("Only diff supports an exact base commit OID");

					const env = Object.fromEntries(
						Object.entries(process.env).filter(
							([key]) => !key.startsWith("GIT_"),
						),
					);
					env.GIT_OPTIONAL_LOCKS = "0";
					env.GIT_NO_REPLACE_OBJECTS = "1";
					env.GIT_NO_LAZY_FETCH = "1";
					env.GIT_ALLOW_PROTOCOL = "";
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
