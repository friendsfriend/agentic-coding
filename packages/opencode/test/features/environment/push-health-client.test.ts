import { expect, test } from "bun:test";
import {
	type PushHealth,
	pushHealthChanged,
} from "../../../src/features/environment/push-health.ts";
import { watchPushHealth } from "../../../src/features/environment/views/push-health-client.ts";

test("public push snapshot waits for subscription and rejects stale or disposed updates", async () => {
	const first = Promise.withResolvers<PushHealth>();
	const started = Promise.withResolvers<void>();
	const lastStarted = Promise.withResolvers<void>();
	const last = Promise.withResolvers<PushHealth>();
	const shown = Promise.withResolvers<void>();
	const handled = Promise.withResolvers<void>();
	const resubscribed = Promise.withResolvers<void>();
	const recovered = Promise.withResolvers<void>();
	const update = {
		type: pushHealthChanged,
		location: { directory: "/workspace" },
	};
	const views: (PushHealth | undefined)[] = [];
	let send: (value: object) => void = () => {};
	let close = () => {};
	let subscriptions = 0;
	let stopped = false;
	let reads = 0;
	const runtimeExit = {
		lifecycle: "connected",
		replay: "no-gap-observed",
	} as const;
	const failed = {
		completion: { lifecycle: "failed", replay: "gap" },
		runtimeExit,
	} as const;
	const healthy = { completion: runtimeExit, runtimeExit };
	const client = {
		rpc: () => ({
			snapshot: () => {
				reads++;
				if (reads === 1) {
					started.resolve();
					return first.promise;
				}
				if (reads === 2) return Promise.resolve(failed);
				if (reads === 3) {
					lastStarted.resolve();
					return last.promise;
				}
				return Promise.resolve(healthy);
			},
		}),
		event: {
			subscribe({ signal }: { signal: AbortSignal }) {
				const stream = new ReadableStream<object>({
					start(controller) {
						send = (value) => controller.enqueue(value);
						let closed = false;
						close = () => {
							if (!closed) {
								closed = true;
								controller.close();
							}
						};
						const end = close;
						if (++subscriptions === 2) resubscribed.resolve();
						signal.addEventListener(
							"abort",
							() => {
								stopped = true;
								end();
							},
							{ once: true },
						);
					},
				});
				return {
					async *[Symbol.asyncIterator]() {
						for await (const event of stream) {
							yield event;
							if (event === update) handled.resolve();
						}
					},
				};
			},
		},
	} as unknown as Parameters<typeof watchPushHealth>[0];
	const dispose = watchPushHealth(
		client,
		{ directory: "/workspace" as never },
		(state) => {
			views.push(state);
			if (state?.completion.lifecycle === "failed") shown.resolve();
			if (state?.completion.lifecycle === "connected") recovered.resolve();
		},
	);
	try {
		expect(reads).toBe(0);
		send({ type: "server.connected" });
		await started.promise;
		send({ type: pushHealthChanged, location: { directory: "/foreign" } });
		send(update);
		await handled.promise;
		first.resolve(healthy);
		await shown.promise;
		expect(views).toEqual([undefined, failed]);
		send({ type: pushHealthChanged, location: { directory: "/workspace" } });
		await lastStarted.promise;
		close();
		await resubscribed.promise;
		expect(reads).toBe(3);
		last.resolve(failed);
		send({ type: "server.connected" });
		await recovered.promise;
		dispose();
		expect(stopped).toBe(true);
		expect(views).toEqual([undefined, failed, undefined, healthy]);
	} finally {
		dispose();
	}
});
