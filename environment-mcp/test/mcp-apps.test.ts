import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import {
	type Capability,
	ENVIRONMENT_APPLICATIONS_APP_URI,
	ENVIRONMENT_LAUNCH_APP_URI,
	type EnvironmentCapabilities,
} from "../src/interface/capabilities.ts";
import { mcpAppMimeType } from "../src/mcp/apps.ts";
import { createMcpServer } from "../src/mcp/create-server.ts";

const applications = {
	mode: "inspection-only",
	format: "v2-config",
	executionAvailable: false,
	runtimeChecked: false,
	validation: "v2-config-native",
	dependencyDeclarations: "configured",
	repositories: ["/fixture/repo"],
	services: [],
	apps: [
		{
			id: "api",
			repository: "/fixture/repo",
			kind: "app",
			defaults: { run: "local" },
			targets: [{ id: "local", action: "run", runtime: "shell" }],
		},
	],
	total: 1,
	nextOffset: null,
};

const envList: Capability = {
	name: "env_list",
	description:
		"Inspect configured applications, targets and dependency declarations (metadata only). Follow nextOffset for all applications.",
	inputSchema: z.strictObject({
		offset: z.number().int().min(0).default(0),
		limit: z.number().int().min(1).max(10).default(10),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	ui: { label: "List environments" },
	mcpApp: {
		resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => applications,
};

const envLaunch: Capability = {
	name: "env_launch",
	description: "Launch a configured environment asynchronously.",
	inputSchema: z.strictObject({
		app: z.string(),
		target: z.string(),
	}),
	outputSchema: z.record(z.string(), z.unknown()),
	annotations: {
		readOnlyHint: false,
		destructiveHint: true,
		idempotentHint: true,
		openWorldHint: true,
	},
	ui: { label: "Launch configured environment" },
	mcpApp: {
		resourceUri: ENVIRONMENT_LAUNCH_APP_URI,
		visibility: ["model", "app"],
	},
	invoke: async () => ({
		operation: {
			id: "00000000-0000-4000-8000-000000000001",
			state: "issued",
			subject: { app: "api", target: "start" },
		},
		receipt: null,
	}),
};

const capabilities: EnvironmentCapabilities = {
	list: () => [envList, envLaunch],
	invoke: async (name) =>
		name === "env_launch"
			? {
					operation: {
						id: "00000000-0000-4000-8000-000000000001",
						state: "issued",
						subject: { app: "api", target: "start" },
					},
					receipt: null,
				}
			: applications,
};

async function connect() {
	const server = createMcpServer(capabilities);
	const [clientTransport, serverTransport] =
		InMemoryTransport.createLinkedPair();
	const client = new Client({ name: "mcp-apps-fixture", version: "1.0.0" });
	await Promise.all([
		server.connect(serverTransport),
		client.connect(clientTransport),
	]);
	return { server, client };
}

test("env_list advertises its app view, serves the self-contained view resource, and keeps the text fallback", async () => {
	const { server, client } = await connect();
	try {
		const { tools } = await client.listTools();
		expect(tools.find((tool) => tool.name === "env_list")?._meta).toEqual({
			ui: {
				resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
				visibility: ["model", "app"],
			},
		});

		const { resources } = await client.listResources();
		expect(resources).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					uri: ENVIRONMENT_APPLICATIONS_APP_URI,
					name: "Available applications",
					title: "Available applications",
					mimeType: mcpAppMimeType,
				}),
			]),
		);

		const read = await client.readResource({
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
		});
		expect(read.contents).toHaveLength(1);
		const [view] = read.contents;
		if (!view || !("text" in view))
			throw new Error("Expected a text UI resource");
		expect(view).toMatchObject({
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
			mimeType: mcpAppMimeType,
			_meta: { ui: { csp: {} } },
		});
		expect(view.text).toContain("<title>Available applications</title>");
		expect(view.text).toContain("ui/initialize");
		expect(view.text).toContain("tools/call");
		expect(view.text).toContain("env_list");
		expect(view.text).toContain("Search applications");
		expect(view.text).toContain("detail-screen");
		expect(view.text).toContain("Back to applications");
		expect(view.text).not.toMatch(/https?:\/\//);

		const result = await client.callTool({ name: "env_list", arguments: {} });
		expect(result.isError).not.toBe(true);
		expect(result.structuredContent).toEqual(applications);
		expect(result.content).toEqual([
			{ type: "text", text: JSON.stringify(applications) },
		]);
	} finally {
		await client.close();
		await server.close();
	}
});

test("env_launch advertises its launch console view and keeps its text fallback", async () => {
	const { server, client } = await connect();
	try {
		const { tools } = await client.listTools();
		expect(tools.find((tool) => tool.name === "env_launch")?._meta).toEqual({
			ui: {
				resourceUri: ENVIRONMENT_LAUNCH_APP_URI,
				visibility: ["model", "app"],
			},
		});
		const { resources } = await client.listResources();
		expect(resources).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					uri: ENVIRONMENT_LAUNCH_APP_URI,
					name: "Launch console",
					title: "Launch console",
					mimeType: mcpAppMimeType,
				}),
			]),
		);
		const read = await client.readResource({
			uri: ENVIRONMENT_LAUNCH_APP_URI,
		});
		const [view] = read.contents;
		if (!view || !("text" in view))
			throw new Error("Expected a text UI resource");
		expect(view).toMatchObject({
			uri: ENVIRONMENT_LAUNCH_APP_URI,
			mimeType: mcpAppMimeType,
			_meta: { ui: { csp: {} } },
		});
		expect(view.text).toContain("<title>Launch console</title>");
		expect(view.text).toContain("ui/initialize");
		expect(view.text).toContain("env_operation");
		expect(view.text).toContain("progressOffset");
		expect(view.text).toContain("containerDimensions");
		expect(view.text).toContain("--log-height");
		expect(view.text).toContain("env_logs");
		expect(view.text).toContain("Launch output");
		expect(view.text).toContain("Startup logs");
		expect(view.text).toContain("Readiness");
		expect(view.text).not.toContain("Launch completed");
		expect(view.text).not.toMatch(/https?:\/\//);

		const result = await client.callTool({
			name: "env_launch",
			arguments: { app: "api", target: "start" },
		});
		expect(result.isError).not.toBe(true);
		expect(result.structuredContent).toEqual({
			operation: {
				id: "00000000-0000-4000-8000-000000000001",
				state: "issued",
				subject: { app: "api", target: "start" },
			},
			receipt: null,
		});
	} finally {
		await client.close();
		await server.close();
	}
});
