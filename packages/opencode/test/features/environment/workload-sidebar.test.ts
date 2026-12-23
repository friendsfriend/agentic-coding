import { expect, test } from "bun:test";
import { createHttpUiCapabilityApi } from "../../../../../environment-mcp/src/ui/http-capability-api.ts";
import type { createEnvironmentEvents } from "../../../src/features/environment/client.ts";
import {
	watchWorkloads,
	workloadPushIndicator,
} from "../../../src/features/environment/views/workload-sidebar.ts";

test("the workload header distinguishes an open replay gap from receipt reconciliation", () => {
	const completion = {
		lifecycle: "connected",
		replay: "no-gap-observed",
	} as const;
	expect(
		workloadPushIndicator({
			completion,
			runtimeExit: { lifecycle: "reconnecting", replay: "gap" },
		}),
	).toMatchObject({
		glyph: "◌",
		tone: "warning",
		detail: "Push reconnecting · replay gap",
	});
	expect(
		workloadPushIndicator({
			completion,
			runtimeExit: { lifecycle: "connected", replay: "reconciled" },
		}),
	).toMatchObject({
		glyph: "●",
		tone: "success",
		detail: "Push connected · receipts reconciled",
	});
	expect(
		workloadPushIndicator({ completion, runtimeExit: completion }),
	).toEqual({
		glyph: "●",
		tone: "success",
		detail: undefined,
		label: "Push connected",
	});
});

test("workspace sidebar discards old scope, omits terminal rows and labels disconnect independently", async () => {
	const requests: string[] = [];
	const old = Promise.withResolvers<Record<string, unknown>>();
	let oldSignal: AbortSignal | undefined;
	const initial = Promise.withResolvers<void>();
	const updated = Promise.withResolvers<void>();
	let receive:
		| Parameters<ReturnType<typeof createEnvironmentEvents>["subscribe"]>[1]
		| undefined;
	let disconnect: (() => void) | undefined;
	const worktree = { directory: "/repo", main: true };
	const linked = { directory: "/worktrees/feature", main: false };
	const current = {
		workloads: [
			{ app: "other-session", worktree, state: "running" },
			{
				app: "other-session",
				service: "postgres",
				worktree: linked,
				state: "running",
			},
			{ app: "ended", worktree, state: "exited" },
			{ app: "unverified", worktree, state: "unknown" },
		],
		truncated: false,
	};
	const api = {
		async list() {
			return [];
		},
		async invoke(
			_name: string,
			input: unknown,
			options?: { signal?: AbortSignal },
		) {
			const workspace = (input as { workspace: string }).workspace;
			requests.push(workspace);
			if (requests.length === 3)
				return {
					...current,
					workloads: [{ app: "obsolete", worktree, state: "running" }],
				};
			if (workspace === "/old") {
				oldSignal = options?.signal;
				return old.promise;
			}
			return current;
		},
	};
	const views: Parameters<Parameters<typeof watchWorkloads>[0]["show"]>[0][] =
		[];
	const previous = watchWorkloads({
		api,
		workspace: "/old",
		show: (state) => views.push(state),
	});
	previous.dispose();
	expect(oldSignal?.aborted).toBe(true);
	const active = watchWorkloads({
		api,
		workspace: "/new",
		events: {
			async subscribe(signal, onEvent, onDisconnect) {
				receive = onEvent;
				disconnect = onDisconnect;
				await new Promise<void>((resolve) =>
					signal.addEventListener("abort", () => resolve(), { once: true }),
				);
			},
		},
		show(state) {
			views.push(state);
			if (state.inventory && !state.reading) {
				if (state.stale) initial.resolve();
				else updated.resolve();
			}
		},
	});
	try {
		await initial.promise;
		expect(requests).toEqual(["/old", "/new"]);
		expect(views.at(-1)).toMatchObject({
			inventory: {
				groups: [
					{ label: "Main checkout", rows: [{ name: "other-session" }] },
					{ label: "feature", rows: [{ name: "postgres" }] },
				],
				unknown: true,
			},
			stale: true,
		});
		old.resolve({
			workloads: [{ app: "wrong-workspace", worktree, state: "running" }],
			truncated: false,
		});
		receive?.({ type: "snapshot", seq: 1, at: 1 });
		receive?.({ type: "status", seq: 2, at: 2 });
		await updated.promise;
		expect(
			new Set(
				views.flatMap(
					(view) =>
						view.inventory?.groups.flatMap((group) =>
							group.rows.map((row) => row.name),
						) ?? [],
				),
			),
		).toEqual(new Set(["other-session", "postgres"]));
		expect(views.at(-1)).toMatchObject({
			inventory: { unknown: true },
			stale: false,
		});
		disconnect?.();
		expect(views.at(-1)).toMatchObject({
			inventory: {
				groups: [
					{
						label: "Main checkout",
						rows: [{ name: "other-session", status: "Running" }],
					},
					{ label: "feature", rows: [{ name: "postgres", status: "Running" }] },
				],
			},
			stale: true,
		});
		await active.refresh();
		expect(requests).toEqual(["/old", "/new", "/new", "/new", "/new"]);
	} finally {
		active.dispose();
	}
});

test("workspace observation masks HTTP failures and recovers independently of push", async () => {
	let reply = () => Response.json({ error: "invalid-input" }, { status: 400 });
	const api = createHttpUiCapabilityApi({
		url: "http://127.0.0.1:38471",
		token: "a".repeat(32),
		fetch: Object.assign(async () => reply(), { preconnect: fetch.preconnect }),
	});
	type View = Parameters<Parameters<typeof watchWorkloads>[0]["show"]>[0];
	const initial = Promise.withResolvers<View>();
	let view: View | undefined;
	const watch = watchWorkloads({
		api,
		workspace: "/workspace",
		show(state) {
			view = state;
			if (!state.reading) initial.resolve(state);
		},
	});
	try {
		expect(await initial.promise).toMatchObject({
			issue: "update",
			stale: true,
		});
		reply = () => Response.json({ result: { legacy: true } });
		await watch.refresh();
		expect(view).toMatchObject({ issue: "update", stale: true });
		reply = () =>
			Response.json({ error: "repository-unauthorized" }, { status: 409 });
		await watch.refresh();
		expect(view).toMatchObject({ issue: "unauthorized", stale: true });
		reply = () =>
			Response.json({ error: "private/path and secret" }, { status: 409 });
		await watch.refresh();
		expect(view).toEqual({
			inventory: undefined,
			issue: "unavailable",
			stale: true,
			reading: false,
		});
		reply = () =>
			Response.json({
				result: {
					workloads: [
						{
							app: "example",
							worktree: { directory: "/workspace", main: true },
							state: "unknown",
						},
					],
					truncated: false,
				},
			});
		await watch.refresh();
		expect(view).toMatchObject({
			inventory: { groups: [], unknown: true },
			issue: undefined,
			stale: true,
		});
	} finally {
		watch.dispose();
	}
});
