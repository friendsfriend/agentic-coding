/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import environmentTui from "../../../environment-mcp/opencode-plugin/tui.tsx";
import agentTree from "../../../opencode/plugin/agent-tree/src/tui.tsx";
import developerReview from "../../../opencode/plugin/developer-review/src/tui.tsx";
import events from "../../../opencode/plugin/events/src/tui.tsx";
import vim from "../../../opencode/plugin/vim/src/tui.tsx";
import {
	type Cleanup,
	createCleanupChain,
	defaultDeveloperReview,
	defaultEnvironmentMcp,
	withOptions,
} from "./cleanup.ts";
import { ensureEnvironmentRuntime, runtimeDiagnostic } from "./runtime.ts";

async function composeSetup(
	setup: (context: never) => unknown,
	context: unknown,
	cleanups: Cleanup[],
) {
	const cleanup = await setup(context as never);
	if (typeof cleanup === "function") cleanups.push(cleanup as Cleanup);
}

export default Plugin.define({
	id: "agentic-coding",
	async setup(context) {
		const cleanups: Cleanup[] = [];
		const cleanupChain = createCleanupChain(cleanups);
		let disposed = false;
		async function disposeAll() {
			if (disposed) return;
			disposed = true;
			await cleanupChain();
		}

		try {
			await composeSetup(agentTree.setup, context, cleanups);
			await composeSetup(events.setup, context, cleanups);
			await composeSetup(vim.setup, context, cleanups);

			if (defaultEnvironmentMcp(context.options)) {
				let environmentOptions = context.options;
				try {
					const runtime = await ensureEnvironmentRuntime(context.options);
					environmentOptions = {
						...context.options,
						url: runtime.url,
						tokenFile: runtime.tokenFile,
						server: runtime.server,
					};
				} catch (error) {
					console.warn(
						`[agentic-coding] Environment MCP runtime unavailable: ${runtimeDiagnostic(error)}`,
					);
				}
				const environmentContext =
					environmentOptions === context.options
						? context
						: withOptions(context, environmentOptions);
				await composeSetup(
					environmentTui.setup as (context: never) => unknown,
					environmentContext,
					cleanups,
				);
			}

			if (defaultDeveloperReview(context.options))
				await composeSetup(developerReview.setup, context, cleanups);
		} catch (error) {
			await disposeAll().catch(() => {});
			throw error;
		}

		return disposeAll;
	},
});
