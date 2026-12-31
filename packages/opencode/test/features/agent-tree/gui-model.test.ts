import { expect, test } from "bun:test";
import {
	createGuiAgentTracker,
	type DesktopAgentSession,
	describeGuiModel,
	guiAgentRows,
	guiAgentTree,
	guiModelCatalog,
} from "../../../gui/agent-tree-model";

const family: DesktopAgentSession[] = [
	{
		id: "main",
		agent: "build",
		title: "Build the agent tree",
		created: 0,
		providerId: "provider",
		modelId: "model",
		variant: "high",
	},
	{
		id: "worker",
		parentId: "main",
		agent: "explore",
		title: "Audit config",
		created: 1,
		status: "busy",
		busy: true,
	},
	{
		id: "waiting",
		parentId: "main",
		agent: "reviewer",
		created: 2,
		status: "waiting-permission",
		busy: true,
	},
	{
		id: "failed",
		parentId: "worker",
		agent: "general",
		created: 3,
		status: "error",
	},
	{
		id: "done",
		parentId: "main",
		agent: "general",
		title: "Child session - 2026-12-09T00:00:00.000Z",
		created: 4,
		status: "idle",
	},
];

test("desktop sessions map to the routed family tree and Active/All filters", () => {
	const rows = guiAgentTree(family, "worker");
	expect(
		rows.map(({ id, depth, status, label }) => [id, depth, status, label]),
	).toEqual([
		["main", 0, "idle", "build"],
		["worker", 1, "working", "Audit config · explore"],
		["failed", 2, "failed", "general"],
		["waiting", 1, "attention", "reviewer"],
		["done", 1, "idle", "general"],
	]);
	expect(guiAgentRows(family, "worker", "active").map((row) => row.id)).toEqual(
		["main", "worker", "waiting", "done"],
	);
	expect(guiAgentRows(family, "worker", "all").map((row) => row.id)).toEqual([
		"main",
		"worker",
		"failed",
		"waiting",
		"done",
	]);
	expect(guiAgentTree(family, "missing")).toEqual([]);
});

test("model catalog names use the desktop catalog and preserve model association", () => {
	const session = family[0];
	const catalog = guiModelCatalog([
		{ providerId: "provider", modelId: "model", name: "Worker Model" },
	]);
	const model = { providerID: "provider", id: "model", variant: "high" };
	expect(
		describeGuiModel(session, { sample: { model, rate: 20 } }, catalog),
	).toEqual({ rate: "20.0", name: "Worker Model#high" });
	expect(
		describeGuiModel(session, { sample: { model, rate: 20 } }, undefined),
	).toEqual({ rate: "20.0", name: "model#high" });
	expect(
		describeGuiModel(
			session,
			{
				sample: {
					model: { providerID: "provider", id: "other" },
					rate: 20,
				},
			},
			catalog,
		),
	).toEqual({ rate: "—", name: "Worker Model#high" });
});

test("observed duration pauses while idle and excludes disconnects", () => {
	const tracker = createGuiAgentTracker();
	const idle = family.map((session) => ({
		...session,
		status: session.id === "worker" ? ("idle" as const) : session.status,
		busy: false,
	}));
	tracker.syncFamily(idle, "main", 1_000);
	expect(tracker.durationFor("worker", 1_000)).toBe("—");
	const running = idle.map((session) =>
		session.id === "worker"
			? { ...session, status: "busy" as const, busy: true }
			: session,
	);
	tracker.syncFamily(running, "main", 1_000);
	expect(tracker.anyRunning()).toBe(true);
	expect(tracker.durationFor("worker", 3_000)).toBe("2s");
	tracker.syncFamily(idle, "main", 4_000);
	expect(tracker.durationFor("worker", 9_000)).toBe("3s");
	expect(tracker.anyRunning()).toBe(false);

	tracker.syncFamily(running, "main", 10_000);
	tracker.disconnect(12_000);
	expect(tracker.durationFor("worker", 99_000)).toBe("5s");
	tracker.syncFamily(running, "main", 20_000);
	expect(tracker.durationFor("worker", 21_000)).toBe("6s");
});

test("desktop activity events drive labels until settled", () => {
	const tracker = createGuiAgentTracker();
	tracker.syncFamily(family, "main", 1_000);
	const send = (type: string, data: Record<string, unknown> = {}) =>
		tracker.handleEvent(
			{
				type,
				data: {
					sessionID: "worker",
					assistantMessageID: "answer",
					...data,
				},
			},
			2_000,
		);
	send("session.reasoning.started");
	expect(tracker.activityTextFor("worker")).toBe("thinking");
	send("session.tool.input.started", { id: "a", name: "read" });
	expect(tracker.activityTextFor("worker")).toBe("read");
	send("session.tool.called", { id: "a" });
	expect(tracker.activityTextFor("worker")).toBe("read");
	send("session.tool.success", { id: "a" });
	expect(tracker.activityTextFor("worker")).toBe("thinking");
	send("session.step.ended", { finish: "stop", tokens: { output: 0 } });
	expect(tracker.activityTextFor("worker")).toBe("");
	send("session.tool.input.started", { id: "b", name: "grep" });
	send("session.execution.started");
	expect(tracker.activityTextFor("worker")).toBe("");
});

test("only a complete observed text stream yields a model-associated rate", () => {
	const running: DesktopAgentSession[] = [
		{
			id: "main",
			agent: "build",
			created: 0,
			status: "busy",
			busy: true,
			providerId: "provider",
			modelId: "model",
		},
	];
	const model = { providerID: "provider", id: "model" };
	const label = (events: [string, Record<string, unknown>, number][]) => {
		const tracker = createGuiAgentTracker();
		tracker.syncFamily(running, "main", 1_000);
		for (const [type, data, now] of events) {
			tracker.handleEvent(
				{
					type,
					data: {
						sessionID: "main",
						assistantMessageID: "answer",
						...data,
					},
				},
				now,
			);
		}
		return describeGuiModel(running[0], tracker.metricsFor("main"), undefined);
	};
	const stream: [string, Record<string, unknown>, number][] = [
		["session.step.started", { agent: "build", model, started: 100 }, 1_100],
		["session.step.first-token", {}, 1_200],
		["session.text.started", { ordinal: 0 }, 1_200],
		["session.step.streamed", {}, 2_200],
		[
			"session.step.ended",
			{ finish: "stop", tokens: { output: 20 }, cost: 0 },
			2_300,
		],
	];
	expect(label(stream)).toEqual({ rate: "20.0", name: "model" });
	expect(
		label([
			...stream.slice(0, 3),
			[
				"session.tool.called",
				{ id: "hosted", input: {}, executed: true },
				1_500,
			],
			["session.step.streamed", {}, 2_200],
			[
				"session.step.ended",
				{ finish: "stop", tokens: { output: 20 }, cost: 0 },
				2_300,
			],
		]).rate,
	).toBe("—");
	expect(
		label([
			...stream,
			[
				"session.model.selected",
				{ model: { providerID: "provider", id: "other" } },
				2_400,
			],
		]),
	).toEqual({ rate: "—", name: "other" });
});
