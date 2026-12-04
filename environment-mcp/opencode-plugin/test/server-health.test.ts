import { expect, test } from "bun:test";
import plugin from "../server.ts";
import type { PushHealth } from "../src/push-health.ts";

test("fatal adapter recovery is masked, visible via public snapshot, and refuses dispatch", async () => {
	const registered = Promise.withResolvers<() => Promise<PushHealth>>();
	const changed = Promise.withResolvers<void>();
	const noExecution = () => Promise.reject(new Error("Unexpected dispatch"));
	const tool = {
		id: "environment-mcp.env_execute",
		name: "env_execute",
		options: { namespace: "environment-mcp" },
		execute: noExecution as (
			input: unknown,
			context: { sessionID: string },
		) => Promise<never>,
	};
	let disposed = false;
	type Context = Parameters<typeof plugin.setup>[0];
	const fake = {
		options: {
			tokenFile: `/nonexistent-environment-test/${crypto.randomUUID()}`,
		},
		storage: {
			async scan() {
				throw new Error("private recovery exception");
			},
		},
		rpc: {
			async register(
				_definition: unknown,
				handlers: { snapshot(): Promise<PushHealth> },
			) {
				registered.resolve(handlers.snapshot);
				return {
					async dispose() {
						disposed = true;
					},
					events: {
						async emit() {
							changed.resolve();
						},
					},
				};
			},
		},
		event: {
			async *subscribe({ signal }: { signal: AbortSignal }) {
				if (!signal.aborted)
					await new Promise<void>((resolve) =>
						signal.addEventListener("abort", () => resolve(), { once: true }),
					);
			},
		},
		tool: {
			async transform(callback: Parameters<Context["tool"]["transform"]>[0]) {
				callback({ list: () => [tool], update: (_id, update) => update(tool) });
				return { async dispose() {} };
			},
		},
	} as unknown as Context;
	const unload = await plugin.setup(fake);
	try {
		await changed.promise;
		const snapshot = await registered.promise;
		expect(await snapshot()).toEqual({
			completion: { lifecycle: "failed", replay: "no-gap-observed" },
			runtimeExit: { lifecycle: "failed", replay: "no-gap-observed" },
		});
		await expect(tool.execute({}, { sessionID: "fixture" })).rejects.toThrow(
			"completion tracking failed",
		);
	} finally {
		await unload();
	}
	expect(disposed).toBe(true);
});
