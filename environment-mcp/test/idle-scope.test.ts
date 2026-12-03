import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { createIdleReaper } from "../src/services/idle-reaper.ts";
import {
	closeIdleRepository,
	createMultiRepositoryExecutionSession,
	createRepositoryRuntime,
} from "../src/services/multi-repository-session.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

test("an idle repository scope closes and reopens while retaining historical scope lookup", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-idle-scope-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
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
		const result = Bun.spawnSync(["git", "-C", repository, ...args]);
		if (result.exitCode !== 0) throw new Error("Fixture Git failed");
	}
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
						id: "run",
						action: "run",
						runtime: "shell",
						executable: {
							kind: "command",
							program: "/bin/true",
							args: [],
							env: {},
							envRefs: {},
						},
					},
				],
			},
		],
	});
	const journal = openOperationJournal(state, [repository]);
	const execution = createExecutionService(
		manifest,
		journal,
		{ inspect: async () => ({ status: "absent" as const }) },
		{
			command: async () => ({
				exitCode: 0,
				timedOut: false,
				output: "completed",
				truncated: false,
			}),
		} as unknown as ExecutionPort,
		{ get: () => undefined },
	);
	const runtime = createRepositoryRuntime({
		repository,
		create: () => {
			const scope = journal.createScope("client", repository, randomUUID());
			return {
				repository,
				scopeId: scope.id,
				scope,
				execution: execution.bind("client", scope.id),
			};
		},
	});
	const first = runtime.current.scopeId;
	const session = createMultiRepositoryExecutionSession(manifest, journal, [
		runtime,
	]);
	const signal = new AbortController().signal;
	let now = 0;
	let activity = now;
	const reaper = createIdleReaper(
		[
			{
				lastActivity: () => activity,
				touch: (at) => {
					activity = at;
				},
				isBusy: () => session.isBusy(),
				ownedApps: () => [],
				stopApp: async () => {
					throw new Error("This scenario owns no applications");
				},
				close: async () => {
					await closeIdleRepository(runtime, journal);
				},
			},
		],
		60_000,
		{ now: () => now, signal },
	);
	try {
		await reaper.tick();
		expect(session.status().scope.state).toBe("active");
		now = 60_000;
		await reaper.tick();
		expect(session.status().scope.state).toBe("closed");
		expect(session.history().operations).toEqual([]);
		expect(session.status().scope.state).toBe("closed");
		const issued = await session.executeIntent(
			"idle-reopen",
			{ app: "api", target: "run" },
			signal,
		);
		expect(await session.wait(issued.operation.id, 5, signal)).toMatchObject({
			operation: { state: "completed" },
			receipt: { status: "completed", kind: "command", output: "completed" },
		});
		expect(session.status().scope.state).toBe("active");
		expect(session.status().scope.id).not.toBe(first);
		expect(runtime.find(first)?.scope.state).toBe("closed");
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
