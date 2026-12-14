import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { receiptFailureDiagnosis } from "../src/domain/failure-guidance.ts";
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
	const checkout = path.join(root, "repo");
	const repository = path.join(checkout, "app");
	const linkedOne = path.join(root, "linked-one");
	const linkedTwo = path.join(root, "linked-two");
	const mappedOne = path.join(linkedOne, "app");
	const mappedTwo = path.join(linkedTwo, "app");
	const state = path.join(root, "state");
	fs.mkdirSync(repository, { recursive: true });
	fs.mkdirSync(state, { mode: 0o700 });
	const composeSource = [
		"services:",
		"  api:",
		"    image: fixture:latest",
		"  frontend:",
		"    image: fixture:latest",
		"  sidecar:",
		"    image: postgres:16",
		"",
	].join("\n");
	fs.writeFileSync(path.join(repository, "compose.yaml"), composeSource);
	git(checkout, "init", "--quiet");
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
		fs.writeFileSync(
			path.join(directory, "app", "compose.yaml"),
			composeSource,
		);
	}
	git(mappedOne, "init", "--quiet");
	git(
		mappedOne,
		"-c",
		"user.name=Fixture",
		"-c",
		"user.email=fixture@example.invalid",
		"commit",
		"--allow-empty",
		"--quiet",
		"-m",
		"nested fixture",
	);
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
						id: "prepare",
						action: "build",
						runtime: "shell",
						executable: { kind: "command", program: "/bin/true" },
					},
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
						id: "frontend",
						action: "build",
						runtime: "docker",
						buildOutput: "frontend-image",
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
						launch: {
							prepare: { app: "api", target: "prepare" },
							reuse: { program: "/fixture/launch-key" },
							build: [
								{ app: "api", target: "image" },
								{ app: "api", target: "frontend" },
							],
						},
						serviceImages: { api: "api-image", frontend: "frontend-image" },
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture",
							services: ["api", "frontend", "sidecar"],
						},
					},
				],
			},
		],
	});
	let buildCount = 0;
	let prepareCount = 0;
	const secondBuildStarted = Promise.withResolvers<void>();
	let composeCount = 0;
	let failBuild = false;
	let adapterFailure = false;
	let replicas = false;
	let wrongReplica = false;
	let lastServiceImages: Record<string, string> = {};
	const builds: { context: string; image: string }[] = [];
	const stoppedContainers: string[][] = [];
	const localImageChecks: string[] = [];
	let containerIdentityChecks = 0;
	const composeCalls: {
		cwd: string;
		serviceImages?: Record<string, string>;
		noBuild?: boolean;
	}[] = [];
	const executor = {
		async command() {
			prepareCount++;
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async launchEquivalenceKey({
			cwd,
		}: Parameters<NonNullable<ExecutionPort["launchEquivalenceKey"]>>[0]) {
			expect([mappedOne, mappedTwo]).toContain(cwd);
			return `sha256:${"a".repeat(64)}`;
		},
		async dockerImageId({
			socket,
			imageId,
		}: Parameters<NonNullable<ExecutionPort["dockerImageId"]>>[0]) {
			expect(socket).toBe("/fixture/docker.sock");
			localImageChecks.push(imageId);
			return imageId;
		},
		async dockerBuild({
			executable,
		}: Parameters<ExecutionPort["dockerBuild"]>[0]) {
			if (adapterFailure)
				throw Object.assign(new Error("adapter unavailable"), {
					code: "repository-unauthorized",
				});
			if (failBuild)
				return {
					exitCode: 1,
					timedOut: false,
					output: "build failed",
					truncated: false,
				};
			builds.push({ context: executable.context, image: executable.image });
			const number = ++buildCount;
			if (number === 1) await secondBuildStarted.promise;
			if (number === 2) secondBuildStarted.resolve();
			const imageId = `sha256:${number.toString(16).padStart(64, "0")}`;
			return {
				exitCode: 0,
				timedOut: false,
				output: "built",
				truncated: false,
				imageId,
			};
		},
		async composeUp({
			executable,
			cwd,
			serviceImages,
			noBuild,
		}: Parameters<NonNullable<ExecutionPort["composeUp"]>>[0]) {
			expect(executable.socket).toBe("/fixture/docker.sock");
			expect(executable.services).toEqual(["api", "frontend", "sidecar"]);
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
			startupId,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			if (!startupId) return [];
			const ids = executable.services.map((service) =>
				Bun.hash(`${executable.project}/${service}`)
					.toString(16)
					.padStart(12, "0")
					.padEnd(64, "0"),
			);
			return replicas ? ["c".repeat(64), "d".repeat(64), ...ids.slice(1)] : ids;
		},
		async containerIdentities({
			containers,
			socket,
		}: Parameters<NonNullable<ExecutionPort["containerIdentities"]>>[0]) {
			expect(socket).toBe("/fixture/docker.sock");
			containerIdentityChecks++;
			const services = replicas
				? ["api", "api", "frontend", "sidecar"]
				: ["api", "frontend", "sidecar"];
			return containers.map((container, index) => {
				const service = services[index] ?? "unexpected";
				return {
					container,
					service,
					imageId:
						wrongReplica && index === 1
							? `sha256:${"f".repeat(64)}`
							: (lastServiceImages[service] ?? `sha256:${"e".repeat(64)}`),
				};
			});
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
		rebuild = false,
	) => {
		const operation = await agent.launch(
			requestId,
			{
				app: "api",
				target: "app",
				worktree,
				...(replace ? { replace: true } : {}),
				...(rebuild ? { rebuild: true } : {}),
			},
			signal,
		);
		return {
			operation,
			receipt: (await agent.wait(operation.operation.id, 5, signal)).receipt,
		};
	};
	try {
		const notices: string[] = [];
		journal.subscribeOperationEvents((event) => {
			const source = journal.notificationSource(event);
			if (source) notices.push(source.directory);
		});
		const originalOne = fs.readFileSync(
			path.join(mappedOne, "compose.yaml"),
			"utf8",
		);
		const originalTwo = fs.readFileSync(
			path.join(mappedTwo, "compose.yaml"),
			"utf8",
		);
		const first = await launch("launch-one", linkedOne);
		expect(first.receipt).toMatchObject({
			status: "completed",
			kind: "launch",
			steps: [
				{ step: "prepare", durationMs: expect.any(Number) },
				{ step: "build", durationMs: expect.any(Number) },
				{ step: "build", durationMs: expect.any(Number) },
				{ step: "run", durationMs: expect.any(Number) },
			],
			composeTimingsMs: {
				existingContainers: expect.any(Number),
				ownership: expect.any(Number),
				readiness: expect.any(Number),
			},
			artifacts: [
				{
					output: "api-image",
					image: "fixture:latest",
					imageId: `sha256:${(1).toString(16).padStart(64, "0")}`,
				},
				{ output: "frontend-image" },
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
					imageId: `sha256:${(3).toString(16).padStart(64, "0")}`,
				},
				{ output: "frontend-image" },
			],
		});
		expect(first.operation.operation.id).not.toBe(
			second.operation.operation.id,
		);
		expect(notices).toEqual([linkedOne, linkedTwo]);
		const grouped = await agent.workloads(linkedTwo, signal, true);
		expect(grouped.workloads).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					state: "running",
					worktree: { directory: linkedOne, main: false },
				}),
				expect.objectContaining({
					state: "running",
					worktree: { directory: linkedTwo, main: false },
				}),
			]),
		);
		expect((await agent.workloads(linkedTwo, signal)).workloads).toHaveLength(
			3,
		);
		// A checkout without the configured app directory is still in this Git family.
		const savedApp = path.join(root, "saved-app");
		fs.renameSync(mappedTwo, savedApp);
		try {
			expect(await agent.workloads(linkedTwo, signal, true)).toEqual(grouped);
		} finally {
			fs.renameSync(savedApp, mappedTwo);
		}

		expect(composeCalls[0]?.cwd).toBe(mappedOne);
		expect(composeCalls[1]?.cwd).toBe(mappedTwo);
		expect(composeCalls[0]?.noBuild).toBe(true);
		expect(composeCalls[1]?.noBuild).toBe(true);
		expect(composeCalls[0]?.serviceImages).toEqual({
			api: `sha256:${(1).toString(16).padStart(64, "0")}`,
			frontend: `sha256:${(2).toString(16).padStart(64, "0")}`,
		});
		expect(composeCalls[1]?.serviceImages).toEqual({
			api: `sha256:${(3).toString(16).padStart(64, "0")}`,
			frontend: `sha256:${(4).toString(16).padStart(64, "0")}`,
		});
		expect(builds[0]?.image).toMatch(/^environment-mcp-build:/);
		expect(builds[1]?.image).toMatch(/^environment-mcp-build:/);
		expect(builds[0]?.image).not.toBe(builds[1]?.image);
		expect(builds[0]?.image).not.toBe("fixture:latest");
		expect(builds[0]?.context).toBe(mappedOne);
		expect(builds[1]?.context).toBe(mappedOne);
		expect(builds[2]?.context).toBe(mappedTwo);
		expect(fs.readFileSync(path.join(mappedOne, "compose.yaml"), "utf8")).toBe(
			originalOne,
		);
		expect(fs.readFileSync(path.join(mappedTwo, "compose.yaml"), "utf8")).toBe(
			originalTwo,
		);

		const replay = await agent.launch(
			"launch-one",
			{ app: "api", target: "app", worktree: linkedOne },
			signal,
		);
		expect(replay.operation.id).toBe(first.operation.operation.id);
		expect(composeCount).toBe(2);

		localImageChecks.length = 0;
		const warm = await launch("launch-one-warm", linkedOne, true);
		const apiId = `sha256:${"1".padStart(64, "0")}`;
		const frontendId = `sha256:${"2".padStart(64, "0")}`;
		expect(warm.receipt).toMatchObject({
			status: "completed",
			run: { kind: "compose", services: ["api", "frontend", "sidecar"] },
			steps: [{ step: "run", durationMs: expect.any(Number) }],
			artifacts: [
				{ output: "api-image", imageId: apiId, reused: true },
				{ output: "frontend-image", imageId: frontendId, reused: true },
			],
		});
		expect([prepareCount, buildCount]).toEqual([2, 4]);
		expect(localImageChecks).toEqual([apiId, frontendId]);
		expect(composeCalls[2]).toEqual({
			cwd: mappedOne,
			serviceImages: { api: apiId, frontend: frontendId },
			noBuild: true,
		});
		expect(containerIdentityChecks).toBe(3);
		expect(composeCount).toBe(3);

		failBuild = true;
		const failed = await launch("launch-build-fail", linkedOne, true, true);
		expect(failed.receipt).toMatchObject({ status: "failed", kind: "launch" });
		expect(composeCount).toBe(3);
		failBuild = false;

		adapterFailure = true;
		const adapterFailed = await launch("launch-adapter-fail", linkedOne, true);
		expect(adapterFailed.receipt).toMatchObject({
			status: "failed",
			failure: { step: "build", code: "launch-failed" },
		});
		expect(receiptFailureDiagnosis(JSON.stringify(adapterFailed.receipt))).toBe(
			"unknown",
		);
		adapterFailure = false;

		replicas = true;
		wrongReplica = true;
		const replicaLaunch = await launch("launch-replica", linkedOne, true);
		expect(replicaLaunch.receipt).toMatchObject({
			status: "failed",
			kind: "launch",
		});
		expect(
			agent.status().owned.filter((item) => item.workspace === mappedOne),
		).toHaveLength(0);
		expect(stoppedContainers.flat()).toEqual(
			expect.arrayContaining(["c".repeat(64), "d".repeat(64)]),
		);
	} finally {
		secondBuildStarted.resolve();
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
