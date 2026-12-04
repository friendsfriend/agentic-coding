import { expect, test } from "bun:test";
import type { createEnvironmentEvents } from "../src/client.ts";
import {
	watchWorkloads,
	workloadPushIndicator,
} from "../src/environments/workload-sidebar.ts";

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
	const updated = Promise.withResolvers<void>();
	let receive:
		| Parameters<ReturnType<typeof createEnvironmentEvents>["subscribe"]>[1]
		| undefined;
	let disconnect: (() => void) | undefined;
	const current = {
		workloads: [
			{ app: "other-session", state: "running" },
			{ app: "ended", state: "exited" },
			{ app: "unverified", state: "unknown" },
		],
		truncated: false,
	};
	const api = {
		async list() {
			return [];
		},
		async invoke(_name: string, input: unknown) {
			const workspace = (input as { workspace: string }).workspace;
			requests.push(workspace);
			return workspace === "/old" ? old.promise : current;
		},
	};
	const views: Parameters<Parameters<typeof watchWorkloads>[0]["show"]>[0][] =
		[];
	const previous = watchWorkloads({
		api,
		workspace: "/old",
		show: (state) => views.push(state),
	});
	void previous.refresh();
	previous.dispose();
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
			if (state.inventory && !state.stale) updated.resolve();
		},
	});
	try {
		disconnect?.();
		expect(requests).toEqual(["/old"]);
		old.resolve({
			workloads: [{ app: "wrong-workspace", state: "running" }],
			truncated: false,
		});
		receive?.({ type: "snapshot", seq: 1, at: 1 });
		await updated.promise;
		expect(
			views.flatMap(
				(view) => view.inventory?.rows.map((row) => row.name) ?? [],
			),
		).toEqual(["other-session"]);
		expect(views.at(-1)).toMatchObject({
			inventory: { unknown: true },
			stale: false,
		});
		disconnect?.();
		expect(views.at(-1)).toMatchObject({
			inventory: { rows: [{ status: "Running" }] },
			stale: true,
		});
		await active.refresh();
		expect(requests).toEqual(["/old", "/new", "/new"]);
	} finally {
		active.dispose();
	}
});
