import { createEnvironmentApi } from "./src/client.ts";
import {
	type CompletionHost,
	createCompletionWatches,
} from "./src/completion-watch.ts";

/** Structural subset of @opencode/plugin 2.4.3's Promise API. No private host
 * runtime dependency and no MCP server/service construction. */
type Result = {
	output?: unknown;
	content?: unknown;
	metadata?: Record<string, unknown>;
};
type Call = {
	sessionID: string;
	tool: { call(name: string, input: unknown): Effect.Effect<Result, unknown> };
};
type Tool = {
	name: string;
	options?: { namespace?: string };
	execute(input: unknown, context: Call): Promise<Result>;
};
type Registration = { dispose(): Promise<void> };
type Context = {
	options: Readonly<Record<string, unknown>>;
	storage: CompletionHost["storage"];
	experimental: {
		automation: {
			create(input: {
				sessionID: string;
				name: string;
				trigger: { type: "event"; server: string; event: string };
				action: { type: "code"; code: string };
			}): Promise<{ id: string; status: string }>;
			list(input: {
				sessionID: string;
			}): Promise<readonly { id: string; status: string }[]>;
			delete(input: { automationID: string }): Promise<void>;
		};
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
			types: ("experimental.mcp.event" | "session.deleted")[];
			signal: AbortSignal;
		}): AsyncIterable<{ type: string; data: Record<string, unknown> }>;
	};
	tool: {
		transform(
			callback: (editor: {
				list(): readonly (Tool & { id: string })[];
				update(id: string, update: (tool: Tool) => void): void;
			}) => void,
		): Promise<Registration>;
	};
};

function output(result: Result): unknown {
	if (result.output !== undefined) {
		if (typeof result.output === "string") {
			try {
				return JSON.parse(result.output);
			} catch {
				return undefined;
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
			return output({ content: value.content });
		return result.output;
	}
	const content =
		typeof result.content === "string"
			? result.content
			: Array.isArray(result.content)
				? result.content
						.filter((item) => item.type === "text")
						.map((item) => item.text)
						.join("\n")
				: undefined;
	if (content) {
		try {
			return JSON.parse(content);
		} catch {
			return;
		}
	}
}

export default {
	id: "environment-mcp-completions",
	async setup(context: Context) {
		const localCall = new AsyncLocalStorage<Call>();
		let createAutomation: string | undefined;
		const server =
			typeof context.options.server === "string"
				? context.options.server
				: "environment-mcp";
		const manager = createCompletionWatches(
			{
				storage: context.storage,
				createWatch: async (
					sessionID,
					event = "environment.operation.settled",
				) => {
					const call = localCall.getStore();
					if (!call || call.sessionID !== sessionID || !createAutomation)
						throw new Error(
							"Local session automation tool unavailable; execution refused",
						);
					const result = await Effect.runPromise(
						call.tool.call(createAutomation, {
							name: `Environment completion routing · ${sessionID}`,
							trigger: {
								type: "event",
								server,
								event,
							},
							// Host owns subscription/cursor persistence; only this adapter
							// routes completions. Unrelated events spend no model turns.
							action: { type: "code", code: "return null;" },
						}),
					);
					const value = output(result) as
						| { id?: unknown; status?: unknown }
						| undefined;
					if (typeof value?.id !== "string" || typeof value.status !== "string")
						throw new Error("Host automation did not return an active watch");
					return { id: value.id, status: value.status };
				},
				activeWatches: (sessionID) =>
					context.experimental.automation.list({ sessionID }),
				deleteWatch: (automationID) =>
					context.experimental.automation.delete({ automationID }),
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
		const abort = new AbortController();
		let failure: unknown;
		const events = (async () => {
			for await (const event of context.event.subscribe({
				types: ["experimental.mcp.event", "session.deleted"],
				signal: abort.signal,
			})) {
				if (
					event.type === "session.deleted" &&
					typeof event.data.sessionID === "string"
				)
					await manager.remove(event.data.sessionID);
				if (
					event.type === "experimental.mcp.event" &&
					event.data.server === server
				)
					await manager.event(event.data);
			}
			if (!abort.signal.aborted)
				throw new Error("Environment completion event listener closed");
		})();
		void events.catch((error) => {
			if (!abort.signal.aborted) failure = error;
		});
		let registration: Registration;
		try {
			try {
				await manager.recover();
			} catch (error) {
				failure = error;
			}
			registration = await context.tool.transform((editor) => {
				createAutomation = editor
					.list()
					.find(
						(tool) =>
							tool.options?.namespace === "automation" &&
							tool.name === "create",
					)?.id;
				for (const tool of editor.list()) {
					if (
						tool.options?.namespace !== server ||
						!["env_execute", "env_launch"].includes(tool.name)
					)
						continue;
					editor.update(tool.id, (current) => {
						const execute = current.execute;
						current.execute = async (input, call) => {
							if (failure)
								throw new Error(
									"Environment completion listener failed; execution refused. Reload the host integration.",
								);
							await localCall.run(call, () => manager.before(call.sessionID));
							const result = await execute(input, call);
							try {
								await manager.admitted(call.sessionID, output(result));
							} catch (error) {
								failure = error;
								// Never disguise already-admitted work as a dispatch failure.
								const warning =
									"Completion tracking failed after admission. Keep this operation handle and inspect it; do not re-dispatch. Reload the host integration.";
								return {
									...result,
									content: Array.isArray(result.content)
										? [...result.content, { type: "text", text: warning }]
										: `${typeof result.content === "string" ? `${result.content}\n` : ""}${warning}`,
									metadata: {
										...result.metadata,
										environmentCompletionError:
											"Completion tracking failed after admission. Keep this operation handle and inspect it; do not re-dispatch. Reload the host integration.",
									},
								};
							}
							return result;
						};
					});
				}
			});
		} catch (error) {
			abort.abort();
			await events.catch(() => {});
			throw error;
		}
		return async () => {
			await registration.dispose();
			abort.abort();
			await events.catch(() => {});
			// Watches survive plugin reload for cursor recovery. Session deletion
			// removes them; unloading never cancels admitted environment work.
		};
	},
};

import { AsyncLocalStorage } from "node:async_hooks";
import { Effect } from "effect";
