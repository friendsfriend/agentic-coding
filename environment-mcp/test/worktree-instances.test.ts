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

test("two worktree instances stay independently observable and stoppable", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-worktree-instances-")),
	);
	const repository = path.join(root, "repo");
	const linked = path.join(root, "linked");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(path.join(repository, "compose.yaml"), "services: {}\n");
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
						id: "compose",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture",
							services: ["api"],
						},
					},
				],
			},
		],
	});
	const stopped: string[][] = [];
	const executor = {
		async composeUp(
			_input: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0],
		) {
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async composeContainers({
			executable,
			allowEmpty,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			if (allowEmpty) return [];
			return [
				Bun.hash(executable.project)
					.toString(16)
					.padStart(12, "0")
					.slice(0, 12),
			];
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stopped.push([...containers]);
			return containers;
		},
		async logs({ containers }: { containers: string[] }) {
			return `logs:${containers.join(",")}`;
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
	try {
		const first = await agent.admit(
			"first",
			{ app: "api", target: "compose", worktree: linked },
			signal,
		);
		await agent.execute(first.id, signal);
		await agent.wait(first.id, 5, signal);
		const second = await agent.admit(
			"second",
			{ app: "api", target: "compose" },
			signal,
		);
		await agent.execute(second.id, signal);
		await agent.wait(second.id, 5, signal);
		const status = agent.status();
		expect(status.owned).toHaveLength(2);
		expect(new Set(status.owned.map((item) => item.workspace)).size).toBe(2);

		await expect(
			agent.admit(
				"repeat",
				{ app: "api", target: "compose", worktree: linked },
				signal,
			),
		).rejects.toThrow("operation-in-progress");
		expect(agent.status().owned).toHaveLength(2);

		await expect(agent.stop("api", signal)).rejects.toThrow(
			"instance-ambiguous",
		);
		await expect(agent.logs("api", 200, signal)).rejects.toThrow(
			"instance-ambiguous",
		);

		const firstStop = await agent.stop("api", signal, undefined, linked);
		expect(firstStop.stopped).toHaveLength(1);
		expect(firstStop.remaining).toBe(0);
		expect(stopped).toHaveLength(1);
		const remaining = agent.status().owned;
		expect(remaining).toHaveLength(1);
		expect(remaining[0]?.workspace).toBe(repository);

		const currentLogs = await agent.logs(
			"api",
			200,
			signal,
			undefined,
			undefined,
			repository,
		);
		expect(currentLogs.output).toContain(remaining[0]?.runtimeId.slice(0, 12));
		expect(currentLogs.output).not.toContain(
			firstStop.stopped[0]?.slice(0, 12),
		);

		const secondStop = await agent.stop("api", signal, undefined, repository);
		expect(secondStop.stopped).toHaveLength(1);
		expect(agent.status().owned).toHaveLength(0);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
