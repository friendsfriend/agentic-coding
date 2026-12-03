import {
	McpServer,
	SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/server";
import { DependencyBindingRefusal } from "../domain/dependency-binding.ts";
import { OperationRefusal } from "../domain/operation.ts";
import type { EnvironmentCapabilities } from "../interface/capabilities.ts";
import { mcpToolSurface } from "./tool-surface.ts";

/** Legacy handshakes plus the modern revision that carries server/discover and
 * the Skills extension declaration. Modern clients only see 2026-07-28. */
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
				const structuredContent = await capabilities.invoke(tool.name, input, {
					signal: extra.mcpReq.signal,
				});
				return {
					content: [
						{ type: "text" as const, text: JSON.stringify(structuredContent) },
					],
					structuredContent,
				};
			} catch (error) {
				const code =
					error instanceof OperationRefusal ||
					error instanceof DependencyBindingRefusal
						? error.code
						: "operation-unavailable";
				return {
					isError: true,
					content: [
						{
							type: "text" as const,
							text: `Environment request refused: ${code}`,
						},
					],
				};
			}
		});
	}
	for (const extension of extensions) extension.attach(server);
	return server;
}
