import { expect, test } from "bun:test";
import {
	ownedWatches,
	type WatchRecord,
	type WatchSnapshot,
	watchReader,
} from "../src/event-watch-snapshot";

const event = {
	type: "event",
	server: "environment",
	event: "operation.settled",
	args: { private: "never render" },
};
const watch = {
	sessionID: "root",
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
			action: { type: "prompt", to: { session: "root" } },
		},
		{
			...watch,
			name: "x".repeat(500),
			status: "paused",
			action: { type: "shell", command: "never render" },
		},
	];
	expect(ownedWatches("root", records)).toEqual([
		{
			owner: "root",
			name: "Completion watch",
			status: "active",
			server: "environment",
			event: "operation.settled",
		},
		{
			owner: "root",
			name: `${"x".repeat(63)}…`,
			status: "paused",
			server: "environment",
			event: "operation.settled",
		},
	]);
});

test("family navigation and disposal suppress late watch reads; failures are not empty snapshots", async () => {
	const old = Promise.withResolvers<readonly WatchRecord[]>();
	const closing = Promise.withResolvers<readonly WatchRecord[]>();
	let current: { key: string; state: WatchSnapshot } | undefined;
	let fail = false;
	const reader = watchReader(
		async (owner) => {
			if (fail) throw new Error("private transport details");
			if (owner === "root") return old.promise;
			if (owner === "closing") return closing.promise;
			return owner === "child" ? [{ ...watch, sessionID: "child" }] : [];
		},
		(key, state) => {
			current = { key, state };
		},
	);
	const pending = reader.refresh("old", ["root"]);
	expect(current).toEqual({ key: "old", state: { kind: "loading" } });
	await reader.refresh("new", ["new-root", "child"]);
	old.resolve([watch]);
	await pending;
	expect(current).toMatchObject({
		key: "new",
		state: { kind: "ready", rows: [{ owner: "child" }] },
	});
	fail = true;
	await reader.refresh("new", ["new-root", "child"]);
	expect(current).toEqual({ key: "new", state: { kind: "failed" } });
	fail = false;
	await reader.refresh("empty", ["empty"]);
	expect(current).toEqual({ key: "empty", state: { kind: "ready", rows: [] } });
	const last = reader.refresh("closing", ["closing"]);
	reader.dispose();
	closing.resolve([]);
	await last;
	expect(current).toEqual({ key: "closing", state: { kind: "loading" } });
});
