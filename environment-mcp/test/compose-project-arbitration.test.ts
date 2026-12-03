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

test("disjoint workloads share a Compose project without sharing lifecycle authority", async () => {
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
	const target = (id: string, project: string, service: string) => ({
		id,
		action: "run" as const,
		runtime: "compose" as const,
		launch: { build: [] },
		executable: {
			kind: "compose" as const,
			socket: "/fixture/docker.sock",
			file: path.join(repository, "compose.yaml"),
			project,
			services: [service],
		},
	});
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [],
		apps: [
			{ id: "one", repository, targets: [target("app", "shared", "api")] },
			{ id: "two", repository, targets: [target("app", "shared", "web")] },
			{ id: "three", repository, targets: [target("app", "other", "api")] },
			{ id: "overlap", repository, targets: [target("app", "shared", "api")] },
		],
	});
	let releaseShared: (() => void) | undefined;
	let sharedStarted: (() => void) | undefined;
	const started = new Promise<void>((resolve) => {
		sharedStarted = resolve;
	});
	const gate = new Promise<void>((resolve) => {
		releaseShared = resolve;
	});
	let gateSharedOnce = true;
	let failWeb = false;
	let throwAfterCreate = false;
	let count = 0;
	const live = new Map<string, string>();
	const stopped: string[] = [];
	const ready: string[][] = [];
	const key = (executable: { project: string; services: string[] }) =>
		`${executable.project}/${executable.services[0]}`;
	const executor = {
		async composeContainers({
			executable,
		}: Parameters<ExecutionPort["composeContainers"]>[0]) {
			if (executable.project === "shared" && gateSharedOnce) {
				gateSharedOnce = false;
				sharedStarted?.();
				await gate;
			}
			const id = live.get(key(executable));
			return id ? [id] : [];
		},
		async composeUp({ executable }: Parameters<ExecutionPort["composeUp"]>[0]) {
			live.set(key(executable), (++count).toString(16).padStart(64, "0"));
			if (throwAfterCreate) throw new Error("post-create observation failed");
			return {
				exitCode: failWeb ? 1 : 0,
				timedOut: false,
				output: "",
				truncated: false,
			};
		},
		async containersReady({
			containers,
		}: Parameters<ExecutionPort["containersReady"]>[0]) {
			ready.push([...containers]);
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
		const first = agentA.launch("one", { app: "one", target: "app" }, signal);
		await started;
		await expect(
			agentB.launch("two", { app: "two", target: "app" }, signal),
		).rejects.toThrow("operation-in-progress");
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
		releaseShared?.();
		const launched = await first;
		expect(
			(await agentA.wait(launched.operation.id, 5, signal)).receipt,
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
		expect(count).toBe(2);
		failWeb = true;
		const partialId = "3".padStart(64, "0");
		expect(await launch("partial", "two")).toMatchObject({
			status: "failed",
			run: { kind: "compose", containers: [partialId] },
		});
		expect(stopped).toEqual([partialId]);
		failWeb = false;
		expect(await launch("web", "two")).toMatchObject({ status: "completed" });
		const web = live.get("shared/web");
		if (!web) throw new Error("missing web fixture identity");
		expect(ready.at(-1)).toEqual([web]);
		expect(await launch("replace-web", "two", true)).toMatchObject({
			status: "completed",
			replaced: true,
		});
		const replacement = live.get("shared/web");
		if (!replacement) throw new Error("missing replacement fixture identity");
		expect(replacement).not.toBe(web);
		await agentB.stop("two", signal);
		expect(stopped).toEqual([partialId, web, replacement]);
		expect(live.get("shared/api")).toBe(api);
		expect(agentA.status().owned.map((item) => item.runtimeId)).toEqual([api]);
		failWeb = true;
		throwAfterCreate = true;
		const last = "6".padStart(64, "0");
		expect(await launch("unsettled", "two")).toMatchObject({
			status: "failed",
			inspectionRequired: true,
			run: { containers: [last] },
		});
		expect(stopped).toEqual([partialId, web, replacement, last]);
		expect(live.get("shared/api")).toBe(api);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
