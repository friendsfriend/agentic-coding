import {
	notificationLimit,
	notificationSnapshotSchema,
	type WorkspaceNotice,
} from "../../../../../../environment-mcp/src/domain/workspace-notification.ts";
import type { UiCapabilityApi } from "../../../../../../environment-mcp/src/ui/capability-api.ts";
import type { createNotificationEvents } from "../client.ts";

type Snapshot = ReturnType<typeof notificationSnapshotSchema.parse>;
export type NotificationView = {
	retained?: Snapshot;
	live: WorkspaceNotice[];
	liveOverflow: boolean;
	offline: boolean;
	failed: boolean;
	observation?: symbol;
};

export function watchNotifications(input: {
	workspace: string;
	api: UiCapabilityApi;
	events: ReturnType<typeof createNotificationEvents>;
	show(view: NotificationView): void;
	now?: () => number;
}) {
	const abort = new AbortController();
	const { signal } = abort;
	const now = input.now ?? Date.now;
	let retained: Snapshot | undefined;
	let live: WorkspaceNotice[] = [];
	let liveOverflowUntil = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let offline = true;
	let failed = false;
	let dirty = false;
	let reading = false;
	let generation = 0;
	let observation: symbol | undefined;
	const acknowledging = new Set<string>();
	const awaitingSnapshot = new Set<string>();
	const canAcknowledge = (id: string) =>
		!offline &&
		observation !== undefined &&
		!failed &&
		!acknowledging.has(id) &&
		!awaitingSnapshot.has(id) &&
		Boolean(retained?.rows.some((row) => row.id === id && row.acknowledgeable));
	const show = () => {
		if (signal.aborted) return;
		clearTimeout(timer);
		const time = now();
		live = live.filter((row) => (row.expiresAt ?? 0) > time);
		const liveOverflow = liveOverflowUntil > time;
		const nextExpiry = Math.min(
			...live.map((row) => row.expiresAt ?? time),
			liveOverflow ? liveOverflowUntil : Infinity,
		);
		if (Number.isFinite(nextExpiry))
			timer = setTimeout(show, nextExpiry - time);
		input.show({
			retained: retained && {
				...retained,
				rows: retained.rows.map((row) => ({
					...row,
					acknowledgeable: canAcknowledge(row.id),
				})),
			},
			live,
			liveOverflow,
			offline,
			failed,
			observation,
		});
	};
	async function refresh() {
		if (signal.aborted) return;
		dirty = true;
		if (reading) return;
		reading = true;
		try {
			while (dirty && !signal.aborted) {
				dirty = false;
				const requested = generation;
				try {
					const value = notificationSnapshotSchema.parse(
						await input.api.invoke(
							"env_notifications",
							{ workspace: input.workspace },
							{ signal },
						),
					);
					if (!dirty && !signal.aborted && requested === generation) {
						retained = value;
						observation = offline ? undefined : Symbol();
						awaitingSnapshot.clear();
						failed = false;
					}
				} catch {
					if (!dirty && !signal.aborted && requested === generation) {
						observation = undefined;
						failed = true;
					}
				}
			}
		} finally {
			reading = false;
			show();
		}
	}
	const disconnect = () => {
		offline = true;
		observation = undefined;
		generation += 1;
		show();
	};
	let recoverable = false;
	const connect = () => {
		recoverable = false;
		void input.events
			.subscribe(
				signal,
				(event) => {
					if (signal.aborted) return;
					if (event.type === "ready") {
						offline = false;
						void refresh();
					}
					if (event.type === "changed") void refresh();
					if (
						event.type === "live" &&
						!offline &&
						!live.some((row) => row.id === event.notice.id)
					) {
						const time = now();
						live = live.filter((row) => (row.expiresAt ?? 0) > time);
						if ((event.notice.expiresAt ?? 0) > time) {
							if (live.length < notificationLimit)
								live = [event.notice, ...live];
							else
								liveOverflowUntil = Math.max(
									liveOverflowUntil,
									event.notice.expiresAt ?? 0,
								);
						}
						show();
					}
				},
				disconnect,
			)
			.then((result) => {
				recoverable = result === "workspace-missing";
				disconnect();
			}, disconnect);
	};
	connect();
	if (offline) void refresh();
	return {
		refresh() {
			if (recoverable && !signal.aborted) connect();
			return refresh();
		},
		async acknowledge(id: string) {
			if (signal.aborted || !canAcknowledge(id)) return;
			acknowledging.add(id);
			show();
			try {
				await input.api.invoke(
					"env_acknowledge_notification",
					{ workspace: input.workspace, id },
					{ signal },
				);
				if (retained)
					retained = {
						...retained,
						rows: retained.rows.filter((row) => row.id !== id),
					};
			} finally {
				acknowledging.delete(id);
				awaitingSnapshot.add(id);
				void refresh();
				show();
			}
		},
		dispose() {
			abort.abort();
			clearTimeout(timer);
		},
	};
}
