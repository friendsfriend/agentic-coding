import type { LocationRef, OpenCodeClient } from "@opencode/client";
import {
	type PushHealth,
	pushHealthChanged,
	pushHealthRpc,
	pushHealthSnapshot,
} from "../push-health.ts";

/** Use the public shared event stream's server.connected boundary: the typed
 * RPC event helper filters it out, so starting a snapshot alongside that
 * helper could miss a change before the subscription reaches the host. */
export function watchPushHealth(
	client:
		| Partial<Pick<OpenCodeClient, "rpc" | "event" | "location">>
		| undefined,
	location: LocationRef | undefined,
	show: (state: PushHealth | undefined) => void,
) {
	const abort = new AbortController();
	show(undefined);
	if (!client?.rpc || !client.event) return () => abort.abort();
	const rpc = client.rpc(pushHealthRpc);
	const events = client.event;
	let delay = 250;
	async function follow(signal: AbortSignal) {
		let target = location;
		let connected = false;
		let dirty = false;
		let reading = false;
		async function refresh() {
			dirty = true;
			if (reading) return;
			reading = true;
			try {
				while (dirty && !signal.aborted) {
					dirty = false;
					let state: PushHealth | undefined;
					try {
						const parsed = pushHealthSnapshot.safeParse(
							await rpc.snapshot({}, { location: target, signal }),
						);
						if (parsed.success) state = parsed.data;
					} catch {
						/* Missing or mismatched adapter is unavailable. */
					}
					if (!dirty && !signal.aborted) {
						if (state) delay = 250;
						show(state);
					}
				}
			} finally {
				reading = false;
			}
		}
		for await (const event of events.subscribe({
			types: [pushHealthChanged],
			signal,
		})) {
			if (signal.aborted) return;
			if (event.type === "server.connected") {
				if (!target) {
					const info = await client?.location?.get(undefined, { signal });
					if (info) target = { directory: info.directory };
				}
				if (signal.aborted) return;
				connected = true;
				if (target) void refresh();
			} else if (
				connected &&
				event.type === pushHealthChanged &&
				event.location.directory === target?.directory
			) {
				void refresh();
			}
		}
	}
	let attempt: AbortController | undefined;
	void (async () => {
		while (!abort.signal.aborted) {
			attempt = new AbortController();
			try {
				await follow(attempt.signal);
			} catch {
				/* Mask host transport errors. */
			} finally {
				attempt.abort();
			}
			if (abort.signal.aborted) return;
			show(undefined);
			await new Promise<void>((resolve) => {
				const finish = () => {
					clearTimeout(timer);
					abort.signal.removeEventListener("abort", finish);
					resolve();
				};
				const timer = setTimeout(finish, delay);
				abort.signal.addEventListener("abort", finish, { once: true });
				if (abort.signal.aborted) finish();
			});
			delay = Math.min(delay * 2, 10_000);
		}
	})();
	return () => {
		abort.abort();
		attempt?.abort();
	};
}
