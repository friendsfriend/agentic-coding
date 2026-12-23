import { expect, test } from "bun:test";
import {
	ownedWatches,
	type WatchRecord,
	type WatchSnapshot,
	watchReader,
} from "../../../src/features/events/snapshot.ts";

const event = {
	type: "event",
	server: "environment",
	event: "operation.settled",
	args: { private: "never render" },
};
const watch = {
	sessionID: "open",
	name: "Completion\nwatch",
	status: "active",
	trigger: event,
	action: { type: "code", code: "never render" },
};

test("only owned registered or paused events contribute safe metadata", () => {
	const records = [
		watch,
		{ ...watch, status: "done" },
		{ ...watch, trigger: { type: "every" } },
		{
			...watch,
			sessionID: "other",
			action: { type: "prompt", to: { session: "open" } },
		},
		{
			...watch,
			name: "x".repeat(500),
			status: "paused",
			action: { type: "shell", command: "never render" },
		},
	];
	expect(ownedWatches("open", records)).toEqual([
		{
			owner: "open",
			name: "Completion watch",
			status: "active",
			server: "environment",
			event: "operation.settled",
		},
		{
			owner: "open",
			name: `${"x".repeat(63)}…`,
			status: "paused",
			server: "environment",
			event: "operation.settled",
		},
	]);
});

test("navigation reads only the open session and ignores cancelled responses", async () => {
	const old = Promise.withResolvers<readonly WatchRecord[]>();
	const next = Promise.withResolvers<readonly WatchRecord[]>();
	const closing = Promise.withResolvers<readonly WatchRecord[]>();
	const requests: { owner: string; signal: AbortSignal }[] = [];
	let current: { key: string; state: WatchSnapshot } | undefined;
	let fail = false;
	const reader = watchReader(
		async (owner, signal) => {
			requests.push({ owner, signal });
			if (fail) throw new Error("private transport details");
			if (owner === "parent") return old.promise;
			if (owner === "open") return next.promise;
			if (owner === "closing") return closing.promise;
			return [];
		},
		(key, state) => {
			current = { key, state };
		},
	);
	const pending = reader.refresh("parent");
	const opened = reader.refresh("open");
	expect(current).toEqual({ key: "open", state: { kind: "loading" } });
	expect(requests.map(({ owner }) => owner)).toEqual(["parent", "open"]);
	expect(requests[0].signal.aborted).toBe(true);
	next.resolve([
		watch,
		...["parent", "sibling", "child"].map((sessionID) => ({
			...watch,
			sessionID,
			action: { type: "prompt", to: { session: "open" } },
		})),
	]);
	await opened;
	old.resolve([{ ...watch, sessionID: "parent" }]);
	await pending;
	expect(current).toEqual({
		key: "open",
		state: { kind: "ready", rows: ownedWatches("open", [watch]) },
	});
	fail = true;
	await reader.refresh("open");
	expect(current).toEqual({ key: "open", state: { kind: "failed" } });
	fail = false;
	await reader.refresh("empty");
	expect(current).toEqual({ key: "empty", state: { kind: "ready", rows: [] } });
	const last = reader.refresh("closing");
	reader.dispose();
	closing.resolve([]);
	await last;
	expect(current).toEqual({ key: "closing", state: { kind: "loading" } });
});
