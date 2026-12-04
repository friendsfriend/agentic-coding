import { createHash } from "node:crypto";
import { loopbackBaseUrl } from "../../src/ui/http-capability-api.ts";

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
}) {
	const url = `${loopbackBaseUrl(input.url)}/mcp`;
	const key = `mcp-event-cursor/${createHash("sha256")
		.update(`${url}\0${input.name}`)
		.digest("hex")}`;
	const stop = new AbortController();
	let active = false;
	let boundary = Promise.withResolvers<void>();
	void boundary.promise.catch(() => {});
	let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
	const running = (async () => {
		const persisted = await input.storage.get(key);
		let cursor: string | null =
			typeof persisted === "string" ? persisted : null;
		let backoff = 250;
		while (!stop.signal.aborted) {
			const request = new AbortController();
			const abort = () => request.abort();
			stop.signal.addEventListener("abort", abort, { once: true });
			const timer = setTimeout(() => request.abort(), 10_000);
			try {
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
					await response.body?.cancel();
					throw new Error("MCP event subscription unavailable");
				}
				reader = response.body.getReader();
				const decoder = new TextDecoder();
				let buffer = "";
				while (!stop.signal.aborted) {
					const next = await reader.read();
					if (next.done) throw new Error("MCP event stream closed");
					buffer += decoder.decode(next.value, { stream: true });
					for (;;) {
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
							if (params.truncated === true)
								await input.onEvent({ name: input.name, truncated: true });
							if (typeof params.cursor === "string") {
								cursor = params.cursor;
								await input.storage.set(key, cursor);
							}
							active = true;
							backoff = 250;
							boundary.resolve();
						} else if (frame.method === "notifications/events/event") {
							if (!active || params.name !== input.name)
								throw new Error("Unexpected MCP event");
							await input.onEvent(params);
							if (typeof params.cursor === "string") {
								cursor = params.cursor;
								await input.storage.set(key, cursor);
							}
						} else if (
							frame.method === "notifications/events/heartbeat" &&
							active &&
							typeof params.cursor === "string"
						) {
							cursor = params.cursor;
							await input.storage.set(key, cursor);
						}
					}
					if (buffer.length > 65_536)
						throw new Error("MCP event frame too large");
				}
			} catch {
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
	void running.catch(() =>
		boundary.reject(new Error("Environment MCP event watch failed")),
	);
	return {
		ready: () =>
			stop.signal.aborted
				? Promise.reject(new Error("Event watch closed"))
				: active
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
