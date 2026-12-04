/** Only the fields needed for presentation; actions and trigger arguments never enter view state. */
export interface WatchRecord {
	readonly sessionID?: string;
	readonly name: string;
	readonly status: string;
	readonly trigger: {
		readonly type: string;
		readonly server?: string;
		readonly event?: string;
	};
}

export interface WatchRow {
	owner: string;
	name: string;
	status: "active" | "paused";
	server: string;
	event: string;
}

export function watchLabel(value: string): string {
	const clean = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").trim();
	const chars = Array.from(clean);
	return (chars.length > 64 ? `${chars.slice(0, 63).join("")}…` : clean) || "—";
}

export function ownedWatches(
	owner: string,
	records: readonly WatchRecord[],
): WatchRow[] {
	return records.flatMap(({ sessionID, name, status, trigger }) => {
		if (
			sessionID !== owner ||
			trigger.type !== "event" ||
			(status !== "active" && status !== "paused") ||
			typeof trigger.server !== "string" ||
			typeof trigger.event !== "string"
		)
			return [];
		return [
			{
				owner,
				name: watchLabel(name),
				status,
				server: watchLabel(trigger.server),
				event: watchLabel(trigger.event),
			},
		];
	});
}

export type WatchSnapshot =
	| { kind: "loading" | "unavailable" | "failed" }
	| { kind: "ready"; rows: WatchRow[] };

type List = (
	owner: string,
	signal: AbortSignal,
) => Promise<readonly WatchRecord[]>;

export function watchReader(
	list: List | undefined,
	publish: (key: string, state: WatchSnapshot) => void,
) {
	let pending: AbortController | undefined;
	let disposed = false;
	return {
		async refresh(owner: string) {
			if (disposed) return;
			pending?.abort();
			if (!list) {
				publish(owner, { kind: "unavailable" });
				return;
			}
			const request = new AbortController();
			pending = request;
			publish(owner, { kind: "loading" });
			try {
				const records = await list(owner, request.signal);
				if (!request.signal.aborted)
					publish(owner, { kind: "ready", rows: ownedWatches(owner, records) });
			} catch {
				if (!request.signal.aborted) {
					request.abort();
					publish(owner, { kind: "failed" });
				}
			} finally {
				if (pending === request) pending = undefined;
			}
		},
		dispose() {
			disposed = true;
			pending?.abort();
		},
	};
}
