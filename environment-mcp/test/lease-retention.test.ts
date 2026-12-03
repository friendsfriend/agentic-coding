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

test("direct and launch uncertainty retain shared-service leases until exact cleanup", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-lease-retention-")),
	);
	const repository = path.join(root, "repo");
	const linked = path.join(root, "linked");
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
	const added = Bun.spawnSync(
		[
			"git",
			"-C",
			repository,
			"worktree",
			"add",
			"--quiet",
			"-b",
			"linked",
			linked,
		],
		{ stdout: "ignore", stderr: "ignore" },
	);
	if (added.exitCode !== 0) throw new Error("Fixture worktree failed");
	fs.writeFileSync(path.join(linked, "compose.yaml"), "services: {}\n");
	const binding = (name: string, project: string) => ({
		kind: "docker-container" as const,
		socket: "/configured-only/docker.sock",
		containerName: name,
		image: "fixture:17",
		labels: { "com.docker.compose.project": project },
		network: { name: project, alias: name.replace("environment-mcp-", "") },
		readiness: "running" as const,
	});
	const cacheBinding = binding(
		"environment-mcp-cache",
		"environment-mcp-cache",
	);
	const storeBinding = binding(
		"environment-mcp-store",
		"environment-mcp-store",
	);
	const cacheId = "a".repeat(64);
	const storeId = "b".repeat(64);
	const retainedId = "d".repeat(64);
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [
			{
				id: "cache",
				runtime: "docker",
				binding: {
					...cacheBinding,
					start: { app: "infra", target: "start-cache" },
				},
			},
			{
				id: "store",
				runtime: "docker",
				binding: {
					...storeBinding,
					start: { app: "infra", target: "start-store" },
				},
			},
		],
		apps: [
			{
				id: "infra",
				repository,
				targets: [
					{
						id: "start-cache",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: compose,
							project: "environment-mcp-cache",
							services: ["cache"],
						},
					},
					{
						id: "start-store",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: compose,
							project: "environment-mcp-store",
							services: ["store"],
						},
					},
				],
			},
			{
				id: "direct",
				repository,
				targets: [
					{
						id: "partial",
						action: "run",
						runtime: "compose",
						dependsOn: [{ service: "cache", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: compose,
							project: "direct-project",
							services: ["direct-api"],
						},
					},
				],
			},
			{
				id: "retained",
				repository,
				targets: [
					{
						id: "partial",
						action: "run",
						runtime: "compose",
						launch: { build: [] },
						dependsOn: [{ service: "store", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: compose,
							project: "retained-project",
							services: ["retained-api"],
						},
					},
				],
			},
		],
	});
	const discovery = new Map<string, number>();
	const stopped: string[][] = [];
	const containers = {
		async inspect(current: {
			containerName: string;
			image: string;
			labels: Record<string, string>;
			network: { name: string; alias: string };
		}) {
			const cache = current.containerName === "environment-mcp-cache";
			const id = cache ? cacheId : storeId;
			return {
				status: "present" as const,
				document: {
					Id: id,
					Name: `/${current.containerName}`,
					Created: "2026-01-01T00:00:00Z",
					Image: `sha256:${"e".repeat(64)}`,
					Config: { Image: current.image, Labels: current.labels },
					State: {
						Running: true,
						Paused: false,
						Restarting: false,
						Dead: false,
						StartedAt: "2026-01-01T00:01:00Z",
					},
					NetworkSettings: {
						Networks: {
							[current.network.name]: {
								NetworkID: "f".repeat(64),
								Aliases: [current.network.alias],
							},
						},
					},
				},
			};
		},
	} as unknown as ContainerInspectionPort;
	const executor = {
		async composeUp({
			executable,
		}: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0]) {
			const failed = executable.services.includes("retained-api");
			return {
				exitCode: failed ? 1 : 0,
				timedOut: false,
				output: failed ? "run failed" : "",
				truncated: false,
			};
		},
		async composeContainers({
			executable,
			allowEmpty,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			if (executable.services.includes("cache"))
				return allowEmpty ? [] : [cacheId];
			if (executable.services.includes("store"))
				return allowEmpty ? [] : [storeId];
			if (executable.services.includes("direct-api")) {
				if (allowEmpty) return [];
				throw new Error("post-discovery-unavailable");
			}
			const count = (discovery.get("retained") ?? 0) + 1;
			discovery.set("retained", count);
			if (count === 1) return [];
			return [retainedId];
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers: ids }: { containers: string[] }) {
			stopped.push([...ids]);
			return ids.includes(retainedId) ? [] : ids;
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const infraScope = journal.createScope("infra", repository, "infra");
	const directScope = journal.createScope("direct", repository, "direct");
	const retainedScope = journal.createScope("retained", repository, "retained");
	const service = createExecutionService(
		manifest,
		journal,
		containers,
		executor,
		{ get: () => undefined },
	);
	const infra = service.bind("infra", infraScope.id);
	const direct = service.bind("direct", directScope.id);
	const retained = service.bind("retained", retainedScope.id);
	const signal = new AbortController().signal;
	const start = async (target: string, worktree?: string) => {
		const operation = await infra.admit(
			target,
			{ app: "infra", target, ...(worktree ? { worktree } : {}) },
			signal,
		);
		await infra.execute(operation.id, signal);
		await infra.wait(operation.id, 5, signal);
	};
	try {
		await start("start-cache");
		await start("start-store", linked);
		const partial = await direct.admit(
			"direct-partial",
			{ app: "direct", target: "partial" },
			signal,
		);
		await direct.execute(partial.id, signal);
		expect((await direct.wait(partial.id, 5, signal)).receipt).toMatchObject({
			status: "failed",
			kind: "compose",
			inspectionRequired: true,
		});
		expect(infra.sharedService("cache")).toMatchObject({
			state: "ready",
			leases: [expect.objectContaining({ scope: directScope.id })],
		});
		await retained.stop("retained", signal).catch(() => undefined);
		expect(infra.sharedService("cache")?.leases).toHaveLength(1);

		const launch = await retained.launch(
			"retained-partial",
			{ app: "retained", target: "partial" },
			signal,
		);
		const receipt = (await retained.wait(launch.operation.id, 5, signal))
			.receipt;
		expect(receipt).toMatchObject({
			status: "failed",
			kind: "launch",
			inspectionRequired: true,
			failure: { step: "run", code: "cleanup-failed" },
		});
		expect(stopped.flat()).toContain(retainedId);
		expect(
			retained.status().owned.filter((item) => item.runtimeId === retainedId),
		).toHaveLength(1);
		expect(infra.sharedService("store")).toMatchObject({
			state: "ready",
			leases: [expect.objectContaining({ scope: retainedScope.id })],
		});
		await expect(direct.shutdown()).rejects.toThrow("cleanup-unavailable");
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
