import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort, ProcessHandle } from "../src/domain/execution.ts";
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

test("worktree-root controls select app-subdirectory instances for logs, telemetry and stop", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-instance-selectors-")),
	);
	const repositoryRoot = path.join(root, "repo");
	const appDirectory = path.join(repositoryRoot, "apps", "api");
	const linked = path.join(root, "linked");
	const state = path.join(root, "state");
	fs.mkdirSync(appDirectory, { recursive: true });
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(path.join(appDirectory, "compose.yaml"), "services: {}\n");
	git(repositoryRoot, "init", "--quiet");
	git(repositoryRoot, "config", "user.name", "Fixture");
	git(repositoryRoot, "config", "user.email", "fixture@example.invalid");
	git(repositoryRoot, "add", ".");
	git(repositoryRoot, "commit", "--quiet", "-m", "fixture");
	const added = Bun.spawnSync(
		[
			"git",
			"-C",
			repositoryRoot,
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
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [appDirectory],
		services: [],
		apps: [
			{
				id: "api",
				repository: appDirectory,
				targets: [
					{
						id: "compose",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(appDirectory, "compose.yaml"),
							project: "fixture",
							services: ["api"],
						},
					},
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
	const composeId = "a".repeat(64);
	const stopped: string[][] = [];
	const handle: ProcessHandle = {
		pid: 4242,
		async ready() {
			return true;
		},
		output() {
			return "ready\nprocess line";
		},
		exited() {
			return false;
		},
		exitCode() {
			return null;
		},
		async stop() {
			return true;
		},
	};
	const executor = {
		async composeUp() {
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async composeContainers({ allowEmpty }: { allowEmpty?: boolean }) {
			return allowEmpty ? [] : [composeId];
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async containerIdentities({ containers }: { containers: string[] }) {
			return containers.map((container) => ({
				container,
				imageId: `sha256:${"b".repeat(64)}`,
			}));
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stopped.push([...containers]);
			return containers;
		},
		async logs() {
			return "container line";
		},
		async processStart() {
			return handle;
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [appDirectory]);
	const scope = journal.createScope("client", appDirectory, "scope");
	const service = createExecutionService(
		manifest,
		journal,
		{} as never,
		executor,
		{ get: () => undefined },
		{ telemetryDirectory: state },
	);
	const agent = service.bind("client", scope.id);
	const runtime = createRepositoryRuntime({
		repository: appDirectory,
		create: () => ({
			repository: appDirectory,
			scopeId: scope.id,
			scope,
			execution: agent,
		}),
	});
	const multi = createMultiRepositoryExecutionSession(manifest, journal, [
		runtime,
	]);
	const signal = AbortSignal.timeout(20_000);
	const run = async (requestId: string, target: string) => {
		const operation = await agent.admit(
			requestId,
			{ app: "api", target, worktree: linked },
			signal,
		);
		await agent.execute(operation.id, signal);
		return agent.wait(operation.id, 5, signal);
	};
	try {
		expect((await run("compose", "compose")).receipt).toMatchObject({
			status: "completed",
			kind: "compose",
		});
		expect((await run("process", "process")).receipt).toMatchObject({
			status: "completed",
			kind: "process",
		});
		const instances = agent.status().owned;
		expect(instances).toHaveLength(2);
		expect(new Set(instances.map((item) => item.workspace))).toEqual(
			new Set([path.join(linked, "apps", "api")]),
		);

		const logs = await multi.logs(
			"api",
			200,
			signal,
			undefined,
			undefined,
			linked,
		);
		expect(logs.output).toContain("container line");
		expect(logs.output).toContain("process line");

		const telemetry = agent.telemetry("api", undefined, appDirectory, linked);
		expect(telemetry).toMatchObject({ app: "api" });

		const stop = await multi.stop("api", signal, undefined, linked);
		expect(stop.stopped).toEqual(
			expect.arrayContaining(["pid:4242", composeId.slice(0, 12)]),
		);
		expect(stop.remaining).toBe(0);
		expect(agent.status().owned).toEqual([]);
		expect(stopped.flat()).toContain(composeId);

		// A previously valid selector must not retain family authority after its
		// directory is replaced by an unrelated Git repository.
		fs.renameSync(linked, path.join(root, "old-linked"));
		fs.mkdirSync(linked);
		git(linked, "init", "--quiet");
		await expect(
			agent.admit(
				"replaced-worktree",
				{ app: "api", target: "compose", worktree: linked },
				signal,
			),
		).rejects.toMatchObject({ code: "worktree-unsupported" });
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
