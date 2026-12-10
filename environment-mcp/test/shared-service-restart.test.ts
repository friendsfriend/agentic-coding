import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

test("restart reconciles an uncertain shared service only from its exact running containers", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-shared-restart-")),
	);
	const repository = path.join(root, "repo"),
		state = path.join(root, "state"),
		compose = path.join(root, "compose.yaml");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(compose, "services: {}\n");
	for (const args of [
		["init", "--quiet"],
		[
			"-c",
			"user.name=Fixture",
			"-c",
			"user.email=fixture@example.invalid",
			"commit",
			"--allow-empty",
			"--quiet",
			"-m",
			"fixture",
		],
	]) {
		const child = Bun.spawnSync(["git", "-C", repository, ...args], {
			stdout: "ignore",
			stderr: "ignore",
		});
		if (child.exitCode !== 0) throw new Error("Fixture Git failed");
	}
	const binding = {
		kind: "docker-container",
		socket: "/configured-only/docker.sock",
		containerName: "environment-mcp-postgres",
		image: "postgres:17.4",
		labels: { "com.docker.compose.project": "environment-mcp" },
		network: { name: "environment-mcp", alias: "postgres" },
		readiness: "running",
		start: { app: "infra", target: "start-postgres" },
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
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/configured-only/docker.sock",
							file: compose,
							project: "environment-mcp",
							services: ["api"],
						},
					},
				],
			},
		],
	});
	const postgresId = "a".repeat(64),
		apiId = "b".repeat(64);
	let readiness: "ready" | "waiting" | "unknown" = "ready";
	const containers = {
		async inspect() {
			return {
				status: "present" as const,
				document: {
					Id: postgresId,
					Name: "/environment-mcp-postgres",
					Created: "2026-01-01T00:00:00Z",
					Image: `sha256:${"c".repeat(64)}`,
					Config: {
						Image: binding.image,
						Labels: binding.labels,
					},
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
	};
	const executor: ExecutionPort = {
		async composeUp() {
			return {
				exitCode: 0,
				timedOut: false,
				output: "started",
				truncated: false,
			};
		},
		async composeContainers({ executable, allowEmpty }) {
			if (allowEmpty) return [];
			return executable.services.includes("postgres") ? [postgresId] : [apiId];
		},
		async containersReady() {
			return { readiness, source: "docker-running" as const };
		},
		async stopContainers({ containers: ids }) {
			return [...ids];
		},
		async logs() {
			return "line";
		},
		async processStart() {
			throw new Error("unexpected process");
		},
		async command() {
			throw new Error("unexpected command");
		},
		async dockerBuild() {
			throw new Error("unexpected build");
		},
	};
	let journal = openOperationJournal(state, [repository]);
	try {
		const infraScope = journal.createScope("client", repository, "infra");
		const infra = journal.bind("client", infraScope.id);
		const plan = JSON.stringify({
			kind: "executable",
			scope: infraScope.id,
			principal: infraScope.principal,
			workspace: infraScope.workspace,
		});
		const operation = infra.admit("start", plan, plan, "executable");
		const issued = infra.issue(operation.id, {
			digest: operation.digest,
			revision: operation.revision,
		});
		if (!issued.permit) throw new Error("Missing fixture permit");
		infra.installSharedService(
			issued.permit,
			"postgres",
			[postgresId],
			"/configured-only/docker.sock",
			"docker",
		);
		journal.close();

		journal = openOperationJournal(state, [repository]);
		const scope = journal.createScope("client", repository, "api-restart");
		const probe = journal.bind("client", scope.id);
		expect(probe.sharedService("postgres")).toMatchObject({
			state: "uncertain",
			containers: [postgresId],
			leases: [],
		});
		const service = createExecutionService(
			manifest,
			journal,
			containers,
			executor,
			{ get: () => undefined },
		);
		const api = service.bind("client", scope.id);
		expect(() =>
			journal.markSharedServiceReady("postgres", ["b".repeat(64)]),
		).toThrow("cleanup-unavailable");
		expect(api.sharedService("postgres")?.state).toBe("uncertain");
		const signal = new AbortController().signal;
		readiness = "waiting";
		const blocked = await api.admit(
			"restart-blocked",
			{ app: "api", target: "app" },
			signal,
		);
		await api.execute(blocked.id, signal);
		const blockedResult = await api.wait(blocked.id, 5, signal);
		expect(blockedResult?.receipt && "error" in blockedResult.receipt).toBe(
			true,
		);
		expect(api.sharedService("postgres")).toMatchObject({
			state: "uncertain",
			leases: [],
		});
		expect(api.sharedService("postgres")?.state).toBe("uncertain");
		readiness = "ready";
		const admitted = await api.admit(
			"restart-api",
			{ app: "api", target: "app" },
			signal,
		);
		await api.execute(admitted.id, signal);
		expect(await api.wait(admitted.id, 5, signal)).toMatchObject({
			receipt: { status: "completed", kind: "compose" },
		});
		expect(api.sharedService("postgres")).toMatchObject({
			state: "ready",
			containers: [postgresId],
			leases: [{ scope: scope.id, app: "api", target: "app" }],
		});
		expect(await api.stop("api", signal)).toMatchObject({ remaining: 0 });
		expect(api.sharedService("postgres")).toMatchObject({
			state: "released",
			containers: [],
		});
		journal.close();
		journal = openOperationJournal(state, [repository]);
		const releasedScope = journal.createScope(
			"client",
			repository,
			"after-release",
		);
		expect(
			journal.bind("client", releasedScope.id).sharedService("postgres"),
		).toMatchObject({ state: "released", containers: [] });
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
