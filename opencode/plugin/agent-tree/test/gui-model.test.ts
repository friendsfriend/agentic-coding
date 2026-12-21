import { describe, expect, test } from "bun:test";
import {
	buildAgentTree,
	classifyState,
	formatAge,
	formatCost,
	type SessionSummary,
} from "../gui/model";

const base = (
	overrides: Partial<SessionSummary> & { id: string },
): SessionSummary => ({
	serverId: "local",
	title: overrides.id,
	busy: false,
	cost: 0,
	...overrides,
});

describe("agent-tree gui model", () => {
	test("walks up to root, orders siblings by creation, and keeps active ancestor chain", () => {
		const sessions: SessionSummary[] = [
			base({ id: "root", title: "Root", created: 1 }),
			base({
				id: "idle-child",
				parentId: "root",
				title: "Idle",
				created: 2,
			}),
			base({
				id: "busy-child",
				parentId: "root",
				title: "Worker",
				busy: true,
				created: 3,
			}),
			base({
				id: "grandchild",
				parentId: "busy-child",
				title: "Sub",
				status: "waiting-permission",
				created: 4,
			}),
			base({ id: "unrelated", title: "Other", created: 5 }),
		];

		const all = buildAgentTree(sessions, "grandchild", "all");
		expect(all.map((n) => [n.session.id, n.depth, n.isCurrent])).toEqual([
			["root", 0, false],
			["idle-child", 1, false],
			["busy-child", 1, false],
			["grandchild", 2, true],
		]);

		const active = buildAgentTree(sessions, "root", "active");
		expect(active.map((n) => n.session.id)).toEqual([
			"root",
			"busy-child",
			"grandchild",
		]);
		expect(classifyState(sessions[3])).toBe("attention");
		expect(formatCost(0.0025)).toBe("$0.0025");
		expect(formatCost(1.5)).toBe("$1.50");
		expect(formatAge(1000, 126_000)).toBe("2m");
	});
});
