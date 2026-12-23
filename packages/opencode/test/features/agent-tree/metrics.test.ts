import { expect, test } from "bun:test";
import type { OpenCodeEvent } from "@opencode/client";
import {
	describeModel,
	durationLabel,
	observeRunning,
	observeStep,
	reconnectScope,
} from "../../../src/features/agent-tree/metrics.ts";

const ref = { providerID: "provider", id: "model" };
const id = { sessionID: "session", assistantMessageID: "assistant" };
const boundary = (seq: number, created: number) => ({
	id: `event-${seq}`,
	created,
	durable: { aggregateID: id.sessionID, seq, version: 1 as const },
});
const reconnected: OpenCodeEvent = {
	type: "server.connected",
	id: "connection",
	data: { stream: "replacement" },
};

const stream = [
	{
		...boundary(20, 200),
		type: "session.step.started",
		data: { ...id, agent: "build", model: ref, started: 150 },
	},
	{ ...boundary(21, 250), type: "session.step.first-token", data: id },
	{
		...boundary(22, 250),
		type: "session.text.started",
		data: { ...id, ordinal: 0 },
	},
	{ ...boundary(23, 1250), type: "session.step.streamed", data: id },
	{
		...boundary(24, 9250),
		type: "session.step.ended",
		data: {
			...id,
			finish: "stop",
			tokens: {
				input: 100,
				output: 20,
				reasoning: 10,
				cache: { read: 0, write: 0 },
			},
			cost: 0,
		},
	},
] satisfies OpenCodeEvent[];

test("observed time stops while idle and does not backfill before mount", () => {
	expect(durationLabel({}, 99_000)).toBe("—");
	const first = observeRunning({}, true, 10_000);
	expect(durationLabel(first, 12_000)).toBe("2s");
	const stopped = observeRunning(first, false, 13_000);
	expect(durationLabel(stopped, 19_000)).toBe("3s");
	const resumed = observeRunning(stopped, true, 20_000);
	expect(durationLabel(resumed, 22_000)).toBe("5s");
	const gap = observeStep(resumed, reconnected);
	expect(durationLabel(gap, 35_000)).toBe("3s");
	expect(durationLabel(observeRunning(gap, true, 36_000), 38_000)).toBe("5s");
});

test("only a contiguous text stream produces a model-associated latest rate", () => {
	const label = (events: OpenCodeEvent[]) =>
		describeModel(events.reduce(observeStep, {}), ref, undefined);
	expect(label(stream)).toEqual({ rate: "20.0", name: "model" });
	expect(
		label([
			...stream,
			{
				...boundary(25, 9300),
				type: "session.model.selected",
				data: { sessionID: id.sessionID, model: { ...ref, variant: "other" } },
			},
		]),
	).toEqual({ rate: "—", name: "model#other" });
	const hosted: OpenCodeEvent = {
		...boundary(23, 800),
		type: "session.tool.called",
		data: { ...id, id: "hosted", input: {}, executed: true },
	};
	const withTool = [
		...stream.slice(0, 3),
		hosted,
		...stream.slice(3).map((event, index) => ({
			...event,
			...boundary(24 + index, event.created),
		})),
	];
	for (const ineligible of [
		stream.slice(1),
		stream.filter((_, index) => index !== 2),
		withTool,
		[...stream.slice(0, 3), reconnected, ...stream.slice(3)],
	]) {
		expect(label(ineligible).rate).toBe("—");
	}
});

test("a selection made during preparation returns after the captured model settles", () => {
	const selected = {
		providerID: "provider",
		id: "selected-model-with-a-long-name",
	};
	const event: OpenCodeEvent = {
		// A was captured before this event, but its attempt dispatch is at 150.
		...boundary(19, 125),
		type: "session.model.selected",
		data: { sessionID: id.sessionID, model: selected },
	};
	const active = [event, ...stream.slice(0, 3)].reduce(observeStep, {});
	expect(describeModel(active, ref, undefined)).toEqual({
		rate: "—",
		name: ref.id,
	});
	const ended = stream.slice(3).reduce(observeStep, active);
	expect(
		describeModel(observeRunning(ended, false, 9500), undefined, undefined),
	).toEqual({ rate: "—", name: selected.id });
	const next = stream
		.map((entry, index) => {
			const timed = {
				...entry,
				...boundary(25 + index, 10_000 + entry.created),
			};
			return timed.type === "session.step.started"
				? {
						...timed,
						data: { ...timed.data, model: selected, started: 10_150 },
					}
				: timed;
		})
		.reduce(observeStep, ended);
	expect(describeModel(next, ref, undefined)).toEqual({
		rate: "20.0",
		name: selected.id,
	});
});

test("host-resolved model keeps its sample after settlement even when configured differently", () => {
	const configured = { ...ref, id: "configured" };
	const ended = stream.reduce(observeStep, {});
	expect(describeModel(ended, configured, undefined)).toEqual({
		rate: "20.0",
		name: ref.id,
	});
});

test("a host-resolved model is shown during generation but does not replace an earlier explicit selection on settlement", () => {
	const configured = { ...ref, id: "configured" };
	const selection: OpenCodeEvent = {
		...boundary(19, 100),
		type: "session.model.selected",
		data: { sessionID: id.sessionID, model: configured },
	};
	const active = [selection, ...stream.slice(0, 3)].reduce(observeStep, {});
	expect(describeModel(active, configured, undefined)).toEqual({
		rate: "—",
		name: ref.id,
	});
	const ended = stream.slice(3).reduce(observeStep, active);
	expect(describeModel(ended, configured, undefined)).toEqual({
		rate: "—",
		name: configured.id,
	});
});

test("reconnect snapshot cannot start timing a child that joins after its terminal event", () => {
	const family = new Set(["root", "departed", "finished"]);
	const request = reconnectScope(family);
	const root = observeStep(observeRunning({}, true, 1_000), reconnected);
	// A departure and a terminal lifecycle event make these original slots ineligible.
	family.delete("departed");
	request.retain(family);
	request.observeLifecycle("finished");
	// The child's terminal event arrived before it joined, so it was never in scope.
	request.observeLifecycle("child");
	family.add("child");
	family.add("departed");
	const snapshot = { root: {}, departed: {}, finished: {}, child: {} };
	const updates = new Map(request.statuses(family, snapshot));
	expect([...updates]).toEqual([["root", true]]);
	const recovered = observeRunning(root, updates.get("root") === true, 10_000);
	expect(durationLabel(recovered, 12_000)).toBe("2s");
});
