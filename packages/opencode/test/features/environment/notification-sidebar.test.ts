import { expect, test } from "bun:test";
import { readNoticeDetails } from "../../../src/features/environment/views/notification-details.ts";

import {
	type NotificationView,
	watchNotifications,
} from "../../../src/features/environment/views/notification-sidebar.ts";

test("manual refresh reconnects a missing checkout but not a terminal refusal", async () => {
	const paused = Promise.withResolvers<void>();
	const denied = Promise.withResolvers<void>();
	const restored = Promise.withResolvers<void>();
	const end = Promise.withResolvers<"workspace-missing" | undefined>();
	let attempts = 0;
	let snapshots = 0;
	const watch = watchNotifications({
		workspace: "/worktree",
		api: {
			list: async () => [],
			async invoke() {
				snapshots += 1;
				return { rows: [], overflow: false };
			},
		},
		events: {
			async subscribe(signal, emit) {
				attempts += 1;
				if (attempts === 1) return "workspace-missing";
				emit({ type: "ready" });
				signal.addEventListener("abort", () => end.resolve(), { once: true });
				return end.promise;
			},
		},
		show(view) {
			if (view.offline && attempts === 1) paused.resolve();
			if (!view.offline && view.retained) restored.resolve();
			if (view.offline && attempts === 2) denied.resolve();
		},
	});
	try {
		await paused.promise;
		await watch.refresh();
		await restored.promise;
		expect(attempts).toBe(2);
		end.resolve();
		await denied.promise;
		const before = snapshots;
		await watch.refresh();
		expect(snapshots).toBeGreaterThan(before);
		expect(attempts).toBe(2);
	} finally {
		watch.dispose();
	}
});

test("an acknowledgment with a failed snapshot stays non-actionable until manual reconciliation", async () => {
	const loaded = Promise.withResolvers<void>();
	const failed = Promise.withResolvers<void>();
	let calls = 0;
	let writes = 0;
	let view: NotificationView | undefined;
	const row = {
		id: "error",
		app: "worker",
		outcome: "failed",
		acknowledgeable: true,
		details: "expired",
	};
	const watch = watchNotifications({
		workspace: "/worktree",
		api: {
			list: async () => [],
			async invoke(name) {
				if (name === "env_acknowledge_notification") {
					writes += 1;
					throw new Error("Acknowledgment response lost");
				}
				calls += 1;
				if (calls === 2) throw new Error("Snapshot offline");
				return { rows: calls === 1 ? [row] : [], overflow: false };
			},
		},
		events: {
			subscribe: async (signal, emit) => {
				emit({ type: "ready" });
				return new Promise((resolve) =>
					signal.addEventListener("abort", () => resolve(undefined), {
						once: true,
					}),
				);
			},
		},
		show(next) {
			view = next;
			if (next.failed) failed.resolve();
			else if (next.retained) loaded.resolve();
		},
	});
	try {
		await loaded.promise;
		await expect(watch.acknowledge(row.id)).rejects.toThrow(
			"Acknowledgment response lost",
		);
		await failed.promise;
		expect(view?.retained?.rows[0]?.acknowledgeable).toBe(false);
		expect(view?.observation).toBeUndefined();
		await watch.acknowledge(row.id);
		expect(writes).toBe(1);
		await watch.refresh();
		expect(view?.retained?.rows).toEqual([]);
		expect(view?.failed).toBe(false);
		expect(typeof view?.observation).toBe("symbol");
	} finally {
		watch.dispose();
	}
});

test("notification actions require a snapshot accepted on the current connection", async () => {
	type Events = Parameters<typeof watchNotifications>[0]["events"];
	let emit: Parameters<Events["subscribe"]>[1] | undefined;
	let disconnect: (() => void) | undefined;
	let actionable = false;
	let observation: symbol | undefined;
	let activated = Promise.withResolvers<void>();
	let read = Promise.withResolvers<Record<string, unknown>>();
	const result = {
		rows: [
			{
				id: "failure",
				app: "worker",
				outcome: "failed",
				acknowledgeable: true,
				details: "expired",
			},
		],
		overflow: false,
	};
	const watch = watchNotifications({
		workspace: "/worktree",
		api: { list: async () => [], invoke: () => read.promise },
		events: {
			async subscribe(signal, onEvent, lost) {
				emit = onEvent;
				disconnect = lost;
				emit({ type: "ready" });
				return new Promise((resolve) =>
					signal.addEventListener("abort", () => resolve(undefined), {
						once: true,
					}),
				);
			},
		},
		show(view) {
			actionable = view.retained?.rows[0]?.acknowledgeable === true;
			observation = view.observation;
			if (actionable) activated.resolve();
		},
	});
	try {
		read.resolve(result);
		await activated.promise;
		const initialObservation = observation;
		expect(typeof initialObservation).toBe("symbol");
		read = Promise.withResolvers();
		emit?.({ type: "changed" });
		// Keep the previous observation while refreshing so action buttons do not flicker.
		expect(actionable).toBe(true);
		expect(observation).toBe(initialObservation);
		disconnect?.();
		const stale = read;
		read = Promise.withResolvers();
		activated = Promise.withResolvers();
		emit?.({ type: "ready" });
		expect(actionable).toBe(false);
		stale.resolve(result);
		await stale.promise;
		expect(actionable).toBe(false);
		expect(observation).toBeUndefined();
		read.resolve(result);
		await activated.promise;
		expect(actionable).toBe(true);
		expect(typeof observation).toBe("symbol");
		expect(observation).not.toBe(initialObservation);
		disconnect?.();
		expect(actionable).toBe(false);
		expect(observation).toBeUndefined();
	} finally {
		watch.dispose();
	}
});

