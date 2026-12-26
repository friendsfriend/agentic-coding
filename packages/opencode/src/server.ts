import { Plugin } from "@opencode/plugin";
import { parseAgentMarkdown, parseSkillMarkdown } from "./core/assets.ts";
import {
	type Cleanup,
	createCleanupChain,
	defaultDesignReview,
	defaultDeveloperReview,
	defaultEnvironmentMcp,
	defaultMetrics,
	withOptions,
} from "./core/cleanup.ts";
import { embeddedAgents, embeddedSkills } from "./core/generated/assets.ts";
import { ensureEnvironmentRuntime, runtimeDiagnostic } from "./core/runtime.ts";
import designReview from "./features/design-review/server.ts";
import developerReview from "./features/developer-review/server.ts";
import environmentServer from "./features/environment/server.ts";
import metrics from "./features/metrics/server.ts";
import reviewGit from "./features/review-git/server.ts";
import worktree from "./features/worktree/server.ts";

type Logger = Pick<Console, "warn">;

function logDiagnostic(logger: Logger, message: string) {
	logger.warn(`[agentic-coding] ${message}`);
}

async function registerEmbeddedAssets(
	context: Plugin.Context,
	cleanups: Cleanup[],
) {
	const agents = await context.agent.transform((editor) => {
		for (const source of embeddedAgents) {
			const parsed = parseAgentMarkdown(source.id, source.source);
			editor.update(parsed.id, (agent) => {
				if (parsed.description) agent.description = parsed.description;
				if (parsed.mode) agent.mode = parsed.mode;
				agent.instructions = parsed.body;
				if (parsed.permissions)
					agent.permissions = parsed.permissions.map((permission) => ({
						...permission,
					}));
			});
		}
	});
	cleanups.push(() => agents.dispose());

	const skills = await context.skill.transform((editor) => {
		for (const source of embeddedSkills) {
			const parsed = parseSkillMarkdown(source.id, source.source);
			const skill: Parameters<typeof editor.add>[0] = {
				id: parsed.id,
				name: parsed.name,
				...(parsed.description ? { description: parsed.description } : {}),
				...(parsed.autoinvoke === undefined
					? {}
					: { autoinvoke: parsed.autoinvoke }),
				path: `skill://${parsed.id}/SKILL.md`,
				content: parsed.body,
			} as Parameters<typeof editor.add>[0];
			editor.add(skill);
		}
	});
	cleanups.push(() => skills.dispose());
}

async function registerEnvironmentBridge(
	context: Plugin.Context,
	serverName: string,
	command: readonly string[],
): Promise<Cleanup> {
	const registration = await context.mcp.transform((editor) => {
		editor.set(serverName, {
			type: "local",
			command: [...command],
		});
	});
	try {
		await context.mcp.reload();
	} catch (error) {
		await registration.dispose().catch(() => {});
		throw error;
	}
	return async () => {
		try {
			await registration.dispose();
		} finally {
			await context.mcp.reload().catch(() => {});
		}
	};
}

async function composeSetup(
	setup: (context: never) => unknown,
	context: unknown,
	cleanups: Cleanup[],
) {
	const cleanup = await setup(context as never);
	if (typeof cleanup === "function") {
		cleanups.push(cleanup as Cleanup);
	}
}

export default Plugin.define({
	id: "agentic-coding",
	async setup(context) {
		const cleanups: Cleanup[] = [];
		const logger = console as Logger;
		const cleanupChain = createCleanupChain(cleanups);
		let disposed = false;
		async function disposeAll() {
			if (disposed) return;
			disposed = true;
			await cleanupChain();
		}

		try {
			await registerEmbeddedAssets(context, cleanups);

			if (defaultEnvironmentMcp(context.options)) {
				const environmentCleanups: Cleanup[] = [];
				try {
					const runtime = await ensureEnvironmentRuntime(context.options);
					environmentCleanups.push(
						await registerEnvironmentBridge(
							context,
							runtime.server,
							runtime.mcpCommand,
						),
					);
					const environmentContext = withOptions(context, {
						...context.options,
						url: runtime.url,
						tokenFile: runtime.tokenFile,
						server: runtime.server,
					});
					const environmentCleanup = await environmentServer.setup(
						environmentContext as never,
					);
					if (typeof environmentCleanup === "function") {
						environmentCleanups.push(environmentCleanup as Cleanup);
					}
					cleanups.push(createCleanupChain(environmentCleanups));
				} catch (error) {
					await Promise.resolve(
						createCleanupChain(environmentCleanups)(),
					).catch(() => {});
					logDiagnostic(
						logger,
						`Environment MCP integration disabled: ${runtimeDiagnostic(error)}`,
					);
				}
			}

			await composeSetup(reviewGit.setup, context, cleanups);
			await composeSetup(worktree.setup, context, cleanups);
			if (defaultDeveloperReview(context.options))
				await composeSetup(developerReview.setup, context, cleanups);
			if (defaultDesignReview(context.options))
				await composeSetup(designReview.setup, context, cleanups);
			if (defaultMetrics(context.options)) {
				try {
					await composeSetup(metrics.setup, context, cleanups);
				} catch (error) {
					logDiagnostic(
						logger,
						`Local metrics disabled: ${
							error instanceof Error ? error.message : String(error)
						}`,
					);
				}
			}
		} catch (error) {
			await disposeAll().catch(() => {});
			throw error;
		}

		return disposeAll;
	},
});
