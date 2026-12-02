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

test("a deferred process interruption stays inspection-required in the launch receipt", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-process-interrupt-")),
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
						id: "app",
						action: "run",
						runtime: "shell",
						launch: { build: [] },
						executable: {
							kind: "process",
							program: "/bin/true",
							args: [],
						},
					},
				],
			},
		],
	});
	const executor = {
		async processStart() {
			return {
				pid: 4242,
				async ready() {
					return false;
				},
				output() {
					return "";
				},
				exited() {
					return true;
				},
				exitCode() {
					return 1;
				},
				async stop() {
					return false;
				},
			};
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
	const signal = new AbortController().signal;
	try {
		const launched = await agent.launch(
			"launch",
			{ app: "api", target: "app" },
			signal,
		);
		const receipt = (await agent.wait(launched.operation.id, 5, signal))
			.receipt;
		expect(receipt).toMatchObject({
			status: "failed",
			kind: "launch",
			inspectionRequired: true,
			failure: { step: "run", code: "run-uncertain" },
			run: { kind: "process", status: "failed" },
		});
		expect(agent.status().owned).toEqual([
			expect.objectContaining({ kind: "process", runtimeId: "pid:4242" }),
		]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
