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

test("confirmed process readiness failure retires its telemetry so a rerun installs live telemetry", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-process-telemetry-")),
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
							telemetry: "otlp-http-json",
						},
					},
				],
			},
		],
	});
	let ready = false;
	let pid = 4300;
	const executor = {
		async processStart() {
			const handle: ProcessHandle = {
				pid: ++pid,
				async ready() {
					return ready;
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
		{ telemetryDirectory: state },
	);
	const agent = service.bind("client", scope.id);
	const signal = AbortSignal.timeout(20_000);
	const run = async (requestId: string) => {
		const operation = await agent.admit(
			requestId,
			{ app: "api", target: "process" },
			signal,
		);
		await agent.execute(operation.id, signal);
		return agent.wait(operation.id, 5, signal);
	};
	try {
		expect((await run("failed")).receipt).toMatchObject({
			status: "failed",
			kind: "process",
		});
		expect(agent.status().owned).toEqual([]);
		ready = true;
		expect((await run("success")).receipt).toMatchObject({
			status: "completed",
			kind: "process",
		});
		expect(agent.telemetry("api")).toMatchObject({ app: "api" });
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
