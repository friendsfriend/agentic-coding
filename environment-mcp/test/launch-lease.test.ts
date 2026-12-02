import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import {
	createMultiRepositoryExecutionSession,
	createRepositoryRuntime,
} from "../src/services/multi-repository-session.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

function git(cwd: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
		stdout: "ignore",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

test("a failed launch releases its exact shared-service lease even without owned handles", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-launch-lease-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	const compose = path.join(repository, "compose.yaml");
	fs.writeFileSync(compose, "services: {}\n");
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
		start: { app: "infra", target: "start-postgres" },
	} as const;
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [{ id: "postgres", runtime: "docker", binding }],
		apps: [
			{
				id: "infra",
				repository,
				targets: [
					{
						id: "start-postgres",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/configured-only/docker.sock",
							file: compose,
							project: "environment-mcp",
							services: ["postgres"],
						},
					},
				],
			},
			{
				id: "api",
				repository,
				targets: [
					{
						id: "image",
						action: "build",
						runtime: "docker",
						buildOutput: "api-image",
						executable: {
							kind: "docker-build",
							socket: "/configured-only/docker.sock",
							context: repository,
							dockerfileSource: "FROM scratch\n",
							image: "fixture:latest",
						},
					},
					{
						id: "app",
						action: "run",
						runtime: "compose",
						launch: { build: [{ app: "api", target: "image" }] },
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/configured-only/docker.sock",
							file: compose,
							project: "environment-mcp",
							services: ["api"],
						},
					},
					{
						id: "app-ok",
						action: "run",
						runtime: "compose",
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/configured-only/docker.sock",
							file: compose,
							project: "environment-mcp",
							services: ["api-ok"],
						},
					},
				],
			},
		],
	});
	const postgresId = "a".repeat(64);
	const apiId = "b".repeat(64);
	const partialId = "e".repeat(64);
	let apiDiscovery = 0;
	let partialMode: "none" | "known" | "unknown" = "none";
	const stopped: string[][] = [];
	const containers = {
		async inspect() {
			return {
				status: "present" as const,
				document: {
					Id: postgresId,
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
	};
	const executor = {
		async composeUp({
			executable,
		}: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0]) {
			const success =
				executable.services.includes("postgres") ||
				executable.services.includes("api-ok");
			return {
				exitCode: success ? 0 : 1,
				timedOut: false,
				output: success ? "started" : "run failed",
				truncated: false,
			};
		},
		async composeContainers({
			executable,
			allowEmpty,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			if (allowEmpty && !executable.services.includes("api")) return [];
			if (executable.services.includes("postgres")) return [postgresId];
			if (!executable.services.includes("api")) return [apiId];
			apiDiscovery++;
			if (partialMode === "known") return apiDiscovery === 1 ? [] : [partialId];
			if (partialMode === "unknown") {
				if (apiDiscovery === 1) return [];
				throw new Error("partial discovery unavailable");
			}
			return [];
		},
		async containerIdentities({ containers: ids }: { containers: string[] }) {
			return ids.map((container) => ({
				container,
				imageId: `sha256:${"a".repeat(64)}`,
			}));
		},
		async dockerBuild() {
			return {
				exitCode: 0,
				timedOut: false,
				output: "built",
				truncated: false,
				imageId: `sha256:${"a".repeat(64)}`,
			};
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers: ids }: { containers: string[] }) {
			stopped.push([...ids]);
			return [...ids];
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const infraScope = journal.createScope("infra-client", repository, "infra");
	const apiScope = journal.createScope("api-client", repository, "api");
	const service = createExecutionService(
		manifest,
		journal,
		containers,
		executor,
		{ get: () => undefined },
	);
	const infra = service.bind("infra-client", infraScope.id);
	const api = service.bind("api-client", apiScope.id);
	const signal = new AbortController().signal;
	const startInfra = async (requestId: string) => {
		const start = await infra.admit(
			requestId,
			{ app: "infra", target: "start-postgres" },
			signal,
		);
		await infra.execute(start.id, signal);
		await infra.wait(start.id, 5, signal);
	};
	try {
		await startInfra("start");
		expect(infra.sharedService("postgres")).toMatchObject({
			state: "ready",
			leases: [],
		});

		const launched = await api.launch(
			"api-fail",
			{ app: "api", target: "app" },
			signal,
		);
		const receipt = (await api.wait(launched.operation.id, 5, signal)).receipt;
		expect(receipt).toMatchObject({ status: "failed", kind: "launch" });
		expect(infra.sharedService("postgres")?.leases ?? []).toEqual([]);
		expect(infra.sharedService("postgres")?.state).toBe("released");

		await startInfra("restart-known");
		partialMode = "known";
		apiDiscovery = 0;
		const known = await api.launch(
			"api-partial-known",
			{ app: "api", target: "app" },
			signal,
		);
		expect(
			(await api.wait(known.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "failed", kind: "launch" });
		expect(stopped.flat()).toContain(partialId);
		expect(infra.sharedService("postgres")?.leases ?? []).toEqual([]);

		await startInfra("restart");
		const ownedRun = await api.admit(
			"api-ok",
			{ app: "api", target: "app-ok" },
			signal,
		);
		await api.execute(ownedRun.id, signal);
		await api.wait(ownedRun.id, 5, signal);
		expect(infra.sharedService("postgres")?.leases).toHaveLength(1);
		const apiJournal = journal.bind("api-client", apiScope.id);
		apiJournal.confirmReleased(apiJournal.owned().map((item) => item.id));
		expect(api.status().owned).toEqual([]);
		const runtime = createRepositoryRuntime({
			repository,
			create: () => ({
				repository,
				scopeId: apiScope.id,
				scope: apiScope,
				execution: api,
			}),
		});
		const multi = createMultiRepositoryExecutionSession(manifest, journal, [
			runtime,
		]);
		expect(await multi.stop("api", signal)).toMatchObject({
			remaining: 0,
		});
		expect(infra.sharedService("postgres")?.leases ?? []).toEqual([]);

		await startInfra("restart-unknown");
		partialMode = "unknown";
		apiDiscovery = 0;
		const stopsBeforeUnknown = stopped.length;
		const unknown = await api.launch(
			"api-partial-unknown",
			{ app: "api", target: "app" },
			signal,
		);
		expect(
			(await api.wait(unknown.operation.id, 5, signal)).receipt,
		).toMatchObject({
			status: "failed",
			kind: "launch",
			run: { kind: "compose", inspectionRequired: true },
		});
		expect(infra.sharedService("postgres")).toMatchObject({
			state: "ready",
			leases: [expect.objectContaining({ app: "api" })],
		});
		expect(stopped).toHaveLength(stopsBeforeUnknown);
		await expect(api.stop("api", signal)).rejects.toThrow(
			"cleanup-unavailable",
		);
		expect(infra.sharedService("postgres")).toMatchObject({
			state: "ready",
			leases: [expect.objectContaining({ app: "api" })],
		});
		partialMode = "none";
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
