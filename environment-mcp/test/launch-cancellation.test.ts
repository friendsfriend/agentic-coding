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

test("cancelling a launch during gated revalidation releases its invocation for the next launch", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-launch-cancel-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	fs.writeFileSync(path.join(repository, "tracked.txt"), "fixture\n");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	const binding = {
		kind: "docker-container" as const,
		socket: "/fixture/docker.sock",
		containerName: "postgres",
		image: "postgres:17.4",
		labels: { "com.example.project": "fixture" },
		network: { name: "fixture_default", alias: "postgres" },
		readiness: "running" as const,
	};
	const document = {
		Id: "a".repeat(64),
		Created: "2026-01-01T00:00:00Z",
		Name: "/postgres",
		Image: `sha256:${"b".repeat(64)}`,
		Config: { Image: "postgres:17.4", Labels: binding.labels },
		State: {
			StartedAt: "2026-01-01T00:01:00Z",
			Running: true,
			Paused: false,
			Restarting: false,
			Dead: false,
		},
		NetworkSettings: {
			Networks: {
				[binding.network.name]: {
					NetworkID: "c".repeat(64),
					Aliases: ["postgres"],
				},
			},
		},
	};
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
						runtime: "shell",
						dependsOn: [{ service: "postgres" }],
						launch: { build: [] },
						executable: { kind: "process", program: "/bin/true", args: [] },
					},
				],
			},
		],
	});
	const revalidating = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	let inspections = 0;
	const containers: ContainerInspectionPort = {
		async inspect() {
			inspections++;
			if (inspections === 2) {
				revalidating.resolve();
				await release.promise;
			}
			return { status: "present" as const, document };
		},
	};
	let starts = 0;
	const executor = {
		async processStart() {
			starts++;
			return {
				pid: 4242 + starts,
				async ready() {
					return true;
				},
				output() {
					return "";
				},
				exited() {
					return false;
				},
				exitCode() {
					return null;
				},
				async stop() {
					return true;
				},
			};
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const scope = journal.createScope("client", repository, "scope");
	const service = createExecutionService(
		manifest,
		journal,
		containers,
		executor,
		{
			get: () => undefined,
		},
	);
	const agent = service.bind("client", scope.id);
	const signal = new AbortController().signal;
	try {
		const first = agent.launch("first", { app: "api", target: "app" }, signal);
		await revalidating.promise;
		const admitted = agent.history(0, 20).operations[0];
		if (!admitted) throw new Error("Expected the admitted launch");
		expect(admitted.state).toBe("approved");
		await agent.cancelTask(admitted.id);
		release.resolve();
		await expect(first).rejects.toMatchObject({
			code: "operation-unavailable",
		});
		expect(agent.history(0, 20).operations[0]).toMatchObject({
			id: admitted.id,
			state: "interrupted",
		});
		expect(starts).toBe(0);

		const second = await agent.launch(
			"second",
			{ app: "api", target: "app" },
			signal,
		);
		expect(second.operation.id).not.toBe(admitted.id);
		await agent.wait(second.operation.id, 5, signal);
		expect(starts).toBe(1);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
