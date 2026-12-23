import { expect, spyOn, test } from "bun:test";
import { createMcpEventWatch } from "../../../src/features/environment/mcp-events.ts";
import type { StreamHealth } from "../../../src/features/environment/push-health.ts";

test("adapter push subscriptions establish an active boundary, deliver live events and resume saved cursors", async () => {
	const saved = new Map<string, string>();
	const committed = Promise.withResolvers<void>();
	let send: ((value: unknown) => void) | undefined;
	let disconnect: (() => void) | undefined;
	const cursors: unknown[] = [];
	const delivered: unknown[] = [];
	const health: StreamHealth[] = [];
	const gapFailed = Promise.withResolvers<void>();
	const reconciled = Promise.withResolvers<void>();
	let gapAttempts = 0;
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
					disconnect = () => controller.close();
					send = (value) =>
						controller.enqueue(
							new TextEncoder().encode(
								`event: message\r\ndata: ${JSON.stringify(value)}\r\n\r\n`,
							),
						);
					send({
						method: "notifications/events/active",
						params: {
							cursor: cursors.length === 1 ? "0" : "5",
							truncated: cursors.length > 1,
						},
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
				if (event.truncated && ++gapAttempts === 1)
					throw new Error("private fixture error");
				delivered.push(event);
			},
			onHealth(state) {
				health.push(state);
				if (state.lifecycle === "failed") gapFailed.resolve();
				if (state.replay === "reconciled") reconciled.resolve();
			},
		});
	const source = connect();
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
		disconnect?.();
		await gapFailed.promise;
		expect([...saved.values()]).toEqual(["1"]);
		await reconciled.promise;
		expect(cursors).toEqual([null, "1", "1"]);
		expect([...saved.values()]).toEqual(["5"]);
		expect(health).toEqual([
			{ lifecycle: "connected", replay: "no-gap-observed" },
			{
				lifecycle: "reconnecting",
				replay: "no-gap-observed",
				failure: { stage: "stream-closed" },
			},
			{
				lifecycle: "reconnecting",
				replay: "gap",
				failure: { stage: "stream-closed" },
			},
			{ lifecycle: "failed", replay: "gap", failure: { stage: "consumer" } },
			{ lifecycle: "connected", replay: "reconciled" },
		]);
	} finally {
		await source.close();
		await server.stop(true);
	}
});

test("watch reports a bounded HTTP failure before any subscription becomes active", async () => {
	const fetch = spyOn(globalThis, "fetch").mockResolvedValueOnce(
		new Response("private body", { status: 503 }),
	);
	const failed = Promise.withResolvers<StreamHealth>();
	const source = createMcpEventWatch({
		url: "http://127.0.0.1:1",
		token: "fixture-token",
		name: "environment.runtime.exited",
		storage: { async get() {}, async set() {} },
		async onEvent() {},
		onHealth: failed.resolve,
	});
	try {
		await expect(source.ready()).rejects.toThrow("execution refused");
		expect(await failed.promise).toEqual({
			lifecycle: "reconnecting",
			replay: "no-gap-observed",
			failure: { stage: "http", status: 503 },
		});
	} finally {
		await source.close();
		fetch.mockRestore();
	}
});
