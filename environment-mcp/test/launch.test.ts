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

test("two linked worktrees launch their own immutable builds without mutating source or the shared tag", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-launch-")),
	);
	const repository = path.join(root, "repo");
	const linkedOne = path.join(root, "linked-one");
	const linkedTwo = path.join(root, "linked-two");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	const composeSource = [
		"services:",
		"  api:",
		"    image: fixture:latest",
		"",
	].join("\n");
	fs.writeFileSync(path.join(repository, "compose.yaml"), composeSource);
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	for (const [branch, directory] of [
		["linked-one", linkedOne],
		["linked-two", linkedTwo],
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
		fs.writeFileSync(path.join(directory, "compose.yaml"), composeSource);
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
				],
			},
		],
	});
	let buildCount = 0;
	let composeCount = 0;
	let failBuild = false;
	let omitBuildId = false;
	let largeOutput = false;
	let mismatch = false;
	let replicas = false;
	let wrongReplica = false;
	let lastServiceImages: Record<string, string> = {};
	let discoveryCalls = 0;
	const builds: { context: string; image: string }[] = [];
	const stoppedContainers: string[][] = [];
	const composeCalls: {
		cwd: string;
		serviceImages?: Record<string, string>;
		noBuild?: boolean;
	}[] = [];
	const executor = {
		async dockerBuild({
			executable,
		}: Parameters<ExecutionPort["dockerBuild"]>[0]) {
			if (failBuild)
				return {
					exitCode: 1,
					timedOut: false,
					output: "build failed",
					truncated: false,
				};
			builds.push({ context: executable.context, image: executable.image });
			const imageId = omitBuildId
				? undefined
				: `sha256:${(++buildCount).toString(16).padStart(64, "0")}`;
			return {
				exitCode: 0,
				timedOut: false,
				output: largeOutput ? "x".repeat(100_000) : "built",
				truncated: false,
				...(imageId ? { imageId } : {}),
			};
		},
		async composeUp({
			cwd,
			serviceImages,
			noBuild,
		}: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0]) {
			composeCount++;
			lastServiceImages = serviceImages ?? {};
			composeCalls.push({
				cwd,
				...(serviceImages ? { serviceImages } : {}),
				...(noBuild ? { noBuild } : {}),
			});
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async composeContainers({
			executable,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			discoveryCalls++;
			if (discoveryCalls % 2 === 1) return [];
			if (replicas) return ["c".repeat(64), "d".repeat(64)];
			return [
				Bun.hash(executable.project)
					.toString(16)
					.padStart(12, "0")
					.slice(0, 12),
			];
		},
		async containerIdentities({ containers }: { containers: string[] }) {
			return containers.map((container, index) => ({
				container,
				imageId:
					mismatch || (wrongReplica && index === 1)
						? `sha256:${"f".repeat(64)}`
						: (lastServiceImages.api ?? ""),
				service: "api",
			}));
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stoppedContainers.push([...containers]);
			return containers;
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
		{ telemetryDirectory: state },
	);
	const agent = service.bind("client", scope.id);
	const signal = AbortSignal.timeout(20_000);
	const launch = async (
		requestId: string,
		worktree: string,
		replace = false,
	) => {
		const operation = await agent.launch(
			requestId,
			{
				app: "api",
				target: "app",
				worktree,
				...(replace ? { replace: true } : {}),
			},
			signal,
		);
		return {
			operation,
			receipt: (await agent.wait(operation.operation.id, 5, signal)).receipt,
		};
	};
	try {
		const originalOne = fs.readFileSync(
			path.join(linkedOne, "compose.yaml"),
			"utf8",
		);
		const originalTwo = fs.readFileSync(
			path.join(linkedTwo, "compose.yaml"),
			"utf8",
		);
		const first = await launch("launch-one", linkedOne);
		expect(first.receipt).toMatchObject({
			status: "completed",
			kind: "launch",
			artifacts: [
				{
					output: "api-image",
					image: "fixture:latest",
					imageId: `sha256:${(1).toString(16).padStart(64, "0")}`,
				},
			],
		});
		const second = await launch("launch-two", linkedTwo);
		expect(second.receipt).toMatchObject({
			status: "completed",
			kind: "launch",
			artifacts: [
				{
					output: "api-image",
					image: "fixture:latest",
					imageId: `sha256:${(2).toString(16).padStart(64, "0")}`,
				},
			],
		});
		expect(first.operation.operation.id).not.toBe(
			second.operation.operation.id,
		);
		expect(composeCalls[0]?.cwd).toBe(linkedOne);
		expect(composeCalls[1]?.cwd).toBe(linkedTwo);
		expect(composeCalls[0]?.noBuild).toBe(true);
		expect(composeCalls[1]?.noBuild).toBe(true);
		expect(composeCalls[0]?.serviceImages).toEqual({
			api: `sha256:${(1).toString(16).padStart(64, "0")}`,
		});
		expect(composeCalls[1]?.serviceImages).toEqual({
			api: `sha256:${(2).toString(16).padStart(64, "0")}`,
		});
		expect(builds[0]?.image).toMatch(/^environment-mcp-build:/);
		expect(builds[1]?.image).toMatch(/^environment-mcp-build:/);
		expect(builds[0]?.image).not.toBe(builds[1]?.image);
		expect(builds[0]?.image).not.toBe("fixture:latest");
		expect(builds[0]?.context).toBe(linkedOne);
		expect(builds[1]?.context).toBe(linkedTwo);
		expect(fs.readFileSync(path.join(linkedOne, "compose.yaml"), "utf8")).toBe(
			originalOne,
		);
		expect(fs.readFileSync(path.join(linkedTwo, "compose.yaml"), "utf8")).toBe(
			originalTwo,
		);

		const replay = await agent.launch(
			"launch-one",
			{ app: "api", target: "app", worktree: linkedOne },
			signal,
		);
		expect(replay.operation.id).toBe(first.operation.operation.id);
		expect(composeCount).toBe(2);

		failBuild = true;
		const failed = await launch("launch-build-fail", linkedOne, true);
		expect(failed.receipt).toMatchObject({ status: "failed", kind: "launch" });
		expect(composeCount).toBe(2);
		failBuild = false;

		mismatch = true;
		const mismatchLaunch = await launch("launch-mismatch", linkedOne, true);
		expect(mismatchLaunch.receipt).toMatchObject({
			status: "failed",
			kind: "launch",
		});
		expect(
			agent.status().owned.filter((item) => item.workspace === linkedOne),
		).toHaveLength(0);
		mismatch = false;

		replicas = true;
		wrongReplica = true;
		const replicaLaunch = await launch("launch-replica", linkedOne, true);
		expect(replicaLaunch.receipt).toMatchObject({
			status: "failed",
			kind: "launch",
		});
		expect(
			agent.status().owned.filter((item) => item.workspace === linkedOne),
		).toHaveLength(0);
		expect(stoppedContainers.flat()).toEqual(
			expect.arrayContaining(["c".repeat(64), "d".repeat(64)]),
		);
		replicas = false;
		wrongReplica = false;

		omitBuildId = true;
		const identityBefore = composeCount;
		const missingIdentity = await launch("launch-no-id", linkedTwo, true);
		expect(missingIdentity.receipt).toMatchObject({
			status: "failed",
			kind: "launch",
			failure: { step: "build", code: "artifact-unavailable" },
		});
		expect(composeCount).toBe(identityBefore);
		omitBuildId = false;

		largeOutput = true;
		const bounded = await launch("launch-bounded", linkedTwo, true);
		expect(bounded.receipt).toMatchObject({
			status: "completed",
			kind: "launch",
		});
		expect(
			Buffer.byteLength(JSON.stringify(bounded.receipt)),
		).toBeLessThanOrEqual(32 * 1024);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
