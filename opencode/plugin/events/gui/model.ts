export interface WatchRecord {
	readonly sessionID?: string;
	readonly name?: string;
	readonly status?: string;
	readonly trigger?: {
		readonly type?: string;
		readonly server?: string;
		readonly event?: string;
	};
}

export interface WatchRow {
	readonly owner: string;
	readonly name: string;
	readonly status: "active" | "paused";
	readonly server: string;
	readonly event: string;
}

export type WatchState =
	| { readonly kind: "idle" | "loading" | "unavailable" | "failed" }
	| { readonly kind: "ready"; readonly rows: readonly WatchRow[] };

export function watchLabel(value: string): string {
	const clean = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").trim();
	const chars = Array.from(clean);
	return (chars.length > 64 ? `${chars.slice(0, 63).join("")}…` : clean) || "—";
}

export function extractWatchRecords(payload: unknown): readonly WatchRecord[] {
	if (Array.isArray(payload)) return payload as WatchRecord[];
	if (payload && typeof payload === "object" && "data" in payload) {
		const data = (payload as { data?: unknown }).data;
		if (Array.isArray(data)) return data as WatchRecord[];
	}
	return [];
}

export function ownedWatches(
	owner: string,
	records: readonly WatchRecord[],
): WatchRow[] {
	const rows: WatchRow[] = [];
	for (const record of records) {
		if (!record || typeof record !== "object") continue;
		const { sessionID, name, status, trigger } = record;
		if (
			sessionID !== owner ||
			typeof name !== "string" ||
			(status !== "active" && status !== "paused") ||
			!trigger ||
			trigger.type !== "event" ||
			typeof trigger.server !== "string" ||
			typeof trigger.event !== "string"
		) {
			continue;
		}
		rows.push({
			owner,
			name: watchLabel(name),
			status,
			server: watchLabel(trigger.server),
			event: watchLabel(trigger.event),
		});
	}
	return rows;
}
