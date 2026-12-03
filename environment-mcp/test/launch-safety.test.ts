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

test("launch transitions serialize and an incomplete replacement is refused", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-launch-safety-")),
	);
	const repository = path.join(root, "repo");
	const linked = path.join(root, "linked");
	const linkedFail = path.join(root, "linked-fail");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(path.join(repository, "compose.yaml"), "services: {}\n");
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	for (const [branch, directory] of [
		["linked", linked],
		["linked-fail", linkedFail],
	] as const) {
		const added = Bun.spawnSync(
			[
				"git",
				"-C",
				repository,
				"worktree",
				"add",
				"--quiet",
				"-b",
				branch,
				directory,
			],
			{ stdout: "ignore", stderr: "ignore" },
		);
		if (added.exitCode !== 0) throw new Error("Fixture worktree failed");
		fs.writeFileSync(path.join(directory, "compose.yaml"), "services: {}\n");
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
						id: "image",
						action: "build",
						runtime: "docker",
						buildOutput: "api-image",
						executable: {
							kind: "docker-build",
							socket: "/fixture/docker.sock",
							context: repository,
							dockerfileSource: "FROM scratch\n",
							image: "fixture:latest",
						},
					},
					{
						id: "app",
						action: "run",
						runtime: "compose",
						launch: { build: [{ app: "api", target: "image" }] },
						serviceImages: { api: "api-image" },
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture",
							services: ["api"],
						},
					},
					{
						id: "podman",
						action: "run",
						runtime: "compose",
						launch: { build: [] },
						executable: {
							kind: "compose",
							provider: "podman",
							socket: "/fixture/podman.sock",
							source: "services: {api: {image: example}}",
							project: "fixture",
							services: ["api"],
						},
					},
					{
						id: "direct",
						action: "run",
						runtime: "compose",
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture-direct",
							services: ["direct"],
						},
					},
				],
			},
		],
	});
	let buildGate: Promise<void> | undefined;
	let releaseBuild: (() => void) | undefined;
	let failStop = false;
	let failApiRun = false;
	let composeCount = 0;
	const stopped: string[][] = [];
	const executor = {
		async dockerBuild() {
			if (buildGate) await buildGate;
			return {
				exitCode: 0,
				timedOut: false,
				output: "built",
				truncated: false,
				imageId: `sha256:${"a".repeat(64)}`,
			};
		},
		async composeUp({
			executable,
		}: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0]) {
			composeCount++;
			const failed = failApiRun && executable.services.includes("api");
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
			if (allowEmpty) return [];
			return [
				executable.services.includes("direct")
					? "d".repeat(64)
					: "b".repeat(64),
			];
		},
		async containerIdentities({ containers }: { containers: string[] }) {
			return containers.map((container) => ({
				container,
				imageId: `sha256:${"a".repeat(64)}`,
				service: "api",
			}));
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stopped.push([...containers]);
			return failStop ? [] : containers;
		},
		async logs() {
			return "";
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
		buildGate = new Promise<void>((resolve) => {
			releaseBuild = resolve;
		});
		const first = await agent.launch(
			"first",
			{ app: "api", target: "app", worktree: linked },
			signal,
		);
		await expect(
			agent.launch(
				"concurrent",
				{ app: "api", target: "app", worktree: linked },
				signal,
			),
		).rejects.toThrow("operation-in-progress");
		expect(
			await agent.launch(
				"first",
				{ app: "api", target: "app", worktree: linked },
				signal,
			),
		).toMatchObject({ operation: { id: first.operation.id, state: "issued" } });
		expect(composeCount).toBe(0);
		releaseBuild?.();
		buildGate = undefined;
		expect(
			(await agent.wait(first.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(composeCount).toBe(1);
		expect(
			await agent.launch(
				"first",
				{ app: "api", target: "app", worktree: linked },
				signal,
			),
		).toMatchObject({ operation: { id: first.operation.id } });
		expect(composeCount).toBe(1);

		const beforePodman = stopped.length;
		await expect(
			agent.launch(
				"replace-podman",
				{ app: "api", target: "podman", worktree: linked, replace: true },
				signal,
			),
		).rejects.toThrow("launch-unavailable");
		expect(stopped).toHaveLength(beforePodman);

		failStop = true;
		await expect(
			agent.launch(
				"replace-incomplete",
				{ app: "api", target: "app", worktree: linked, replace: true },
				signal,
			),
		).rejects.toThrow("cleanup-unavailable");
		expect(composeCount).toBe(1);
		expect(agent.status().owned).toHaveLength(1);

		failStop = false;
		failApiRun = true;
		buildGate = new Promise<void>((resolve) => {
			releaseBuild = resolve;
		});
		const failing = await agent.launch(
			"arbitration",
			{ app: "api", target: "app", worktree: linkedFail },
			signal,
		);
		const stopsBeforeDirect = stopped.length;
		await expect(
			agent.admit(
				"direct",
				{ app: "api", target: "direct", worktree: linkedFail },
				signal,
			),
		).rejects.toThrow("operation-in-progress");
		expect(stopped).toHaveLength(stopsBeforeDirect);
		releaseBuild?.();
		buildGate = undefined;
		expect(
			(await agent.wait(failing.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "failed", kind: "launch" });
		expect(
			agent.status().owned.filter((item) => item.workspace === linkedFail),
		).toEqual([]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
