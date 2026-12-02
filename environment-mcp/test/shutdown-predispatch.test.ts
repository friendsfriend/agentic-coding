import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ContainerInspectionPort } from "../src/domain/dependency-binding.ts";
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

test("shutdown fences a launch after predispatch dependency revalidation", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-shutdown-predispatch-")),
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
	const binding = {
		kind: "docker-container",
		socket: "/configured-only/docker.sock",
		containerName: "environment-mcp-postgres",
		image: "postgres:17.4",
		labels: { "com.docker.compose.project": "environment-mcp" },
		network: { name: "environment-mcp", alias: "postgres" },
		readiness: "running",
	} as const;
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [{ id: "postgres", runtime: "docker", binding }],
		apps: [
			{
				id: "api",
				repository,
				targets: [
					{
						id: "app",
						action: "run",
						runtime: "compose",
						launch: { build: [] },
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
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
	let inspections = 0;
	let gateAfter = 0;
	let failAt = 0;
	let releaseRevalidation: (() => void) | undefined;
	let revalidationStarted: (() => void) | undefined;
	const releaseGate = new Promise<void>((resolve) => {
		releaseRevalidation = resolve;
	});
	const containers = {
		async inspect() {
			inspections++;
			if (inspections === failAt) throw new Error("revalidation-unavailable");
			if (inspections === gateAfter) {
				revalidationStarted?.();
				await releaseGate;
			}
			return {
				status: "present" as const,
				document: {
					Id: "a".repeat(64),
					Name: "/environment-mcp-postgres",
					Created: "2026-01-01T00:00:00Z",
					Image: `sha256:${"c".repeat(64)}`,
					Config: { Image: binding.image, Labels: binding.labels },
					State: {
						Running: true,
						Paused: false,
						Restarting: false,
						Dead: false,
						StartedAt: "2026-01-01T00:01:00Z",
					},
					NetworkSettings: {
						Networks: {
							[binding.network.name]: {
								NetworkID: "d".repeat(64),
								Aliases: [binding.network.alias],
							},
						},
					},
				},
			};
		},
	} as unknown as ContainerInspectionPort;
	let composeCalls = 0;
	const executor = {
		async composeUp() {
			composeCalls++;
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const scope = journal.createScope("client", repository, "scope");
	const service = createExecutionService(
		manifest,
		journal,
		containers,
		executor,
		{ get: () => undefined },
	);
	const agent = service.bind("client", scope.id);
	const signal = AbortSignal.timeout(20_000);
	const started = new Promise<void>((resolve) => {
		revalidationStarted = resolve;
	});
	try {
		failAt = inspections + 2;
		await expect(
			agent.launch("fail", { app: "api", target: "app" }, signal),
		).rejects.toThrow("revalidation-unavailable");
		failAt = inspections + 2;
		await expect(
			agent.launch("probe", { app: "api", target: "app" }, signal),
		).rejects.toThrow("revalidation-unavailable");
		failAt = 0;
		gateAfter = inspections + 2;
		const launch = agent.launch(
			"launch",
			{ app: "api", target: "app" },
			signal,
		);
		await started;
		const shutdown = agent.shutdown();
		releaseRevalidation?.();
		await expect(launch).rejects.toThrow("operation-unavailable");
		await shutdown;
		expect(composeCalls).toBe(0);
		expect(agent.status().owned).toEqual([]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
