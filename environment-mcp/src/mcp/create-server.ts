import {
	McpServer,
	SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/server";
import type { EnvironmentCapabilities } from "../interface/capabilities.ts";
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

/** MCP entry point over the shared capability registry. */
export function createMcpServer(
	capabilities: EnvironmentCapabilities,
	extensions: readonly McpServerExtension[] = [],
) {
	const server = new McpServer(
		{ name: "environment-mcp", version: "0.1.0" },
		{ supportedProtocolVersions: environmentProtocolVersions },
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
	for (const extension of extensions) extension.attach(server);
	return server;
}
