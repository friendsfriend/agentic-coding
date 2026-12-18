import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const helper = join(
	fileURLToPath(new URL(".", import.meta.url)),
	"intellij-mcp.py",
);
const env = {
	PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
};
const startIDEA = "intellij_mcp.start";

type Registration = { dispose(): Promise<void> };
type ToolContext = {
	signal: AbortSignal;
	sessionID: string;
	agent: string;
	messageID: string;
	id: string;
};
type Tool = {
	name: string;
	description: string;
	input: object;
	execute(
		input: Record<string, never>,
		context: ToolContext,
	): Promise<{ content: string }>;
};
type Context = {
	location: { directory: string | null };
	permission: {
		hook(
			name: "evaluate",
			callback: (evaluation: {
				action: string;
				effect: "allow" | "ask" | "deny";
			}) => void,
		): Promise<Registration>;
		assert(input: {
			sessionID: string;
			agent: string;
			action: string;
			resources: string[];
			save: string[];
			metadata: Record<string, string>;
			source: { type: "tool"; messageID: string; id: string };
		}): Promise<void>;
	};
	tool: {
		transform(
			edit: (editor: { add(tool: Tool): void }) => void,
		): Promise<Registration>;
	};
	mcp: {
		transform(
			edit: (editor: {
				set(
					name: string,
					config: {
						type: "remote";
						url: string;
						headers: Record<string, string>;
						oauth: false;
					},
				): void;
			}) => void,
		): Promise<Registration>;
		reload(): Promise<void>;
		list(): Promise<{
			data: readonly { name: string; status: { status: string } }[];
		}>;
	};
};

function launch(directory: string, signal: AbortSignal) {
	const token = randomBytes(32).toString("hex");
	const child = spawn("python3", ["-I", helper, "--serve"], {
		cwd: directory,
		env,
		stdio: ["pipe", "pipe", "pipe"],
	});
	const exited = new Promise<void>((resolve) =>
		child.once("close", () => resolve()),
	);
	const stop = () => child.stdin.end();
	let stderr = "";
	child.stderr.setEncoding("utf8").on("data", (text: string) => {
		stderr = (stderr + text).slice(-1024);
	});
	child.stdin.on("error", () => stop());
	const lines = createInterface({ input: child.stdout });
	const ready = new Promise<number>((resolve, reject) => {
		child.once("error", reject);
		void exited.then(() =>
			reject(
				new Error(
					stderr.trim() || "IntelliJ MCP launcher exited before readiness",
				),
			),
		);
		lines.once("line", (line) => {
			const port = Number(line);
			if (/^\d+$/.test(line) && port > 0 && port <= 65535) resolve(port);
			else reject(new Error("Invalid IntelliJ MCP listener port"));
		});
	});
	signal.addEventListener("abort", stop, { once: true });
	if (signal.aborted) stop();
	else child.stdin.write(`${token}\n`);
	return {
		ready,
		exited,
		stop,
		token,
		release: () => signal.removeEventListener("abort", stop),
	};
}

type Connection = {
	process: ReturnType<typeof launch>;
	registration?: Registration;
	ready: boolean;
};

async function waitForApproval(approval: Promise<void>, signal: AbortSignal) {
	let abort: () => void = () => {};
	try {
		await Promise.race([
			approval,
			new Promise<never>((_, reject) => {
				abort = () => reject(signal.reason);
				if (signal.aborted) abort();
				else signal.addEventListener("abort", abort, { once: true });
			}),
		]);
	} finally {
		signal.removeEventListener("abort", abort);
	}
}

