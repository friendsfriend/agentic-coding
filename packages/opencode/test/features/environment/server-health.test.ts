import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type PushHealth,
	type PushHealthDiagnostics,
	pushHealthRpc,
} from "../../../src/features/environment/push-health.ts";
import plugin from "../../../src/features/environment/server.ts";

test("shared health RPC contract loads without host schema runtime modules", async () => {
	const result = await Bun.build({
		entrypoints: [
			new URL(
				"../../../src/features/environment/push-health.ts",
				import.meta.url,
			).pathname,
		],
		target: "bun",
		plugins: [
			{
				name: "host-schema-runtime-unavailable",
				setup(build) {
					build.onResolve({ filter: /^@opencode\/schema(?:\/|$)/ }, () => {
						throw new Error(
							"Host schema packages must remain type-only in shared health modules",
						);
					});
				},
			},
		],
	});
	expect(result.success).toBe(true);
});

test("fatal adapter recovery is masked, visible via health RPC, and refuses dispatch", async () => {
	type Handlers = {
		snapshot(): Promise<PushHealth>;
		diagnostics(): Promise<PushHealthDiagnostics>;
	};
	const registered = Promise.withResolvers<Handlers>();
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
			async register(_definition: unknown, handlers: Handlers) {
				registered.resolve(handlers);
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
		const { snapshot, diagnostics } = await registered.promise;
		expect(await snapshot()).toEqual({
			completion: { lifecycle: "failed", replay: "no-gap-observed" },
			runtimeExit: { lifecycle: "failed", replay: "no-gap-observed" },
		});
		const details = await diagnostics();
		expect(pushHealthRpc.methods.diagnostics.output.parse(details)).toEqual({
			recoveryError: "scan",
			completion: {
				lifecycle: "failed",
				replay: "no-gap-observed",
				failure: { stage: "connection" },
			},
			runtimeExit: {
				lifecycle: "failed",
				replay: "no-gap-observed",
				failure: { stage: "connection" },
			},
			trackingFailure: "recovery",
		});
		await expect(tool.execute({}, { sessionID: "fixture" })).rejects.toThrow(
			"completion tracking failed",
		);
	} finally {
		await unload();
	}
	expect(disposed).toBe(true);
});

test("push diagnostics update without invalidating an unchanged snapshot", async () => {
	const directory = await mkdtemp(join(tmpdir(), "push-health-"));
	const tokenFile = join(directory, "token");
	const httpBodyCancelled = Promise.withResolvers<void>();
	const runtimeResponse = Promise.withResolvers<Response>();
	const rejected = new Response(
		new ReadableStream({ cancel: httpBodyCancelled.resolve }),
		{ status: 503 },
	);
	const active = new Response(
		new ReadableStream({
			start(controller) {
				controller.enqueue(
					new TextEncoder().encode(
						'data: {"method":"notifications/events/active"}\n\n',
					),
				);
			},
		}),
	);
	const changed = Promise.withResolvers<void>();
	let emissions = 0;
	let handlers:
		| {
				snapshot(): Promise<PushHealth>;
				diagnostics(): Promise<PushHealthDiagnostics>;
		  }
		| undefined;
	type Context = Parameters<typeof plugin.setup>[0];
	let unload: Awaited<ReturnType<typeof plugin.setup>> | undefined;
	const fetch = spyOn(globalThis, "fetch")
		.mockReturnValueOnce(Promise.resolve(rejected))
		.mockReturnValue(runtimeResponse.promise);
	try {
		await writeFile(tokenFile, "fixture-token", { mode: 0o600 });
		unload = await plugin.setup({
			options: { tokenFile, url: "http://127.0.0.1:1" },
			storage: {
				async scan() {
					return { entries: [] };
				},
				async get() {},
			},
			rpc: {
				async register(
					definition: { id?: string },
					registered: typeof handlers,
				) {
					if (definition.id === "environment-push-v1") handlers = registered;
					return {
						async dispose() {},
						events: {
							async emit() {
								emissions++;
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
				async transform() {
					return { async dispose() {} };
				},
			},
		} as unknown as Context);
		if (!handlers) throw new Error("Expected health RPC registration");
		await httpBodyCancelled.promise;
		// Drain the fetch/cancel continuations and queued RPC publication.
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect((await handlers.diagnostics()).completion).toEqual({
			lifecycle: "reconnecting",
			replay: "no-gap-observed",
			failure: { stage: "http", status: 503 },
		});
		expect(emissions).toBe(0);
		runtimeResponse.resolve(active);
		await changed.promise;
		expect((await handlers.snapshot()).runtimeExit.lifecycle).toBe("connected");
		expect(emissions).toBe(1);
	} finally {
		runtimeResponse.resolve(active);
		await unload?.();
		fetch.mockRestore();
		await rm(directory, { recursive: true, force: true });
	}
});