test("notification watcher reconciles concurrent invalidation, expiry and workspace departure without replay", async () => {
	type WatchInput = Parameters<typeof watchNotifications>[0];
	type Handler = Parameters<WatchInput["events"]["subscribe"]>[1];
	let emit: Handler | undefined;
	let disconnect: (() => void) | undefined;
	const reads: ReturnType<typeof Promise.withResolvers<unknown>>[] = [];
	const requested = Promise.withResolvers<void>();
	const shown = Promise.withResolvers<void>();
	const views: NotificationView[] = [];
	let now = 100;
	const watch = watchNotifications({
		workspace: "/current-worktree",
		now: () => now,
		api: {
			list: async () => [],
			invoke: async () => {
				const pending = Promise.withResolvers<unknown>();
				reads.push(pending);
				if (reads.length === 2) requested.resolve();
				return pending.promise as Promise<Record<string, unknown>>;
			},
		},
		events: {
			subscribe: (signal, handler, lost) => {
				emit = handler;
				disconnect = lost;
				return new Promise((resolve) =>
					signal.addEventListener("abort", () => resolve(undefined), {
						once: true,
					}),
				);
			},
		},
		show: (view) => {
			views.push(view);
			if (view.retained?.overflow) shown.resolve();
		},
	});
	try {
		emit?.({ type: "ready" });
		emit?.({ type: "changed" });
		const success = {
			id: "live",
			app: "worker",
			outcome: "completed",
			expiresAt: now + 10_000,
		} as const;
		emit?.({ type: "live", notice: success });
		expect(views.at(-1)?.live).toEqual([success]);
		reads[0]?.resolve({ rows: [], overflow: false });
		await requested.promise;
		expect(views.some((view) => view.retained)).toBe(false);
		reads[1]?.resolve({ rows: [], overflow: true });
		await shown.promise;
		disconnect?.();
		emit?.({ type: "live", notice: { ...success, id: "missed" } });
		expect(views.at(-1)?.live).toEqual([success]);
		now = success.expiresAt;
		emit?.({ type: "ready" });
		disconnect?.();
		expect(views.at(-1)?.live).toEqual([]);
		const count = views.length;
		watch.dispose();
		reads[2]?.resolve({ rows: [], overflow: false });
		emit?.({ type: "live", notice: { ...success, expiresAt: now + 100 } });
		await Promise.resolve();
		expect(views).toHaveLength(count);
	} finally {
		watch.dispose();
	}
});

test("operation details do one authorized receipt read and discard unavailable or late results", async () => {
	const id = crypto.randomUUID();
	const row = {
		id: "notification",
		app: "worker",
		outcome: "failed",
		operationId: id,
		acknowledgeable: true,
		details: "available",
	} as const;
	const receipt = { id, state: "completed", result: '{"status":"failed"}' };
	const calls: unknown[] = [];
	const api = (read: () => Promise<Record<string, unknown>>) => ({
		async invoke(name: string, input: unknown) {
			calls.push([name, input]);
			return read();
		},
	});
	const accessible = api(async () => receipt);
	const { signal } = new AbortController();
	for (const details of ["private", "expired"] as const)
		expect(
			await readNoticeDetails(accessible, { ...row, details }, signal),
		).toBeUndefined();
	expect(await readNoticeDetails(accessible, row, signal)).toMatchObject({
		operation: receipt,
	});
	expect(calls).toEqual([["env_operation", { operationId: id }]]);
	expect(
		await readNoticeDetails(
			api(async () => ({ ...receipt, id: crypto.randomUUID() })),
			row,
			signal,
		),
	).toBeUndefined();
	expect(
		await readNoticeDetails(
			api(async () => {
				throw new Error("private refusal");
			}),
			row,
			signal,
		),
	).toBeUndefined();
	const deferred = Promise.withResolvers<typeof receipt>();
	const close = new AbortController();
	const pending = readNoticeDetails(
		api(() => deferred.promise),
		row,
		close.signal,
	);
	close.abort();
	deferred.resolve(receipt);
	expect(await pending).toBeUndefined();
	expect(calls).toHaveLength(4);
});
