import { expect, test } from "bun:test";
import { createMcpEventWatch } from "../src/mcp-events.ts";

test("adapter push subscriptions establish an active boundary, deliver live events and resume saved cursors", async () => {
	const saved = new Map<string, string>();
	let committed = Promise.withResolvers<void>();
	let send: ((value: unknown) => void) | undefined;
	const cursors: unknown[] = [];
	const delivered: unknown[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			expect(request.headers.get("authorization")).toBe("Bearer fixture-token");
			const rpc = (await request.json()) as {
				method: string;
				params: { name: string; cursor: string | null };
			};
			expect(rpc.method).toBe("events/stream");
			expect(rpc.params.name).toBe("environment.runtime.exited");
			cursors.push(rpc.params.cursor);
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					send = (value) =>
						controller.enqueue(
							new TextEncoder().encode(
								`event: message\r\ndata: ${JSON.stringify(value)}\r\n\r\n`,
							),
						);
					send({
						method: "notifications/events/active",
						params: { cursor: rpc.params.cursor ?? "0", truncated: false },
					});
				},
			});
			return new Response(stream, {
				headers: { "content-type": "text/event-stream" },
			});
		},
	});
	const connect = () =>
		createMcpEventWatch({
			url: `http://127.0.0.1:${server.port}`,
			token: "fixture-token",
			name: "environment.runtime.exited",
			storage: {
				async get(key) {
					return saved.get(key);
				},
				async set(key, value) {
					saved.set(key, value);
					if (value === "1") committed.resolve();
				},
			},
			async onEvent(event) {
				delivered.push(event);
			},
		});
	let source = connect();
	try {
		await source.ready();
		if (!send) throw new Error("Expected active stream");
		send({
			method: "notifications/events/event",
			params: {
				name: "environment.runtime.exited",
				eventId: "runtime-one",
				cursor: "1",
				data: { operationId: "owned" },
			},
		});
		await committed.promise;
		expect(delivered).toMatchObject([
			{ eventId: "runtime-one", data: { operationId: "owned" } },
		]);
		await source.close();
		committed = Promise.withResolvers<void>();
		source = connect();
		await source.ready();
		expect(cursors).toEqual([null, "1"]);
		expect(delivered).toHaveLength(1);
	} finally {
		await source.close();
		await server.stop(true);
	}
});
