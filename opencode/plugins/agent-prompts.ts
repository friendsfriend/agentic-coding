import { readdirSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";

// OpenCode loads local server plugin objects without a runtime SDK import.
type AgentPrompt = {
	system?: string;
	instructions?: string | { selected: string; unselected: string };
};

type AgentEditor = {
	get(id: string): Readonly<AgentPrompt> | undefined;
	update(id: string, update: (agent: AgentPrompt) => void): void;
};

export default {
	id: "agentic-coding.agent-prompts",
	async setup(ctx: {
		agent: {
			transform(update: (editor: AgentEditor) => void): Promise<unknown>;
		};
	}) {
		// Resolve the installed symlink first; don't change user-owned agents in
		// the adjacent global config directory.
		const agents = resolve(
			dirname(realpathSync(new URL(import.meta.url))),
			"../agent",
		);
		const ids = readdirSync(agents)
			.filter((file) => file.endsWith(".md"))
			.map((file) => file.slice(0, -3));
		await ctx.agent.transform((editor) => {
			for (const id of ids) {
				const current = editor.get(id);
				const instructions = current?.system;
				if (!instructions?.trim() || current?.instructions !== undefined)
					continue;
				editor.update(id, (agent) => {
					agent.instructions = instructions;
					delete agent.system;
				});
			}
		});
	},
};
