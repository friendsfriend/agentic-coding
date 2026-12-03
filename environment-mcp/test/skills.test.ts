import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { SKILLS_EXTENSION_ID } from "@modelcontextprotocol/server/ext/skills";
import type { EnvironmentCapabilities } from "../src/interface/capabilities.ts";
import { createMcpServer } from "../src/mcp/create-server.ts";
import { createEnvironmentAuthoringSkills } from "../src/skills/environment-authoring.ts";

const skillUri = "skill://environment-authoring/SKILL.md";
const capabilities: EnvironmentCapabilities = {
	list: () => [],
	invoke: async () => {
		throw new Error("The skills fixture serves no tools");
	},
};

async function connect() {
	const server = createMcpServer(capabilities, [
		await createEnvironmentAuthoringSkills(),
	]);
	const [clientTransport, serverTransport] =
		InMemoryTransport.createLinkedPair();
	const client = new Client({ name: "skills-fixture", version: "1.0.0" });
	await Promise.all([
		server.connect(serverTransport),
		client.connect(clientTransport),
	]);
	return { server, client, skills: new SkillsClient(client) };
}

test("skills discovery, direct get and byte-verified reads share one manifest", async () => {
	const { server, client, skills } = await connect();
	try {
		expect(client.getServerCapabilities()).toMatchObject({
			resources: expect.anything(),
			extensions: { [SKILLS_EXTENSION_ID]: {} },
		});
		expect(skills.supported).toBe(true);
		expect(skills.directoryRead).toBe(false);

		const listing = await skills.list();
		expect(listing.skills).toHaveLength(1);
		const [entry] = listing.skills;
		if (!entry) throw new Error("Expected one bundled skill");
		expect(entry.uri).toBe(skillUri);
		expect(entry.frontmatter).toMatchObject({
			name: "environment-authoring",
		});
		expect(entry.resources).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ uri: skillUri }),
				expect.objectContaining({
					uri: "skill://environment-authoring/references/inventory-and-reuse.md",
				}),
				expect.objectContaining({
					uri: "skill://environment-authoring/references/configuration-and-validation.md",
				}),
				expect.objectContaining({
					uri: "skill://environment-authoring/references/ownership-and-readiness.md",
				}),
			]),
		);
		if (!Array.isArray(entry.resources))
			throw new Error("Expected a static skill manifest");
		for (const resource of entry.resources) {
			expect(resource.uri).toStartWith("skill://environment-authoring/");
			expect(resource.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
			expect(resource.size).toBeGreaterThan(0);
		}
		expect(listing.nextCursor).toBeUndefined();

		const manifest = await skills.read(entry);
		expect(manifest.verified).toBe(true);
		expect(manifest.frontmatter).toMatchObject({
			name: "environment-authoring",
		});
		expect(manifest.text).toContain("## Working rules");
		const reference = await skills.read(
			entry,
			"references/inventory-and-reuse.md",
		);
		expect(reference.verified).toBe(true);
		expect(reference.text).toContain(
			"New infrastructure needs an explicit reason",
		);

		const listedResources = await client.listResources();
		expect(listedResources.resources.map(({ uri }) => uri)).toContain(skillUri);
	} finally {
		await client.close();
		await server.close();
	}
});

test("a known skill loads without listing while unknown URIs are invalid params", async () => {
	const { server, client, skills } = await connect();
	try {
		const direct = await skills.get(skillUri);
		expect(direct.skill.uri).toBe(skillUri);
		await expect(
			skills.get("skill://environment-authoring/unknown/SKILL.md"),
		).rejects.toMatchObject({ code: -32602 });
		await expect(
			client.readResource({
				uri: "skill://environment-authoring/references/missing.md",
			}),
		).rejects.toMatchObject({ code: -32602 });
	} finally {
		await client.close();
		await server.close();
	}
});
