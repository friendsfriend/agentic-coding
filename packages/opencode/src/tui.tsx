/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui";
import {
	type Cleanup,
	createCleanupChain,
	defaultDeveloperReview,
	defaultEnvironmentMcp,
	withOptions,
} from "./core/cleanup.ts";
import { ensureEnvironmentRuntime, runtimeDiagnostic } from "./core/runtime.ts";
import agentTree from "./features/agent-tree/tui.tsx";
import developerReview from "./features/developer-review/tui.tsx";
import { EnvironmentPlugin as environmentTui } from "./features/environment/tui.tsx";
import events from "./features/events/tui.tsx";
import vim from "./features/vim/tui.tsx";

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
