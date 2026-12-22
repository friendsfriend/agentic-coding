import type { Plugin } from "@opencode/plugin";
import { createEnvironmentApi, resolveConnection } from "./src/client.ts";
import {
	type CompletionHost,
	createCompletionWatches,
	WatchRecoveryError,
} from "./src/completion-watch.ts";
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
type Tool = {
	name: string;
	options?: { namespace?: string };
	execute(input: unknown, context: { sessionID: string }): Promise<Result>;
};
type Context = {
	rpc?: Plugin.Context["rpc"];
	options: Readonly<Record<string, unknown>>;
	storage: CompletionHost["storage"] & { get(key: string): Promise<unknown> };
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
	};
	event: {
		subscribe(input: {
			types: "session.deleted"[];
			signal: AbortSignal;
		}): AsyncIterable<{ type: string; data: { sessionID: string } }>;
	};
	tool: {
		transform(
			callback: (editor: {
				list(): readonly (Tool & { id: string })[];
				update(id: string, update: (tool: Tool) => void): void;
			}) => void,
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
				types: ["session.deleted"],
				signal: abort.signal,
			})) {
				if (event.type === "session.deleted")
					await manager.remove(event.data.sessionID);
			}
			if (!abort.signal.aborted)
				throw new Error("Session lifecycle listener closed");
		})();
		void events.catch(() => {
			if (!abort.signal.aborted) fail("session-lifecycle");
		});
		let registration: { dispose(): Promise<void> };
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
			});
		} catch (error) {
			disposed = true;
			abort.abort();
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
				await Promise.all(sources.map((source) => source.close()));
				await events.catch(() => {});
				await uiRpc?.dispose().catch(() => {});
				await rpc?.dispose().catch(() => {});
			}
		};
	},
};
