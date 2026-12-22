import {
	McpServer,
	SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/server";
import type { EnvironmentCapabilities } from "../interface/capabilities.ts";
import { attachMcpAppResources } from "./apps.ts";
import { toolRefusal, toolResult } from "./tool-result.ts";
import { mcpToolSurface } from "./tool-surface.ts";

/** Legacy handshakes plus the modern revision that carries server/discover and
 * the Tasks/Events extension declarations. */
export const environmentProtocolVersions = [
	...SUPPORTED_PROTOCOL_VERSIONS,
	"2026-07-28",
];

/** A protocol extension attaches before the server connects. Keeping this hook
 * separate from tools lets Skills, Tasks and Events compose without a second
 * action registry or transport-specific handler. */
export type McpServerExtension = {
	attach(server: McpServer): void;
};

export const environmentServerInstructions = [
	"Cross-cutting contracts for Environment MCP tools:",
	"- Guarded writes (provider, git, config, inspection resolution): omit or mismatch `confirm` to preview and receive a 64-char hex intent digest without writing; repeat with that `confirm` digest to apply. Config writes check `expectedDigest` on apply (ignored on preview). Provider/git writes replay the receipt on matching `requestId` + digest and conflict on a different digest.",
	"- Async execution: `env_execute` and `env_launch` return an asynchronous handle immediately. Establish a host watch for `environment.operation.settled` before dispatch, then read the authoritative receipt via `env_operation` or `tasks/get`; do not poll.",
	"- `repository` format: provider API tools (`env_provider_changes`, `env_provider_issues`, `env_provider_pipelines`, etc.) take a provider slug (`owner/repo` or `group/project`); local git, catalog, config, and `env_provider_repository` tools take an absolute local directory path.",
	"- `session: true`: on git tools and `env_provider_repository`, targets the current working-directory repository outside the configured allowlist; never grants execution authority.",
	"- Secrets: token values, credentials, secret values, and kubeconfig paths are never returned. Tools with `readOnlyHint: true` perform no writes.",
].join("\n");

/** MCP entry point over the shared capability registry. */
export function createMcpServer(
	capabilities: EnvironmentCapabilities,
	extensions: readonly McpServerExtension[] = [],
) {
	const server = new McpServer(
		{ name: "environment-mcp", version: "0.1.0" },
		{
			supportedProtocolVersions: environmentProtocolVersions,
			instructions: environmentServerInstructions,
		},
	);
	for (const tool of mcpToolSurface(capabilities)) {
		server.registerTool(tool.name, tool.config, async (input, extra) => {
			try {
				return toolResult(
					await capabilities.invoke(tool.name, input, {
						signal: extra.mcpReq.signal,
					}),
				);
			} catch (error) {
				return toolRefusal(error);
			}
		});
	}
	attachMcpAppResources(server, capabilities);
	for (const extension of extensions) extension.attach(server);
	return server;
}
