import { realpath } from "node:fs/promises";
import type { Plugin } from "@opencode/plugin";
import { createEnvironmentApi, resolveConnection } from "./src/client.ts";
import {
	type CompletionHost,
	createCompletionWatches,
	WatchRecoveryError,
} from "./src/completion-watch.ts";
import {
	createGitWorktreeSelection,
	worktreeCreationPath,
	worktreeFamilyUnavailable,
	worktreePathsFromResult,
	worktreePrimaryPathFromResult,
	worktreePrunePrompt,
} from "./src/git-worktree.ts";
import { createMcpEventWatch } from "./src/mcp-events.ts";
import {
	type PushHealthDiagnostics,
	pushHealthRpc,
	type StreamHealth,
} from "./src/push-health.ts";
import { uiCapabilityRpc } from "./src/ui-rpc.ts";

type Result = {
	output?: unknown;
	content?: unknown;
	metadata?: Record<string, unknown>;
};
type ToolCall = { readonly sessionID: string; readonly signal?: AbortSignal };
type Tool = {
	name: string;
	options?: { namespace?: string };
	execute(input: unknown, context: ToolCall): Promise<Result>;
};
type ToolRegistration = {
	readonly name: string;
	readonly description: string;
	readonly input: Record<string, unknown>;
	readonly output?: Record<string, unknown>;
	readonly options?: { readonly namespace?: string };
	execute(input: unknown, context: ToolCall): Promise<Result>;
};
type ToolEditor = {
	list(): readonly (Tool & { id: string })[];
	update(id: string, update: (tool: Tool) => void): void;
	add?(tool: ToolRegistration): void;
};
type ToolAfterEvent = {
	readonly tool: string;
	readonly info?: { readonly name?: string };
	readonly sessionID: string;
	readonly input: unknown;
} & (
	| { readonly status: "completed"; readonly result: Result }
	| { readonly status: "error"; readonly error?: unknown }
);
type Context = {
	rpc?: Plugin.Context["rpc"];
	options: Readonly<Record<string, unknown>>;
	storage: CompletionHost["storage"] & {
		get(key: string): Promise<unknown>;
	};
	experimental: {
		automation: { delete(input: { automationID: string }): Promise<void> };
	};
	session: {
		synthetic(input: {
			sessionID: string;
			id: string;
			text: string;
			delivery: "queue";
			resume: true;
		}): Promise<unknown>;
		get?(input: { sessionID: string }): Promise<
			| {
					location?: { directory?: string };
			  }
			| undefined
		>;
		create?(input: {
			location: { directory: string };
			title?: string;
		}): Promise<{ id: string }>;
		prompt?(input: { sessionID: string; text: string }): Promise<unknown>;
		remove?(input: { sessionID: string }): Promise<unknown>;
	};
	event: {
		subscribe(input: {
			types: ("session.deleted" | "session.moved")[];
			signal: AbortSignal;
		}): AsyncIterable<{
			type: string;
			data: { sessionID: string; location?: { directory?: string } };
		}>;
	};
	tool: {
		transform(
			callback: (editor: ToolEditor) => void,
		): Promise<{ dispose(): Promise<void> }>;
		hook?(
			name: "execute.after",
			callback: (event: ToolAfterEvent) => Promise<void> | void,
		): Promise<{ dispose(): Promise<void> }>;
	};
};

export function completionToolOutput(result: Result): unknown {
	if (result.output !== undefined) {
		if (typeof result.output === "string") {
			try {
				return JSON.parse(result.output);
			} catch {
				return;
			}
		}
		const value = result.output as Record<string, unknown> | null;
		if (
			value &&
			typeof value === "object" &&
			"content" in value &&
			!("operation" in value) &&
			!("taskId" in value) &&
			!("structuredContent" in value)
		)
			return completionToolOutput({ content: value.content });
		return result.output;
	}
	const text =
		typeof result.content === "string"
			? result.content
			: Array.isArray(result.content)
				? result.content
						.filter((item) => item.type === "text")
						.map((item) => item.text)
						.join("\n")
				: undefined;
	if (text) {
		try {
			return JSON.parse(text);
		} catch {
			return;
		}
	}
}

