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

test("shared Compose workloads serialize startup and overlap exact readiness", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-compose-project-")),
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
	const target = (project: string, service: string, app?: string) => ({
		id: "app",
		action: "run" as const,
		runtime: "compose" as const,
		launch: { build: app ? [{ app, target: "image" }] : [] },
		executable: {
			kind: "compose" as const,
			socket: "/fixture/docker.sock",
			file: path.join(repository, "compose.yaml"),
			project,
			services: [service],
		},
	});
	const buildingApp = (id: string, workload: string) => ({
		id,
		repository,
		targets: [
			{
				id: "image",
				action: "build",
				runtime: "docker",
				buildOutput: workload,
				executable: {
					kind: "docker-build",
					socket: "/fixture/docker.sock",
					context: repository,
					dockerfileSource: `FROM scratch\n# ${workload}\n`,
					image: `fixture-${workload}:latest`,
				},
			},
			target("shared", workload, id),
		],
	});
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [],
		apps: [
			buildingApp("one", "api"),
			buildingApp("two", "web"),
			{ id: "three", repository, targets: [target("other", "api")] },
			{ id: "worker", repository, targets: [target("shared", "worker")] },
			{
				id: "overlap",
				repository,
				targets: [
					target("shared", "api"),
					{ ...target("shared", "web"), id: "web" },
				],
			},
		],
	});
	const apiBuilding = Promise.withResolvers<void>();
	const webBuilding = Promise.withResolvers<void>();
	const releaseApiBuild = Promise.withResolvers<void>();
	const releaseWebBuild = Promise.withResolvers<void>();
	const replacingWeb = Promise.withResolvers<void>();
	const releaseReplacement = Promise.withResolvers<void>();
	const sharedStarted = Promise.withResolvers<void>();
	const releaseShared = Promise.withResolvers<void>();
	const apiReadiness = Promise.withResolvers<void>();
	const releaseApiReadiness = Promise.withResolvers<void>();
	const webReadiness = Promise.withResolvers<void>();
	const failWebReadiness = Promise.withResolvers<void>();
	const workerStarted = Promise.withResolvers<void>();
	const releaseWorker = Promise.withResolvers<void>();
	const workerReadiness = Promise.withResolvers<void>();
	const releaseWorkerReadiness = Promise.withResolvers<void>();
	let failWeb = false;
	let gateWebReadiness = false;
	let gateReplacement = false;
	let throwAfterCreate = false;
	let count = 0;
	const live = new Map<string, string>();
	const stopped: string[] = [];
	const ready: string[][] = [];
	const observations: string[] = [];
	const key = (executable: { project: string; services: string[] }) =>
		`${executable.project}/${executable.services[0]}`;
	const executor = {
		async dockerBuild({
			executable,
		}: Parameters<ExecutionPort["dockerBuild"]>[0]) {
			const api = executable.dockerfileSource?.includes("# api");
			(api ? apiBuilding : webBuilding).resolve();
			await (api ? releaseApiBuild : releaseWebBuild).promise;
			if (!api && gateReplacement) {
				replacingWeb.resolve();
				await releaseReplacement.promise;
			}
			return {
				exitCode: 0,
				timedOut: false,
				output: "",
				truncated: false,
				imageId: `sha256:${(api ? "a" : "b").repeat(64)}`,
			};
		},
		async composeContainers({
			executable,
		}: Parameters<ExecutionPort["composeContainers"]>[0]) {
			observations.push(key(executable));
			const id = live.get(key(executable));
			return id ? [id] : [];
		},
		async composeUp({ executable }: Parameters<ExecutionPort["composeUp"]>[0]) {
			if (key(executable) === "shared/api") {
				sharedStarted.resolve();
				await releaseShared.promise;
			}
			if (key(executable) === "shared/worker") {
				workerStarted.resolve();
				await releaseWorker.promise;
			}
			live.set(key(executable), (++count).toString(16).padStart(64, "0"));
			if (throwAfterCreate) throw new Error("post-create observation failed");
			return {
				exitCode: failWeb && key(executable) === "shared/web" ? 1 : 0,
				timedOut: false,
				output: "",
				truncated: false,
			};
		},
		async containersReady({
			containers,
		}: Parameters<ExecutionPort["containersReady"]>[0]) {
			ready.push([...containers]);
			if (containers.includes(live.get("shared/api") ?? "")) {
				apiReadiness.resolve();
				await releaseApiReadiness.promise;
			}
			if (containers.includes(live.get("shared/worker") ?? "")) {
				workerReadiness.resolve();
				await releaseWorkerReadiness.promise;
			}
			if (
				gateWebReadiness &&
				containers.includes(live.get("shared/web") ?? "")
			) {
				webReadiness.resolve();
				await failWebReadiness.promise;
				throw new Error("web readiness observation failed");
			}
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({
			containers,
		}: Parameters<ExecutionPort["stopContainers"]>[0]) {
			stopped.push(...containers);
			for (const [service, id] of live)
				if (containers.includes(id)) live.delete(service);
			return [...containers];
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const scopeA = journal.createScope("client-a", repository, "a");
	const scopeB = journal.createScope("client-b", repository, "b");
	const service = createExecutionService(
		manifest,
		journal,
		{} as never,
		executor,
		{ get: () => undefined },
	);
	const agentA = service.bind("client-a", scopeA.id);
	const agentB = service.bind("client-b", scopeB.id);
	const signal = AbortSignal.timeout(20_000);
	try {
		const first = await agentA.launch(
			"one",
			{ app: "one", target: "app" },
			signal,
		);
		await apiBuilding.promise;
		const second = await agentB.launch(
			"two",
			{ app: "two", target: "app" },
			signal,
		);
		await webBuilding.promise;
		expect(observations).toEqual([]);
		releaseApiBuild.resolve();
		await sharedStarted.promise;
		const direct = await agentB.executeIntent(
			"direct",
			{ app: "overlap", target: "app" },
			signal,
		);
		agentB.cancelTask(direct.operation.id);
		expect(
			(await agentB.wait(direct.operation.id, 5, signal)).operation,
		).toMatchObject({
			state: "completed",
			inspectionRequired: false,
		});
		releaseWebBuild.resolve();
		expect(agentB.status().owned).toEqual([]);
		const other = await agentB.launch(
			"three",
			{ app: "three", target: "app" },
			signal,
		);
		expect(
			(await agentB.wait(other.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(agentB.status().owned).toHaveLength(1);
		expect(observations.filter((item) => item.startsWith("shared/"))).toEqual([
			"shared/api",
		]);
		const replay = await agentB.launch(
			"two",
			{ app: "two", target: "app" },
			signal,
		);
		expect(replay.operation.id).toBe(second.operation.id);
		releaseShared.resolve();
		await apiReadiness.promise;
		expect(
			(await agentB.wait(second.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		await expect(agentA.stop("one", signal)).rejects.toThrow(
			"operation-in-progress",
		);
		releaseApiReadiness.resolve();
		expect(
			(await agentA.wait(first.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		const api = live.get("shared/api");
		if (!api) throw new Error("missing api fixture identity");
		expect(agentA.status().owned.map((item) => item.runtimeId)).toEqual([api]);

		const launch = async (id: string, app: string, replace = false) => {
			const launched = await agentB.launch(
				id,
				{ app, target: "app", replace },
				signal,
			);
			return (await agentB.wait(launched.operation.id, 5, signal)).receipt;
		};
		expect(await launch("overlap", "overlap")).toMatchObject({
			status: "failed",
			failure: { step: "run", code: "operation-in-progress" },
		});
		expect(count).toBe(3);
		const web = live.get("shared/web");
		if (!web) throw new Error("missing web fixture identity");
		expect(ready.at(-1)).toEqual([web]);
		gateReplacement = true;
		const replacing = await agentB.launch(
			"replace-web",
			{ app: "two", target: "app", replace: true },
			signal,
		);
		await replacingWeb.promise;
		expect(live.has("shared/web")).toBe(false);
		const observationCount = observations.length;
		const competing = await agentA.executeIntent(
			"take-vacant-web",
			{ app: "overlap", target: "web" },
			signal,
		);
		expect(observations).toHaveLength(observationCount);
		releaseReplacement.resolve();
		expect(
			(await agentB.wait(replacing.operation.id, 5, signal)).receipt,
		).toMatchObject({
			status: "completed",
			replaced: true,
		});
		expect(
			(await agentA.wait(competing.operation.id, 5, signal)).operation.state,
		).toBe("completed");
		expect(count).toBe(4);
		const replacement = live.get("shared/web");
		if (!replacement) throw new Error("missing replacement fixture identity");
		expect(replacement).not.toBe(web);
		await agentB.stop("two", signal);
		expect(stopped).toEqual([web, replacement]);
		expect(live.get("shared/api")).toBe(api);
		expect(agentA.status().owned.map((item) => item.runtimeId)).toEqual([api]);
		failWeb = true;
		const partialId = "5".padStart(64, "0");
		expect(await launch("partial", "two")).toMatchObject({
			status: "failed",
			run: { kind: "compose", containers: [partialId] },
		});
		expect(stopped).toEqual([web, replacement, partialId]);
		throwAfterCreate = true;
		const last = "6".padStart(64, "0");
		expect(await launch("unsettled", "two")).toMatchObject({
			status: "failed",
			inspectionRequired: true,
			run: { containers: [last] },
		});
		expect(stopped).toEqual([web, replacement, partialId, last]);
		expect(live.get("shared/api")).toBe(api);

		failWeb = false;
		throwAfterCreate = false;
		gateWebReadiness = true;
		const failing = await agentB.launch(
			"readiness-failure",
			{ app: "two", target: "app" },
			signal,
		);
		await webReadiness.promise;
		const failedWeb = live.get("shared/web");
		if (!failedWeb) throw new Error("missing failed web fixture identity");
		const worker = await agentA.executeIntent(
			"worker",
			{ app: "worker", target: "app" },
			signal,
		);
		await workerStarted.promise;
		failWebReadiness.resolve();
		releaseWorker.resolve();
		await workerReadiness.promise;
		expect(
			(await agentB.wait(failing.operation.id, 5, signal)).receipt,
		).toMatchObject({
			status: "failed",
			failure: { step: "run", code: "launch-failed" },
		});
		expect(stopped).toEqual([web, replacement, partialId, last, failedWeb]);
		expect(live.get("shared/api")).toBe(api);
		expect(live.has("shared/worker")).toBe(true);
		releaseWorkerReadiness.resolve();
		expect(
			(await agentA.wait(worker.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "compose" });
	} finally {
		releaseApiBuild.resolve();
		releaseWebBuild.resolve();
		releaseReplacement.resolve();
		releaseShared.resolve();
		releaseApiReadiness.resolve();
		failWebReadiness.resolve();
		releaseWorker.resolve();
		releaseWorkerReadiness.resolve();
		await Promise.allSettled([agentA.shutdown(), agentB.shutdown()]);
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
