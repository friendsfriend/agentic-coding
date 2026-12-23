import { createHash } from "node:crypto";
import { transportCode } from "../../../../../environment-mcp/src/proxy/transport-failure.ts";
import { loopbackBaseUrl } from "../../../../../environment-mcp/src/ui/http-capability-api.ts";
import type { StreamHealth } from "./push-health.ts";

type Storage = {
	get(key: string): Promise<unknown>;
	set(key: string, value: string): Promise<void>;
};

/** Host-adapter owned standard MCP push subscription. The native automation
 * runtime's private follow stream is NOT forwarded to the plugin event bus.
 * Persist a cursor only after the consumer has accepted the event/recovery. */
export function createMcpEventWatch(input: {
	url: string;
	token: string;
	name: string;
	storage: Storage;
	onEvent(event: Record<string, unknown>): Promise<void>;
	onHealth?(health: StreamHealth): void;
}) {
	const url = `${loopbackBaseUrl(input.url)}/mcp`;
	const key = `mcp-event-cursor/${createHash("sha256")
		.update(`${url}\0${input.name}`)
		.digest("hex")}`;
	const stop = new AbortController();
	let active = false;
	let health: StreamHealth = {
		lifecycle: "reconnecting",
		replay: "no-gap-observed",
	};
	function report(update: Partial<StreamHealth>) {
		const next = { ...health, ...update };
		if (
			next.lifecycle === health.lifecycle &&
			next.replay === health.replay &&
			next.failure?.stage === health.failure?.stage &&
			next.failure?.code === health.failure?.code &&
			next.failure?.status === health.failure?.status
		)
			return;
		health = next;
		if (stop.signal.aborted) return;
		try {
			input.onHealth?.(next);
		} catch {
			/* Observability cannot affect delivery. */
		}
	}
	let boundary = Promise.withResolvers<void>();
	void boundary.promise.catch(() => {});
	let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
	const running = (async () => {
		const persisted = await input.storage.get(key);
		let cursor: string | null =
			typeof persisted === "string" ? persisted : null;
		let consumerFailed = false;
		let retryEvent = false;
		let failure: StreamHealth["failure"];
		async function consume(
			event?: Record<string, unknown>,
			nextCursor?: unknown,
		) {
			try {
				failure = { stage: "consumer" };
				if (event) await input.onEvent(event);
				failure = { stage: "cursor-write" };
				if (!stop.signal.aborted && typeof nextCursor === "string") {
					await input.storage.set(key, nextCursor);
					cursor = nextCursor;
				}
				failure = { stage: "protocol" };
			} catch (error) {
				consumerFailed = true;
				if (event && !event.truncated) retryEvent = true;
				throw error;
			}
		}
		let backoff = 250;
		while (!stop.signal.aborted) {
			const request = new AbortController();
			const abort = () => request.abort();
			stop.signal.addEventListener("abort", abort, { once: true });
			const timer = setTimeout(() => request.abort(), 10_000);
			try {
				failure = undefined;
				const response = await fetch(url, {
					method: "POST",
					redirect: "error",
					signal: request.signal,
					headers: {
						authorization: `Bearer ${input.token}`,
						"content-type": "application/json",
						accept: "text/event-stream",
						"MCP-Protocol-Version": "2026-07-28",
						"Mcp-Method": "events/stream",
						"Mcp-Name": input.name,
					},
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: crypto.randomUUID(),
						method: "events/stream",
						params: {
							name: input.name,
							cursor,
							_meta: {
								"io.modelcontextprotocol/protocolVersion": "2026-07-28",
								"io.modelcontextprotocol/clientInfo": {
									name: "environment-completion-adapter",
									version: "0.1.0",
								},
								"io.modelcontextprotocol/clientCapabilities": {
									extensions: { "io.modelcontextprotocol/events": {} },
								},
							},
						},
					}),
				});
				if (!response.ok || !response.body) {
					failure = response.ok
						? { stage: "protocol" }
						: { stage: "http", status: response.status };
					await response.body?.cancel();
					throw new Error("MCP event subscription unavailable");
				}
				reader = response.body.getReader();
				const decoder = new TextDecoder();
				let buffer = "";
				while (!stop.signal.aborted) {
					failure = undefined;
					const next = await reader.read();
					if (stop.signal.aborted) break;
					failure = { stage: next.done ? "stream-closed" : "protocol" };
					if (next.done) throw new Error("MCP event stream closed");
					buffer += decoder.decode(next.value, { stream: true });
					while (!stop.signal.aborted) {
						const at = buffer.search(/\r?\n\r?\n/);
						if (at < 0) break;
						const raw = buffer.slice(0, at);
						buffer = buffer.slice(at + (buffer[at] === "\r" ? 4 : 2));
						if (raw.length > 65_536)
							throw new Error("MCP event frame too large");
						const text = raw
							.split(/\r?\n/)
							.filter((line) => line.startsWith("data:"))
							.map((line) => line.slice(5).trimStart())
							.join("\n");
						if (!text) continue;
						const frame = JSON.parse(text) as {
							method?: string;
							params?: Record<string, unknown>;
							error?: unknown;
						};
						if (frame.error) throw new Error("MCP event subscription rejected");
						const params = frame.params ?? {};
						if (frame.method === "notifications/events/active") {
							clearTimeout(timer);
							const gap = params.truncated === true || health.replay === "gap";
							if (gap) report({ replay: "gap" });
							await consume(
								gap ? { name: input.name, truncated: true } : undefined,
								params.cursor,
							);
							if (stop.signal.aborted) break;
							active = true;
							if (gap) retryEvent = false;
							consumerFailed = retryEvent;
							report({
								lifecycle: retryEvent ? "failed" : "connected",
								...(!retryEvent ? { failure: undefined } : {}),
								...(gap ? { replay: "reconciled" } : {}),
							});
							backoff = 250;
							if (!retryEvent) boundary.resolve();
						} else if (frame.method === "notifications/events/event") {
							if (!active || params.name !== input.name)
								throw new Error("Unexpected MCP event");
							await consume(params, params.cursor);
							if (retryEvent) {
								retryEvent = consumerFailed = false;
								report({ lifecycle: "connected", failure: undefined });
								boundary.resolve();
							}
						} else if (
							frame.method === "notifications/events/heartbeat" &&
							active &&
							!retryEvent &&
							typeof params.cursor === "string"
						) {
							await consume(undefined, params.cursor);
						}
					}
					if (buffer.length > 65_536)
						throw new Error("MCP event frame too large");
				}
			} catch (error) {
				active = false;
				report({
					lifecycle: consumerFailed ? "failed" : "reconnecting",
					failure:
						failure ??
						(request.signal.aborted
							? { stage: "deadline" }
							: { stage: "transport", code: transportCode(error) }),
				});
				boundary.reject(
					new Error(
						"Environment MCP push watch unavailable; execution refused",
					),
				);
			} finally {
				clearTimeout(timer);
				request.abort();
				await reader?.cancel().catch(() => {});
				reader = undefined;
				stop.signal.removeEventListener("abort", abort);
				active = false;
				boundary = Promise.withResolvers<void>();
				void boundary.promise.catch(() => {});
			}
			if (stop.signal.aborted) break;
			await new Promise<void>((resolve) => {
				const finish = () => {
					clearTimeout(retry);
					stop.signal.removeEventListener("abort", finish);
					resolve();
				};
				const retry = setTimeout(finish, backoff);
				stop.signal.addEventListener("abort", finish, { once: true });
				if (stop.signal.aborted) finish();
			});
			backoff = Math.min(backoff * 2, 10_000);
		}
	})();
	void running.catch(() => {
		report({ lifecycle: "failed", failure: { stage: "cursor-read" } });
		boundary.reject(new Error("Environment MCP event watch failed"));
	});
	return {
		connected: () =>
			!stop.signal.aborted && active && health.lifecycle === "connected",
		ready: () =>
			stop.signal.aborted
				? Promise.reject(new Error("Event watch closed"))
				: active && health.lifecycle === "connected"
					? Promise.resolve()
					: boundary.promise,
		async close() {
			stop.abort();
			boundary.reject(new Error("Event watch closed"));
			await reader?.cancel().catch(() => {});
			await running.catch(() => {});
		},
	};
}
