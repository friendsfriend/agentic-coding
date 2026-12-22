import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort, ProcessHandle } from "../src/domain/execution.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

function git(cwd: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
		stdout: "ignore",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

test("process run receipts flow through deferred launch completion", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-launch-process-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "commit", "--allow-empty", "--quiet", "-m", "fixture");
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
						id: "process",
						action: "run",
						runtime: "shell",
						launch: { build: [] },
						executable: {
							kind: "process",
							program: "/bin/sh",
							args: ["-lc", "printf ready"],
							readyText: "ready",
						},
					},
				],
			},
		],
	});
	let ready = true;
	let releaseReady!: (value: boolean) => void;
	let readyStarted!: () => void;
	const readyGate = new Promise<boolean>((resolve) => {
		releaseReady = resolve;
	});
	const started = new Promise<void>((resolve) => {
		readyStarted = resolve;
	});
	const handle: ProcessHandle = {
		pid: 4242,
		async ready() {
			readyStarted();
			return (await readyGate) && ready;
		},
		output() {
			return ready ? "ready" : "not ready";
		},
		exited() {
			return !ready;
		},
		exitCode() {
			return ready ? null : 1;
		},
		async stop() {
			return true;
		},
	};
	const executor = {
		async processStart() {
			return handle;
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
		const launched = await agent.launch(
			"process",
			{ app: "api", target: "process" },
			signal,
		);
		await started;
		const live = agent.read(launched.operation.id);
		expect(live.progress?.steps).toEqual([
			expect.objectContaining({ step: "run", status: "running" }),
		]);
		releaseReady(true);
		expect(
			(await agent.wait(launched.operation.id, 5, signal)).receipt,
		).toMatchObject({
			status: "completed",
			kind: "launch",
			run: { kind: "process", pid: 4242, readiness: "ready" },
		});
		expect(agent.read(launched.operation.id).progress).toBeUndefined();
		ready = false;
		const failed = await agent.launch(
			"process-fail",
			{ app: "api", target: "process", replace: true },
			signal,
		);
		expect(
			(await agent.wait(failed.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "failed", kind: "launch" });
		expect(agent.status().owned).toEqual([]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
