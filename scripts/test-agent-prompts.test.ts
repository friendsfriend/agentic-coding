import { expect, test } from "bun:test";
import plugin from "../opencode/plugins/agent-prompts.ts";

type Setup = Parameters<typeof plugin.setup>[0];
type Editor = Parameters<Parameters<Setup["agent"]["transform"]>[0]>[0];
type Agent = Parameters<Parameters<Editor["update"]>[1]>[0];

test("shipped agents keep the native prompt and retain their instructions", async () => {
	const agents = new Map<string, Agent>([
		["orchestrator", { system: "Own the work." }],
		["reviewer", { system: "Review only." }],
		["explore", { system: "Native exploration." }],
		["personal", { system: "Personal replacement." }],
		[
			"local-workflow",
			{ system: "Custom base.", instructions: "Custom addition." },
		],
	]);
	await plugin.setup({
		agent: {
			async transform(transform) {
				transform({
					get: (id) => agents.get(id),
					update(id, update) {
						const agent = agents.get(id);
						if (!agent) throw new Error(`Unexpected agent creation: ${id}`);
						update(agent);
					},
				});
			},
		},
	});
	expect(agents.get("orchestrator")).toEqual({ instructions: "Own the work." });
	expect(agents.get("reviewer")).toEqual({
		instructions: "Review only.",
	});
	expect(agents.get("explore")).toEqual({ system: "Native exploration." });
	expect(agents.get("personal")).toEqual({ system: "Personal replacement." });
	expect(agents.get("local-workflow")).toEqual({
		system: "Custom base.",
		instructions: "Custom addition.",
	});
});
