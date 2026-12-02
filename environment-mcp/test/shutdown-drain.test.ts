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

test("graceful shutdown drains a cancelled dispatch before claiming final cleanup", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-shutdown-drain-")),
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
	let releaseReady: (() => void) | undefined;
	let readyStarted: (() => void) | undefined;
	const readyGate = new Promise<void>((resolve) => {
		readyStarted = resolve;
	});
	const readyWait = new Promise<void>((resolve) => {
		releaseReady = resolve;
	});
	let stopped = 0;
	const handle: ProcessHandle = {
		pid: 4400,
		async ready() {
			readyStarted?.();
			await readyWait;
			return true;
		},
		output() {
			return "ready";
		},
		exited() {
			return false;
		},
		exitCode() {
			return null;
		},
		async stop() {
			stopped++;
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
		const operation = await agent.admit(
			"run",
			{ app: "api", target: "process" },
			signal,
		);
		await agent.execute(operation.id, signal);
		await readyGate;
		expect(agent.status().owned).toHaveLength(1);
		let settled = false;
		const shutdown = agent.shutdown().finally(() => {
			settled = true;
		});
		await new Promise((resolve) => setImmediate(resolve));
		expect(settled).toBe(false);
		expect(stopped).toBe(0);
		releaseReady?.();
		await shutdown;
		expect(stopped).toBeGreaterThanOrEqual(1);
		expect(agent.status().owned).toEqual([]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
