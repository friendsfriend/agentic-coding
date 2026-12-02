import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

function git(cwd: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
		stdout: "ignore",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

test("existing or unobservable Compose containers refuse before startup and are never adopted", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-compose-adoption-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(path.join(repository, "compose.yaml"), "services: {}\n");
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [],
		apps: [
			{
				id: "api",
				repository,
				targets: [
					{
						id: "direct",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture",
							services: ["api"],
						},
					},
					{
						id: "launch",
						action: "run",
						runtime: "compose",
						launch: { build: [] },
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture",
							services: ["api"],
						},
					},
				],
			},
		],
	});
	let preMode: "existing" | "unknown" = "existing";
	let composeCalls = 0;
	const stopped: string[][] = [];
	const executor = {
		async composeContainers() {
			if (preMode === "unknown") throw new Error("observation unavailable");
			return ["e".repeat(64)];
		},
		async composeUp() {
			composeCalls++;
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stopped.push([...containers]);
			return containers;
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const scope = journal.createScope("client", repository, "scope");
	const service = createExecutionService(
		manifest,
		journal,
		{} as never,
		executor,
		{ get: () => undefined },
	);
	const agent = service.bind("client", scope.id);
	const signal = AbortSignal.timeout(20_000);
	try {
		const direct = await agent.admit(
			"direct",
			{ app: "api", target: "direct" },
			signal,
		);
		await agent.execute(direct.id, signal);
		expect((await agent.wait(direct.id, 5, signal)).receipt).toHaveProperty(
			"error",
		);
		expect(composeCalls).toBe(0);
		expect(agent.status().owned).toEqual([]);
		expect(stopped).toEqual([]);

		const launched = await agent.launch(
			"launch",
			{ app: "api", target: "launch" },
			signal,
		);
		expect(
			(await agent.wait(launched.operation.id, 5, signal)).receipt,
		).toMatchObject({
			status: "failed",
			failure: { step: "run", code: "operation-in-progress" },
		});
		expect(composeCalls).toBe(0);
		expect(stopped).toEqual([]);

		preMode = "unknown";
		const unknown = await agent.launch(
			"unknown",
			{ app: "api", target: "launch" },
			signal,
		);
		expect(
			(await agent.wait(unknown.operation.id, 5, signal)).receipt,
		).toMatchObject({
			status: "failed",
			failure: { step: "run", code: "operation-unavailable" },
		});
		expect(composeCalls).toBe(0);
		expect(agent.status().owned).toEqual([]);
		expect(stopped).toEqual([]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