/** Host adapter only: existing tool executors and private loopback connection.
 * Own standard MCP push cursors here; native automations do not publish their
 * event deliveries to Context.event and therefore cannot be used as a bridge. */
export default {
	id: "environment-mcp-completions",
	async setup(context: Context) {
		const server =
			typeof context.options.server === "string"
				? context.options.server
				: "environment-mcp";
		const logical = (sessionID: string) => [
			{ id: `push:completion:${sessionID}`, status: "active" },
			{ id: `push:runtime:${sessionID}`, status: "active" },
		];
		const manager = createCompletionWatches(
			{
				storage: context.storage,
				createWatch: async (sessionID, name) =>
					logical(sessionID)[name === "environment.runtime.exited" ? 1 : 0],
				activeWatches: async (sessionID) => logical(sessionID),
				deleteWatch: async (id) => {
					if (id.startsWith("aut_"))
						await context.experimental.automation.delete({ automationID: id });
				},
				notify: async (input) => {
					await context.session.synthetic({
						...input,
						delivery: "queue",
						resume: true,
					});
				},
			},
			{
				list: async () => createEnvironmentApi(context.options).list(),
				invoke: async (name, input, options) =>
					createEnvironmentApi(context.options).invoke(name, input, options),
			},
		);
		// Load routing before resuming push streams. Reconcile retained receipts
		// once; never reconstruct runtime/process control authority.
		const health: PushHealthDiagnostics = {
			completion: { lifecycle: "reconnecting", replay: "no-gap-observed" },
			runtimeExit: { lifecycle: "reconnecting", replay: "no-gap-observed" },
		};
		const summary = ({ lifecycle, replay }: StreamHealth) => ({
			lifecycle,
			replay,
		});
		const rpc = await context.rpc
			?.register(pushHealthRpc, {
				snapshot: async () => ({
					completion: summary(health.completion),
					runtimeExit: summary(health.runtimeExit),
				}),
				diagnostics: async () => JSON.parse(JSON.stringify(health)),
			})
			.catch(() => undefined);
		const activeGitOps = new Map<
			string,
			{ label: string; source: "user" | "agent" }
		>();
		const gitWorktreeKey = (sessionID: string) => `git-worktree/${sessionID}`;
		const readSessionDirectory = async (
			sessionID: string,
		): Promise<string | undefined> => {
			if (typeof context.session.get !== "function") return undefined;
			try {
				const session = await context.session.get({ sessionID });
				const directory = session?.location?.directory;
				return typeof directory === "string" && directory.trim()
					? directory.trim()
					: undefined;
			} catch {
				return undefined;
			}
		};
		const gitWorktreeSelection = createGitWorktreeSelection({
			sessionDirectory: readSessionDirectory,
			listWorktrees: async (directory, signal) => {
				const result = await createEnvironmentApi(context.options).invoke(
					"env_git_worktrees",
					{ repository: directory, session: true },
					signal ? { signal } : undefined,
				);
				if (worktreeFamilyUnavailable(result))
					throw new Error("Worktree family is unavailable.");
				return worktreePathsFromResult(result);
			},
			canonicalize: async (directory) => {
				try {
					return await realpath(directory);
				} catch {
					return directory;
				}
			},
			load: async (sessionID) => {
				if (typeof context.storage.get !== "function") return undefined;
				try {
					return await context.storage.get(gitWorktreeKey(sessionID));
				} catch {
					return undefined;
				}
			},
			save: async (sessionID, snapshot) => {
				const key = gitWorktreeKey(sessionID);
				if (!snapshot.worktree && snapshot.recent.length === 0) {
					if (typeof context.storage.remove === "function")
						await context.storage.remove(key);
				} else if (typeof context.storage.set === "function") {
					await context.storage.set(key, {
						worktree: snapshot.worktree,
						recent: [...snapshot.recent],
					});
				}
			},
			onChange: (sessionID, state) => emitGitWorktree(sessionID, state),
		});
		function emitGitWorktree(
			sessionID: string,
			state: {
				readonly sessionDirectory: string;
				readonly worktree: string | null;
				readonly directory: string;
				readonly recent: string[];
			},
		) {
			if (!uiRpc || disposed) return;
			void uiRpc.events
				.emit("git-worktree", { sessionID, ...state })
				.catch(() => {});
		}
		let gitOpCounter = 0;
		const gitOpLabel = (
			source: "user" | "agent",
			name: string,
			input: unknown,
		) => {
			const action =
				input &&
				typeof input === "object" &&
				typeof (input as Record<string, unknown>).action === "string"
					? (input as Record<string, unknown>).action
					: "";
			const prefix = source === "agent" ? "Agent: Git" : "Git";
			if (action) return `${prefix} ${action}`;
			return name === "env_git_write"
				? `${prefix} write`
				: `${prefix} operation`;
		};
		const emitGitActivity = () => {
			if (!uiRpc || disposed) return;
			const current = [...activeGitOps.values()].at(-1);
			void uiRpc.events
				.emit("git-activity", {
					active: Boolean(current),
					label: current?.label ?? "",
					source: current?.source ?? "agent",
				})
				.catch(() => {});
		};
		const trackGitOp = async <T>(
			source: "user" | "agent",
			name: string,
			input: unknown,
			run: () => Promise<T>,
		): Promise<T> => {
			const id = `${source}:${++gitOpCounter}`;
			activeGitOps.set(id, {
				label: gitOpLabel(source, name, input),
				source,
			});
			emitGitActivity();
			try {
				return await run();
			} finally {
				activeGitOps.delete(id);
				emitGitActivity();
			}
		};
		const uiRpc = await context.rpc
			?.register(uiCapabilityRpc, {
				list: async () => ({
					capabilities: [
						...(await createEnvironmentApi(context.options).list()),
					],
				}),
				invoke: async ({ name, input }, call) => {
					const run = async () => ({
						result: await createEnvironmentApi(context.options).invoke(
							name,
							input,
							{ signal: call.signal },
						),
					});
					if (name === "env_git_action" || name === "env_git_write") {
						return trackGitOp("user", name, input, run);
					}
					return run();
				},
				gitWorktree: async ({ sessionID }, call) => {
					const state = await gitWorktreeSelection.state(
						sessionID,
						call.signal,
					);
					if (!state) throw new Error("Session is unavailable.");
					return state;
				},
				selectGitWorktree: async ({ sessionID, path }, call) =>
					gitWorktreeSelection.set(sessionID, path, {
						signal: call.signal,
					}),
				pruneGitWorktrees: async ({ sessionID }, call) => {
					const sessionDirectory = await readSessionDirectory(sessionID);
					if (!sessionDirectory) throw new Error("Session is unavailable.");
					const result = await createEnvironmentApi(context.options).invoke(
						"env_git_worktrees",
						{ repository: sessionDirectory, session: true },
						{ signal: call.signal },
					);
					if (worktreeFamilyUnavailable(result))
						throw new Error("Worktree family is unavailable.");
					const primaryDirectory = worktreePrimaryPathFromResult(result);
					if (!primaryDirectory)
						throw new Error("Primary worktree is unavailable.");
					if (
						typeof context.session.create !== "function" ||
						typeof context.session.prompt !== "function"
					)
						throw new Error("Agent session creation is unavailable.");
					const created = await context.session.create({
						location: { directory: primaryDirectory },
						title: "Prune merged worktrees",
					});
					if (!created || typeof created.id !== "string" || !created.id)
						throw new Error("Agent session was not created.");
					try {
						await context.session.prompt({
							sessionID: created.id,
							text: worktreePrunePrompt(primaryDirectory),
						});
					} catch (error) {
						if (typeof context.session.remove === "function")
							await context.session
								.remove({ sessionID: created.id })
								.catch(() => {});
						throw error;
					}
					return {
						sessionID: created.id,
						directory: primaryDirectory,
					};
				},
			})
			.catch(() => undefined);
		let disposed = false;
		let dirty = false;
		let publishing = false;
		function changed() {
			if (!rpc || disposed) return;
			dirty = true;
			if (publishing) return;
			publishing = true;
			void Promise.resolve().then(async () => {
				try {
					while (dirty && !disposed) {
						dirty = false;
						try {
							await rpc.events.emit("changed", {});
						} catch {
							/* Presentation is best effort. */
						}
					}
				} finally {
					publishing = false;
				}
			});
		}
		let failure = false;
		function updateHealth(
			stream: "completion" | "runtimeExit",
			state: StreamHealth,
		) {
			const previous = health[stream];
			health[stream] = state;
			if (
				state.lifecycle !== previous.lifecycle ||
				state.replay !== previous.replay
			)
				changed();
		}
		function fail(stage?: PushHealthDiagnostics["trackingFailure"]) {
			if (failure) return;
			failure = true;
			if (stage) health.trackingFailure = stage;
			for (const stream of ["completion", "runtimeExit"] as const)
				updateHealth(stream, { ...health[stream], lifecycle: "failed" });
		}
		try {
			await manager.recover();
		} catch (error) {
			health.recoveryError =
				error instanceof WatchRecoveryError
					? error.stage
					: error instanceof Error && error.message === "operation-unavailable"
						? "receipt-unavailable"
						: error instanceof Error &&
								error.message.startsWith("Invalid persisted environment")
							? "invalid-watch"
							: "other";
			fail("recovery");
		}
		const sources: ReturnType<typeof createMcpEventWatch>[] = [];
		try {
			const connection = resolveConnection(context.options);
			for (const [stream, name] of [
				["completion", "environment.operation.settled"],
				["runtimeExit", "environment.runtime.exited"],
			] as const)
				sources.push(
					createMcpEventWatch({
						...connection,
						name,
						storage: context.storage,
						onEvent: (event) => {
							changed();
							return manager.event(event);
						},
						onHealth: (state) => {
							updateHealth(
								stream,
								failure ? { ...state, lifecycle: "failed" } : state,
							);
						},
					}),
				);
		} catch {
			fail();
			for (const stream of ["completion", "runtimeExit"] as const)
				health[stream] = {
					...health[stream],
					failure: { stage: "connection" },
				};
		}
		const abort = new AbortController();
		const events = (async () => {
			for await (const event of context.event.subscribe({
				types: ["session.deleted", "session.moved"],
				signal: abort.signal,
			})) {
				if (event.type === "session.deleted") {
					await gitWorktreeSelection.forget(event.data.sessionID);
					await manager.remove(event.data.sessionID);
				} else if (event.type === "session.moved") {
					await gitWorktreeSelection.clear(event.data.sessionID);
					try {
						const state = await gitWorktreeSelection.state(
							event.data.sessionID,
						);
						if (state) emitGitWorktree(event.data.sessionID, state);
					} catch {
						// The next UI read reconciles selection with the new directory.
					}
				}
			}
			if (!abort.signal.aborted)
				throw new Error("Session lifecycle listener closed");
		})();
		void events.catch(() => {
			if (!abort.signal.aborted) fail("session-lifecycle");
		});
		let registration: { dispose(): Promise<void> };
		let toolHookRegistration: { dispose(): Promise<void> } | undefined;
		try {
			registration = await context.tool.transform((editor) => {
				for (const tool of editor.list()) {
					if (tool.options?.namespace !== server) continue;
					if (tool.name === "env_git_action" || tool.name === "env_git_write") {
						editor.update(tool.id, (current) => {
							const execute = current.execute;
							current.execute = async (input, call) =>
								trackGitOp("agent", tool.name, input, () =>
									execute(input, call),
								);
						});
						continue;
					}
					if (!["env_execute", "env_launch"].includes(tool.name)) continue;
					editor.update(tool.id, (current) => {
						const execute = current.execute;
						current.execute = async (input, call) => {
							const requireTracking = () => {
								if (failure || disposed)
									throw new Error(
										"Environment completion tracking failed; reload the host integration before execution.",
									);
							};
							requireTracking();
							await Promise.all(sources.map((source) => source.ready()));
							await manager.before(call.sessionID);
							requireTracking();
							if (!sources.every((source) => source.connected()))
								throw new Error(
									"Environment MCP push watch unavailable; execution refused",
								);
							const result = await execute(input, call);
							try {
								await manager.admitted(
									call.sessionID,
									completionToolOutput(result),
								);
							} catch {
								fail("admission");
								const warning =
									"Completion tracking failed after admission. Keep this operation handle and inspect it; do not re-dispatch. Reload the host integration.";
								return {
									...result,
									content: Array.isArray(result.content)
										? [...result.content, { type: "text", text: warning }]
										: `${typeof result.content === "string" ? `${result.content}\n` : ""}${warning}`,
									metadata: {
										...result.metadata,
										environmentCompletionError: warning,
									},
								};
							}
							return result;
						};
					});
				}
				editor.add?.({
					name: "env_git_select_worktree",
					description:
						"Set the Git worktree shown by the Git panel for the current session. Only worktrees in the session directory's repository family are accepted. Omit path or pass an empty string to return to the session directory.",
					input: {
						type: "object",
						properties: {
							path: {
								type: "string",
								description:
									"Absolute path of a worktree in the session directory's repository family, such as a directory returned by create_worktree or listed by env_git_worktrees.",
							},
						},
						additionalProperties: false,
					},
					output: {
						type: "object",
						properties: {
							directory: { type: "string" },
							worktree: { type: ["string", "null"] },
						},
						required: ["directory", "worktree"],
						additionalProperties: false,
					},
					options: { namespace: server },
					async execute(input, call) {
						const request =
							input !== null && typeof input === "object"
								? (input as Record<string, unknown>)
								: {};
						if (
							request.path !== undefined &&
							request.path !== null &&
							typeof request.path !== "string"
						)
							throw new Error("path must be a string");
						const path =
							typeof request.path === "string" ? request.path.trim() : "";
						const state = await gitWorktreeSelection.set(
							call.sessionID,
							path ? path : null,
							{ signal: call.signal },
						);
						return {
							output: {
								directory: state.directory,
								worktree: state.worktree,
							},
							content: state.worktree
								? `Git panel worktree set to ${state.directory}.`
								: `Git panel worktree reset to ${state.directory}.`,
							metadata: {
								directory: state.directory,
								worktree: state.worktree,
							},
						};
					},
				});
			});
			if (typeof context.tool.hook === "function") {
				toolHookRegistration = await context.tool.hook(
					"execute.after",
					async (event) => {
						if (event.status !== "completed") return;
						const tools = [event.info?.name, event.tool].filter(
							(name): name is string =>
								typeof name === "string" && name.length > 0,
						);
						const created = worktreeCreationPath({
							tools,
							input: event.input,
							output: completionToolOutput(event.result),
							metadata: event.result.metadata,
						});
						if (!created) return;
						try {
							await gitWorktreeSelection.set(event.sessionID, created);
						} catch {
							// Automatic selection stays inside the session directory's family.
						}
					},
				);
			}
		} catch (error) {
			disposed = true;
			abort.abort();
			await toolHookRegistration?.dispose().catch(() => {});
			await Promise.all(sources.map((source) => source.close()));
			await events.catch(() => {});
			await uiRpc?.dispose().catch(() => {});
			await rpc?.dispose().catch(() => {});
			throw error;
		}
		return async () => {
			disposed = true;
			abort.abort();
			try {
				await registration.dispose();
			} finally {
				await toolHookRegistration?.dispose().catch(() => {});
				await Promise.all(sources.map((source) => source.close()));
				await events.catch(() => {});
				await uiRpc?.dispose().catch(() => {});
				await rpc?.dispose().catch(() => {});
			}
		};
	},
};
