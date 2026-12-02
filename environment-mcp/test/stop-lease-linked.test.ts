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

test("unqualified stop reserves the linked app-subdirectory lease instance before releasing it", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-stop-lease-linked-")),
	);
	const repositoryRoot = path.join(root, "repo");
	const appDirectory = path.join(repositoryRoot, "apps", "api");
	const linked = path.join(root, "linked");
	const linkedTwo = path.join(root, "linked-two");
	const state = path.join(root, "state");
	fs.mkdirSync(appDirectory, { recursive: true });
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(path.join(appDirectory, "compose.yaml"), "services: {}\n");
	git(repositoryRoot, "init", "--quiet");
	git(repositoryRoot, "config", "user.name", "Fixture");
	git(repositoryRoot, "config", "user.email", "fixture@example.invalid");
	git(repositoryRoot, "add", ".");
	git(repositoryRoot, "commit", "--quiet", "-m", "fixture");
	git(repositoryRoot, "worktree", "add", "--quiet", "-b", "linked", linked);
	git(
		repositoryRoot,
		"worktree",
		"add",
		"--quiet",
		"-b",
		"linked-two",
		linkedTwo,
	);
	for (const worktree of [linked, linkedTwo])
		fs.writeFileSync(
			path.join(worktree, "apps", "api", "compose.yaml"),
			"services: {}\n",
		);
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
		repositories: [appDirectory],
		services: [{ id: "postgres", runtime: "docker", binding }],
		apps: [
			{
				id: "infra",
				repository: appDirectory,
				targets: [
					{
						id: "start-postgres",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/configured-only/docker.sock",
							file: path.join(appDirectory, "compose.yaml"),
							project: "environment-mcp",
							services: ["postgres"],
						},
					},
				],
			},
			{
				id: "api",
				repository: appDirectory,
				targets: [
					{
						id: "app",
						action: "run",
						runtime: "compose",
						launch: { build: [] },
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/configured-only/docker.sock",
							file: path.join(appDirectory, "compose.yaml"),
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
							file: path.join(appDirectory, "compose.yaml"),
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
	const apiOkId = "e".repeat(64);
	type Gate = {
		started: Promise<void>;
		release: () => void;
		mark: () => void;
		wait: Promise<void>;
	};
	let gate: Gate | undefined;
	const createGate = (): Gate => {
		let mark: (() => void) | undefined;
		let release: (() => void) | undefined;
		const started = new Promise<void>((resolve) => {
			mark = resolve;
		});
		const wait = new Promise<void>((resolve) => {
			release = resolve;
		});
		const value = {
			started,
			wait,
			mark: () => mark?.(),
			release: () => release?.(),
		};
		gate = value;
		return value;
	};
	const stopped: string[][] = [];
	const executor = {
		async composeUp({
			executable,
		}: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0]) {
			if (executable.services.includes("api") && gate) {
				const current = gate;
				current.mark();
				await current.wait;
			}
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async composeContainers({
			executable,
			allowEmpty,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			if (allowEmpty) return [];
			if (executable.services.includes("postgres")) return [postgresId];
			return [executable.services.includes("api-ok") ? apiOkId : apiId];
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stopped.push([...containers]);
			return containers;
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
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
	const journal = openOperationJournal(state, [appDirectory]);
	const infraScope = journal.createScope("infra", appDirectory, "infra");
	const apiScope = journal.createScope("api", appDirectory, "api");
	const service = createExecutionService(
		manifest,
		journal,
		containers,
		executor,
		{ get: () => undefined },
	);
	const infra = service.bind("infra", infraScope.id);
	const api = service.bind("api", apiScope.id);
	const signal = AbortSignal.timeout(20_000);
	try {
		const start = await infra.admit(
			"start",
			{ app: "infra", target: "start-postgres" },
			signal,
		);
		await infra.execute(start.id, signal);
		await infra.wait(start.id, 5, signal);
		const firstGate = createGate();
		const launch = api.launch(
			"api",
			{ app: "api", target: "app", worktree: linked },
			signal,
		);
		await firstGate.started;
		expect(infra.sharedService("postgres")?.leases).toMatchObject([
			{ app: "api", workspace: path.join(linked, "apps", "api") },
		]);
		const runtime = createRepositoryRuntime({
			repository: appDirectory,
			create: () => ({
				repository: appDirectory,
				scopeId: apiScope.id,
				scope: apiScope,
				execution: api,
			}),
		});
		const multi = createMultiRepositoryExecutionSession(manifest, journal, [
			runtime,
		]);
		await expect(multi.stop("api", signal)).rejects.toThrow(
			"operation-in-progress",
		);
		expect(infra.sharedService("postgres")?.leases).toHaveLength(1);
		expect(stopped).toEqual([]);
		firstGate.release();
		expect(
			(await api.wait((await launch).operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(await multi.stop("api", signal)).toMatchObject({ remaining: 0 });
		expect(infra.sharedService("postgres")?.leases ?? []).toEqual([]);

		const restarted = await infra.admit(
			"restart",
			{ app: "infra", target: "start-postgres" },
			signal,
		);
		await infra.execute(restarted.id, signal);
		await infra.wait(restarted.id, 5, signal);
		const owned = await api.admit(
			"owned",
			{ app: "api", target: "app-ok", worktree: linked },
			signal,
		);
		await api.execute(owned.id, signal);
		await api.wait(owned.id, 5, signal);
		const secondGate = createGate();
		const secondLaunch = api.launch(
			"second",
			{ app: "api", target: "app", worktree: linkedTwo },
			signal,
		);
		await secondGate.started;
		expect(infra.sharedService("postgres")?.leases).toHaveLength(2);
		await expect(multi.stop("api", signal)).rejects.toThrow(
			"instance-ambiguous",
		);
		expect(await multi.stop("api", signal, undefined, linked)).toMatchObject({
			remaining: 0,
		});
		expect(infra.sharedService("postgres")?.leases).toHaveLength(1);
		secondGate.release();
		await api.wait((await secondLaunch).operation.id, 5, signal);
		expect(await multi.stop("api", signal, undefined, linkedTwo)).toMatchObject(
			{
				remaining: 0,
			},
		);
		expect(infra.sharedService("postgres")?.leases ?? []).toEqual([]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
