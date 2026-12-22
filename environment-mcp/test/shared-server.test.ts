import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ENVIRONMENT_APPLICATIONS_APP_URI } from "../src/interface/capabilities.ts";
import { createHttpUiCapabilityApi } from "../src/ui/http-capability-api.ts";

test("the copied standalone CLI shares private state and one direct capability surface", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-shared-")),
	);
	const repository = path.join(root, "repo"),
		directory = path.join(root, "state"),
		configDir = path.join(root, "config"),
		clients = path.join(root, "clients.json"),
		artifact = path.join(root, "server.js");
	fs.mkdirSync(repository);
	fs.mkdirSync(configDir);
	fs.mkdirSync(directory, { mode: 0o700 });
	fs.copyFileSync(new URL("../dist/cli.js", import.meta.url), artifact);
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({ repositories: [repository] }),
	);
	fs.writeFileSync(
		path.join(configDir, "environments.json"),
		JSON.stringify({
			version: 1,
			projects: [
				{
					id: "api",
					repository,
					targets: [{ id: "mocked", action: "run", runtime: "compose" }],
				},
			],
		}),
	);
	fs.writeFileSync(
		clients,
		JSON.stringify({
			version: 1,
			clients: [{ id: "fixture", repository, tokenEnv: "MCP_FIXTURE_KEY" }],
		}),
	);
	const token = "z".repeat(64);
	const child = Bun.spawn(
		[
			process.execPath,
			artifact,
			"--serve",
			"--config-dir",
			configDir,
			"--state-dir",
			directory,
			"--clients",
			clients,
		],
		{
			cwd: root,
			env: {
				HOME: root,
				PATH: process.env.PATH ?? "/usr/bin:/bin",
				TMPDIR: root,
				MCP_FIXTURE_KEY: token,
			},
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		},
	);
	const ready = Promise.withResolvers<string>();
	const stdout = new Response(child.stdout).text();
	let diagnostics = "";
	const stderr = (async () => {
		const decoder = new TextDecoder();
		for await (const chunk of child.stderr) {
			diagnostics += decoder.decode(chunk, { stream: true });
			const match = /Environment MCP: (http:\/\/127\.0\.0\.1:\d+\/mcp)/.exec(
				diagnostics,
			);
			if (match?.[1]) ready.resolve(match[1]);
		}
		ready.reject(new Error("Standalone server exited before readiness"));
	})();
	const client = new Client(
		{ name: "shared-cli-fixture", version: "1.0.0" },
		{ versionNegotiation: { mode: "auto" } },
	);
	const bridge = new Client(
		{ name: "bridge-fixture", version: "1.0.0" },
		{ versionNegotiation: { mode: "auto" } },
	);
	let directManifestText = "";
	let directReferenceText = "";
	try {
		const url = await ready.promise;
		await client.connect(
			new StreamableHTTPClientTransport(new URL(url), {
				requestInit: { headers: { authorization: `Bearer ${token}` } },
			}),
		);
		expect(client.getProtocolEra()).toBe("modern");
		const ui = createHttpUiCapabilityApi({ url, token });
		const actions = await ui.list();
		const tools = await client.listTools();
		const names = tools.tools.map((tool) => tool.name);
		expect(actions.map((action) => action.name)).toEqual(names);
		expect(names).toContain("env_execute");
		expect(names).toContain("env_refresh");
		expect(tools.tools.find((tool) => tool.name === "env_list")?._meta).toEqual(
			{
				ui: {
					resourceUri: ENVIRONMENT_APPLICATIONS_APP_URI,
					visibility: ["model", "app"],
				},
			},
		);
		const directView = await client.readResource({
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
		});
		expect(directView.contents[0]).toMatchObject({
			uri: ENVIRONMENT_APPLICATIONS_APP_URI,
			mimeType: "text/html;profile=mcp-app",
			_meta: { ui: { csp: {} } },
		});
		const directSkills = new SkillsClient(client);
		expect(client.getServerCapabilities()).toMatchObject({
			extensions: { "io.modelcontextprotocol/skills": {} },
		});
		const directListing = await directSkills.list();
		expect(directListing).toMatchObject({
			ttlMs: 300_000,
			cacheScope: "public",
		});
		const [directSkill] = directListing.skills;
		if (!directSkill) throw new Error("Expected the bundled authoring skill");
		directManifestText = (await directSkills.read(directSkill)).text ?? "";
		directReferenceText =
			(
				await directSkills.read(
					directSkill,
					"references/inventory-and-reuse.md",
				)
			).text ?? "";
		expect(directManifestText).toContain("## Working rules");
		expect(directReferenceText).toContain("Inventory and reuse");
		expect(await ui.invoke("env_refresh", {})).toMatchObject({
			refreshed: true,
			authorizationChanged: false,
		});
		expect(names).not.toContain("env_run");
		expect(names).not.toContain("env_prepare_dependencies");
		expect(await ui.invoke("env_list", { limit: 1 })).toMatchObject({
			mode: "inspection-only",
			executionAvailable: true,
		});
		const diagnosticsFile = path.join(directory, "diagnostics.jsonl");
		const events = fs
			.readFileSync(diagnosticsFile, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line) as { event: string; action?: string });
		expect(events).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ event: "startup" }),
				expect.objectContaining({ event: "capability", action: "env_list" }),
			]),
		);
		expect(JSON.stringify(events)).not.toContain(token);
		await bridge.connect(
			new StdioClientTransport({
				command: process.execPath,
				args: [
					artifact,
					"--connect",
					"--url",
					url,
					"--token-env",
					"MCP_FIXTURE_KEY",
				],
				cwd: root,
				env: {
					HOME: root,
					PATH: process.env.PATH ?? "/usr/bin:/bin",
					TMPDIR: root,
					MCP_FIXTURE_KEY: token,
				},
				stderr: "pipe",
			}),
		);
		expect(
			(await bridge.listTools()).tools.map((tool) => tool.name).sort(),
		).toEqual(names.sort());
		expect(
			await bridge.readResource({ uri: ENVIRONMENT_APPLICATIONS_APP_URI }),
		).toEqual(directView);
		expect(
			(
				await bridge.callTool({
					name: "env_list",
					arguments: { limit: 1 },
				})
			).structuredContent,
		).toMatchObject({ mode: "inspection-only", executionAvailable: true });
		const bridgeSkills = new SkillsClient(bridge);
		const bridgeListing = await bridgeSkills.list();
		expect(bridgeListing).toMatchObject({
			ttlMs: 300_000,
			cacheScope: "public",
		});
		const [bridgeSkill] = bridgeListing.skills;
		if (!bridgeSkill) throw new Error("Expected the bridge authoring skill");
		expect(bridgeSkill.uri).toBe(directSkill.uri);
		expect((await bridgeSkills.read(bridgeSkill)).text).toBe(
			directManifestText,
		);
		expect(
			(
				await bridgeSkills.read(
					bridgeSkill,
					"references/inventory-and-reuse.md",
				)
			).text,
		).toBe(directReferenceText);
		expect(
			(
				await fetch(url, {
					method: "POST",
					headers: {
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
					},
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: 1,
						method: "skills/list",
						params: {},
					}),
				})
			).status,
		).toBe(401);
		expect(
			(
				await fetch(`${new URL(url).origin}/capabilities`, {
					headers: { authorization: `Bearer ${"x".repeat(64)}` },
				})
			).status,
		).toBe(401);
		await bridge.close();
		await client.close();
		child.kill("SIGTERM");
		expect(await child.exited).toBe(0);
		await stderr;
		expect(await stdout).toBe("");
		expect(diagnostics).not.toContain(token);
		expect(fs.existsSync(path.join(directory, "operator-access.json"))).toBe(
			false,
		);
		expect(fs.existsSync(path.join(directory, "controller.lock"))).toBe(false);
	} finally {
		await client.close();
		if (child.exitCode === null) child.kill("SIGTERM");
		await child.exited;
		await stderr;
		fs.rmSync(root, { recursive: true, force: true });
	}
});
