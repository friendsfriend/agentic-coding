import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
	Server,
	type ServerCapabilities,
	SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/server";
import {
	SKILLS_EXTENSION_ID,
	type SkillsCapability,
} from "@modelcontextprotocol/server/ext/skills";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { environmentProtocolVersions } from "../mcp/create-server.ts";

/** Local stdio adapter for hosts (for example OpenCode) that cannot configure a
 * remote MCP bearer header. It forwards the remote shared-server tool list and
 * calls; it creates no environment authority, state or cleanup capability. */
export async function runStdioBridge(options: {
	url: string;
	token: string;
}): Promise<void> {
	const client = new Client(
		{
			name: "environment-mcp-stdio-bridge",
			version: "0.1.0",
		},
		{ versionNegotiation: { mode: "auto" } },
	);
	await client.connect(
		new StreamableHTTPClientTransport(new URL(options.url), {
			requestInit: {
				headers: { authorization: `Bearer ${options.token}` },
			},
		}),
	);
	const remote = client.getServerCapabilities();
	const advertised = remote?.extensions?.[SKILLS_EXTENSION_ID];
	const skills: SkillsCapability | undefined =
		advertised !== null && typeof advertised === "object"
			? (advertised as SkillsCapability)
			: undefined;
	const capabilities: ServerCapabilities = { tools: {} };
	if (remote?.resources) capabilities.resources = {};
	if (skills !== undefined)
		capabilities.extensions = {
			[SKILLS_EXTENSION_ID]:
				skills.directoryRead === true ? { directoryRead: true } : {},
		};
	const server = new Server(
		{ name: "environment-mcp", version: "0.1.0" },
		{
			capabilities,
			supportedProtocolVersions:
				client.getProtocolEra() === "modern"
					? environmentProtocolVersions
					: SUPPORTED_PROTOCOL_VERSIONS,
		},
	);
	server.setRequestHandler("tools/list", (request) =>
		client.listTools(request.params),
	);
	server.setRequestHandler("tools/call", (request) =>
		client.callTool(request.params),
	);
	if (remote?.resources) {
		server.setRequestHandler("resources/list", (request) =>
			client.request({ method: "resources/list", params: request.params }),
		);
		server.setRequestHandler("resources/templates/list", (request) =>
			client.request({
				method: "resources/templates/list",
				params: request.params,
			}),
		);
		server.setRequestHandler("resources/read", (request) =>
			client.readResource(request.params),
		);
	}
	if (skills !== undefined) {
		server.setRequestHandler(
			"skills/list",
			{ params: z.looseObject({ cursor: z.string().optional() }) },
			(params) => client.request({ method: "skills/list", params }, z.any()),
		);
		server.setRequestHandler(
			"skills/get",
			{ params: z.looseObject({ uri: z.string() }) },
			(params) => client.request({ method: "skills/get", params }, z.any()),
		);
	}
	const closed = Promise.withResolvers<void>();
	server.onclose = () => closed.resolve();
	const stop = () => {
		void server.close().finally(() => closed.resolve());
	};
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	try {
		await server.connect(
			new StdioServerTransport(undefined, undefined, {
				maxBufferSize: 65536,
			}),
		);
		await closed.promise;
	} finally {
		process.removeListener("SIGINT", stop);
		process.removeListener("SIGTERM", stop);
		await client.close();
	}
}