export default {
	id: "agentic-coding.intellij-mcp",
	async setup(ctx: Context) {
		await ctx.permission.hook("evaluate", (evaluation) => {
			if (evaluation.action === startIDEA && evaluation.effect !== "deny") {
				evaluation.effect = "ask";
			}
		});
		let connecting: AbortController | undefined;
		let active: Connection | undefined;
		let pending = Promise.resolve();
		let closing = false;
		function serialize<T>(operation: () => Promise<T>) {
			const result = pending.then(operation);
			pending = result.then(
				() => {},
				() => {},
			);
			return result;
		}
		async function disconnect() {
			const connection = active;
			if (!connection) return;
			connection.ready = false;
			connection.process.stop();
			try {
				await connection.process.exited;
				if (connection.registration) {
					await connection.registration.dispose();
					await ctx.mcp.reload();
				}
			} finally {
				connection.process.release();
			}
			active = undefined;
		}
		const input = {
			type: "object",
			properties: {},
			additionalProperties: false,
		};
		await ctx.tool.transform((editor) => {
			editor.add({
				name: "connect_intellij_mcp",
				description:
					"Connect native IntelliJ IDEA Kotlin/Java inspections for the current trusted Git checkout or worktree. Run from its exact root and wait for OpenCode approval. After connecting, discover the lint_files MCP tool and pass project-relative Kotlin or Java file paths. IDEA may write project metadata, import or execute build configuration, or resolve dependencies. Disconnect when finished.",
				input,
				execute: async (_input, call) => {
					if (connecting)
						throw new Error("An IntelliJ connection is already in progress");
					const attempt = new AbortController();
					const signal = AbortSignal.any([call.signal, attempt.signal]);
					connecting = attempt;
					try {
						return await serialize(async () => {
							if (closing) throw new Error("This OpenCode location is closing");
							signal.throwIfAborted();
							if (active?.ready)
								return {
									content:
										"IntelliJ IDEA MCP is already connected for this location.",
								};
							await disconnect();
							signal.throwIfAborted();
							if (!ctx.location.directory)
								throw new Error("A Git checkout location is required");
							const directory = realpathSync(ctx.location.directory);
							const { stdout } = await exec(
								"/usr/bin/git",
								["rev-parse", "--show-toplevel"],
								{
									cwd: directory,
									env: {
										...env,
										GIT_CONFIG_GLOBAL: "/dev/null",
										GIT_CONFIG_NOSYSTEM: "1",
									},
									signal,
								},
							);
							if (realpathSync(stdout.replace(/\n$/, "")) !== directory) {
								throw new Error(
									"OpenCode location must be the exact root of the Git checkout or worktree",
								);
							}
							signal.throwIfAborted();
							await waitForApproval(
								ctx.permission.assert({
									sessionID: call.sessionID,
									agent: call.agent,
									action: startIDEA,
									resources: [directory],
									save: [],
									metadata: {
										description:
											"Start IntelliJ IDEA for this checkout; IDEA can import and execute project build configuration and write project metadata.",
									},
									source: {
										type: "tool",
										messageID: call.messageID,
										id: call.id,
									},
								}),
								signal,
							);
							signal.throwIfAborted();
							if (closing) throw new Error("This OpenCode location is closing");
							const process = launch(directory, signal);
							const connection: Connection = { process, ready: false };
							active = connection;
							void process.exited
								.then(() =>
									serialize(async () => {
										if (active === connection) await disconnect();
									}),
								)
								.catch((error) =>
									console.error("IntelliJ MCP cleanup failed", error),
								);
							try {
								const port = await process.ready;
								signal.throwIfAborted();
								const name = `intellij_idea_${randomBytes(8).toString("hex")}`;
								connection.registration = await ctx.mcp.transform((mcp) =>
									mcp.set(name, {
										type: "remote",
										url: `http://127.0.0.1:${port}/mcp`,
										headers: { Authorization: `Bearer ${process.token}` },
										oauth: false,
									}),
								);
								signal.throwIfAborted();
								await ctx.mcp.reload();
								signal.throwIfAborted();
								const { data } = await ctx.mcp.list();
								if (
									!data.some(
										(server) =>
											server.name === name &&
											server.status.status === "connected",
									)
								) {
									throw new Error(
										"OpenCode could not connect to IntelliJ IDEA MCP",
									);
								}
								signal.throwIfAborted();
								if (closing)
									throw new Error("This OpenCode location is closing");
								connection.ready = true;
								return {
									content: `IntelliJ IDEA MCP is connected for ${directory} as ${name}.`,
								};
							} catch (error) {
								await disconnect();
								throw error;
							} finally {
								process.release();
							}
						});
					} finally {
						if (connecting === attempt) connecting = undefined;
					}
				},
			});
			editor.add({
				name: "disconnect_intellij_mcp",
				description:
					"Stop the IntelliJ IDEA process owned by this OpenCode location and remove its temporary native inspections.",
				input,
				execute: () => {
					connecting?.abort(new Error("IntelliJ connection was cancelled"));
					active?.process.stop();
					return serialize(async () => {
						await disconnect();
						return {
							content: "IntelliJ IDEA MCP is disconnected for this location.",
						};
					});
				},
			});
		});
		return () => {
			closing = true;
			connecting?.abort(new Error("This OpenCode location is closing"));
			active?.process.stop();
			return serialize(disconnect);
		};
	},
};
