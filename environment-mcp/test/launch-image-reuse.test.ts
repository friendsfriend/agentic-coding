import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRuntimeExecutor } from "../src/adapters/process/runtime-executor.ts";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

const digest = (character: string) => `sha256:${character.repeat(64)}`;

test("launch reuses only an unchanged, verified Docker image within the original scope", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-reuse-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	const program = path.join(root, "launch-key");
	const keyFile = path.join(repository, "fixture-key");
	const socket = "/fixture/docker.sock";
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	const key = (value: string) => fs.writeFileSync(keyFile, `${value}\n`);
	const git = (...args: string[]) => {
		const result = Bun.spawnSync(["git", "-C", repository, ...args]);
		if (result.exitCode !== 0) throw new Error(result.stderr.toString());
	};
	git("init", "--quiet");
	git(
		"-c",
		"user.name=Fixture",
		"-c",
		"user.email=fixture@example.invalid",
		"commit",
		"--allow-empty",
		"--quiet",
		"-m",
		"fixture",
	);
	fs.writeFileSync(program, "#!/bin/sh\nexec /bin/cat fixture-key\n", {
		mode: 0o700,
	});
	key(digest("a"));
	const build = (id: string, secrets: unknown[] = []) => ({
		id,
		action: "build",
		runtime: "docker",
		buildOutput: id,
		executable: {
			kind: "docker-build",
			socket,
			context: repository,
			dockerfileSource: "FROM scratch\n",
			image: "fixture:latest",
			secrets,
		},
	});
	const run = (id: string, output: string) => ({
		id,
		action: "run",
		runtime: "docker",
		imageOutput: output,
		launch: {
			prepare: { app: "fixture", target: "prepare" },
			build: [{ app: "fixture", target: output }],
			reuse: { program },
		},
		executable: {
			kind: "container-run",
			socket,
			name: `environment-mcp-${id}`,
			image: "fixture:latest",
		},
	});
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		apps: [
			{
				id: "fixture",
				repository,
				targets: [
					{
						id: "prepare",
						action: "build",
						runtime: "shell",
						executable: { kind: "command", program: "/bin/true" },
					},
					build("image"),
					build("secret-image", [
						{ kind: "env", id: "sample", env: "FIXTURE_SECRET" },
					]),
					run("run", "image"),
					run("secret-run", "secret-image"),
				],
			},
		],
	});
	const events: string[] = [];
	const builtIds = new Set<string>();
	let currentImage: string;
	let nextBuild = 0;
	let changedDuringBuild = false;
	let failedBuild = false;
	let mismatch = false;
	let verifyGate: { entered: () => void; done: Promise<void> } | undefined;
	const success = {
		exitCode: 0,
		timedOut: false,
		output: "",
		truncated: false,
	};
	const executor: ExecutionPort = {
		...createRuntimeExecutor({ docker: "/unused-fake-docker" }),
		async command() {
			events.push("prepare");
			return success;
		},
		async dockerBuild() {
			events.push("build");
			if (failedBuild) return { ...success, exitCode: 1 };
			if (changedDuringBuild) key(digest("e"));
			const imageId = `sha256:${(++nextBuild).toString(16).padStart(64, "0")}`;
			builtIds.add(imageId);
			return { ...success, imageId };
		},
		async dockerImageId(input) {
			expect(input.socket).toBe(socket);
			events.push("verify");
			const gate = verifyGate;
			if (gate) {
				verifyGate = undefined;
				gate.entered();
				await gate.done;
			}
			return mismatch
				? digest("f")
				: builtIds.has(input.imageId)
					? input.imageId
					: null;
		},
		async containerRun({ executable, noPull }) {
			expect(executable.socket).toBe(socket);
			expect(builtIds.has(executable.image)).toBe(true);
			currentImage = executable.image;
			events.push(noPull ? "run-local" : "run");
			return { ...success, containerId: "d".repeat(64) };
		},
		async containerIdentities({ containers }) {
			return containers.map((container) => ({
				container,
				imageId: currentImage,
			}));
		},
		async containersReady() {
			return { readiness: "ready", source: "docker-running" };
		},
		async stopContainers({ containers }) {
			return [...containers];
		},
	};
	const journal = openOperationJournal(state, [repository]);
	try {
		const service = createExecutionService(
			manifest,
			journal,
			{ inspect: async () => ({ status: "absent" }) },
			executor,
			{
				get: (name) =>
					name === "FIXTURE_SECRET" ? "synthetic build secret" : undefined,
			},
		);
		const scope = journal.createScope("client", repository, "scope");
		const agent = service.bind("client", scope.id);
		const signal = AbortSignal.timeout(20_000);
		const launch = async (id: string, extra = {}, owner = agent) => {
			events.length = 0;
			const { operation } = await owner.launch(
				id,
				{ app: "fixture", target: "run", replace: true, ...extra },
				signal,
			);
			return (await owner.wait(operation.id, 5, signal)).receipt;
		};
		const cold = await launch("cold");
		expect(cold).toMatchObject({
			status: "completed",
			steps: [{ step: "prepare" }, { step: "build" }, { step: "run" }],
		});
		const warm = await launch("warm");
		expect(events).toEqual(["verify", "run-local"]);
		expect(warm).toMatchObject({
			status: "completed",
			artifacts: [
				{
					output: "image",
					imageId: `sha256:${"1".padStart(64, "0")}`,
					reused: true,
				},
			],
			steps: [{ step: "run" }],
		});
		expect(await launch("warm", { rebuild: false })).toEqual(warm);
		expect(events).toEqual([]);

		const verifying = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		verifyGate = { entered: verifying.resolve, done: resume.promise };
		const refreshing = launch("refresh-during-verification");
		await Promise.race([verifying.promise, refreshing]);
		try {
			expect(events).toEqual(["verify"]);
			service.refresh(structuredClone(manifest));
		} finally {
			resume.resolve();
		}
		expect(await refreshing).toMatchObject({ status: "completed" });
		expect(events).toEqual(["verify", "prepare", "build", "run"]);
		expect(await launch("no-proof-after-refresh")).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);

		key(digest("b"));
		expect(await launch("inputs-changed")).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);
		mismatch = true;
		expect(await launch("image-mismatch")).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["verify", "prepare", "build", "verify", "run"]);
		mismatch = false;
		expect(await launch("no-proof-after-mismatch")).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);

		changedDuringBuild = true;
		expect(await launch("forced-build", { rebuild: true })).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);
		changedDuringBuild = false;
		expect(await launch("no-proof-after-input-drift")).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);
		failedBuild = true;
		expect(await launch("failed-rebuild", { rebuild: true })).toMatchObject({
			status: "failed",
			failure: { step: "build" },
		});
		failedBuild = false;
		expect(await launch("no-proof-after-failed-rebuild")).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);

		key("invalid producer output");
		const invalid = await launch("invalid-key");
		expect(invalid).toMatchObject({ status: "completed" });
		expect(events).toEqual(["prepare", "build", "run"]);
		expect(JSON.stringify(invalid)).not.toContain("invalid producer output");
		key(digest("e"));
		await launch("seed-before-scope-change");
		await agent.stop("fixture", signal);
		const otherScope = journal.createScope("other-client", repository, "scope");
		const other = service.bind("other-client", otherScope.id);
		expect(await launch("different-scope", {}, other)).toMatchObject({
			status: "completed",
		});
		expect(events).toEqual(["prepare", "build", "verify", "run"]);

		for (const id of ["secret-first", "secret-second"]) {
			expect(await launch(id, { target: "secret-run" }, other)).toMatchObject({
				status: "completed",
			});
			expect(events).toEqual(["prepare", "build", "run"]);
		}
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
