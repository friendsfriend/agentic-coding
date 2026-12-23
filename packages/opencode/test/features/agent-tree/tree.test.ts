import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import {
	type AgentSession,
	agentTree,
	filterAgents,
	metricScrollListener,
	moveSelection,
	scrollOffset,
	stateGlyph,
	visibleMetricIDs,
} from "../../../src/features/agent-tree/model.ts";

const sessions: AgentSession[] = [
	{
		id: "main",
		agent: "build",
		title: "Build the agent tree",
		time: { created: 0 },
	},
	{
		id: "research",
		parentID: "main",
		agent: "explore",
		title: "Child session - 2026-12-09T00:00:00.000Z",
		time: { created: 1 },
	},
	{ id: "implement", parentID: "main", agent: "general", time: { created: 2 } },
	{
		id: "review",
		parentID: "implement",
		agent: "reviewer",
		title: "Check\n the change",
		outcome: "succeeded",
		time: { created: 3 },
	},
	{ id: "other-session", agent: "build", time: { created: 4 } },
];

describe("agent tree", () => {
	test("a running descendant retains every finished ancestor but not finished sibling branches", () => {
		const family: AgentSession[] = [
			{ id: "root", outcome: "failed", time: { created: 0 } },
			{
				id: "parent",
				parentID: "root",
				outcome: "succeeded",
				time: { created: 1 },
			},
			{
				id: "middle",
				parentID: "parent",
				outcome: "interrupted",
				time: { created: 2 },
			},
			{ id: "worker", parentID: "middle", time: { created: 3 } },
			{
				id: "finished-sibling",
				parentID: "parent",
				outcome: "succeeded",
				time: { created: 4 },
			},
		];
		const active = filterAgents(
			agentTree(family, "root", (id) => id === "worker"),
			"active",
		);
		expect(active.map(({ id, depth, status }) => [id, depth, status])).toEqual([
			["root", 0, "failed"],
			["parent", 1, "completed"],
			["middle", 2, "interrupted"],
			["worker", 3, "working"],
		]);
		const finished = family.map((session) =>
			session.id === "worker"
				? { ...session, outcome: "succeeded" as const }
				: session,
		);
		expect(
			filterAgents(
				agentTree(finished, "root", () => false),
				"active",
			),
		).toEqual([]);
	});
	test("Active keeps active agents and their parents; All retains every agent", () => {
		const family = sessions.map((session) =>
			session.id === "implement"
				? { ...session, outcome: "succeeded" as const }
				: session,
		);
		const rows = agentTree(
			family,
			"main",
			(id) => id === "research",
			(id) => id === "review",
		);
		const active = filterAgents(rows, "active");
		expect(active.map(({ id, depth, status }) => [id, depth, status])).toEqual([
			["main", 0, "idle"],
			["research", 1, "working"],
			["implement", 1, "completed"],
			["review", 2, "attention"],
		]);
		expect(filterAgents(rows, "all").map((row) => row.id)).toEqual([
			"main",
			"research",
			"implement",
			"review",
		]);
		const resolved = agentTree(family, "main", () => false);
		expect(filterAgents(resolved, "active").map((row) => row.id)).toEqual([
			"main",
			"research",
		]);
		expect(
			filterAgents(
				agentTree(family, "main", (id) => id === "review"),
				"active",
			).at(-1)?.status,
		).toBe("working");
		expect(moveSelection(active, "implement", 1)).toBe("review");
		expect(
			filterAgents(
				rows.filter((row) => row.status === "completed"),
				"active",
			),
		).toEqual([]);
	});
	test("selection reaches hidden agents, stays visible, and stops at each end", () => {
		const rows = agentTree(sessions, "main", () => false);
		let selected = "main";
		let top = 0;
		for (let step = 0; step < rows.length; step++) {
			selected = moveSelection(rows, selected, 1) ?? "";
			const index = rows.findIndex((row) => row.id === selected);
			top = scrollOffset(rows.length, 3, top, index);
			expect(index * 2 >= top && index * 2 + 2 <= top + 3).toBe(true);
		}
		expect(selected).toBe("review");
		expect(moveSelection(rows, selected, -1)).toBe("implement");
		expect(moveSelection(rows, "main", -1)).toBe("main");
		expect(moveSelection([], selected, 1)).toBeUndefined();
	});
	test("shows the session family in nested order, with honest lifecycle statuses", () => {
		const working = new Set(["research", "implement"]);
		const rows = agentTree(sessions, "main", (id) => working.has(id));
		expect(rows.map(({ id, depth, status }) => [id, depth, status])).toEqual([
			["main", 0, "idle"],
			["research", 1, "working"],
			["implement", 1, "working"],
			["review", 2, "completed"],
		]);
		expect(rows.map(({ label }) => label)).toEqual([
			"build",
			"explore",
			"general",
			"Check the change · reviewer",
		]);
		expect(rows.map((row) => stateGlyph(row.status, "⠋"))).toEqual([
			"○",
			"⠋",
			"⠋",
			"✓",
		]);
		working.add("review");
		expect(agentTree(sessions, "main", (id) => working.has(id))[3].status).toBe(
			"working",
		);
		const failed = sessions.map((session) =>
			session.id === "review"
				? { ...session, outcome: "failed" as const }
				: session,
		);
		expect(agentTree(failed, "main", () => false)[3].status).toBe("failed");
		expect(
			agentTree(sessions, "other-session", () => false).map((row) => row.id),
		).toEqual(["other-session"]);
	});

	test("scrolling reaches the full tree and clamps when filtering or resizing", () => {
		expect(scrollOffset(20, 6, 14)).toBe(14);
		expect(scrollOffset(20, 6, 0, 19)).toBe(34);
		expect(scrollOffset(20, 6, 14, 0)).toBe(0);
		expect(scrollOffset(3, 3, 14)).toBe(3);
		expect(scrollOffset(20, 10, 34)).toBe(30);
		const ids = ["root", "worker", "reviewer"];
		expect(visibleMetricIDs(ids, 1, 3)).toEqual(["root", "worker"]);
		expect(visibleMetricIDs(ids, 2, 3)).toEqual(["worker"]);
	});

	test("the OpenTUI scrollbar payload moves the visible metrics window until detached", () => {
		const bar = new EventEmitter();
		const ids = ["root", "worker", "reviewer"];
		let shown = visibleMetricIDs(ids, 0, 2);
		const listener = metricScrollListener((offset) => {
			shown = visibleMetricIDs(ids, offset, 2);
		});
		bar.on("change", listener);
		bar.emit("change", { position: 2 });
		expect(shown).toEqual(["worker"]);
		bar.off("change", listener);
		bar.emit("change", { position: 4 });
		expect(shown).toEqual(["worker"]);
	});

	test("handles unavailable session data and cyclic hierarchy without leaking unrelated sessions", () => {
		expect(agentTree(sessions, "missing", () => false)).toEqual([]);
		const cyclic = sessions.map((session) =>
			session.id === "main" ? { ...session, parentID: "review" } : session,
		);
		expect(agentTree(cyclic, "main", () => false).map((row) => row.id)).toEqual(
			["main", "research", "implement", "review"],
		);
	});
});
