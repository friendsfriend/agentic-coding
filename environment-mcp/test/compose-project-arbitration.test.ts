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

test("two apps cannot start the same Compose project concurrently", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-compose-project-")),
	);
	const repository = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	fs.writeFileSync(path.join(repository, "compose.yaml"), "services: {}\n");
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	const target = (id: string, project: string) => ({
		id,
		action: "run" as const,
		runtime: "compose" as const,
		launch: { build: [] },
		executable: {
			kind: "compose" as const,
			socket: "/fixture/docker.sock",
			file: path.join(repository, "compose.yaml"),
			project,
			services: ["api"],
		},
	});
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [],
		apps: [
			{ id: "one", repository, targets: [target("app", "shared")] },
			{ id: "two", repository, targets: [target("app", "shared")] },
			{ id: "three", repository, targets: [target("app", "other")] },
		],
	});
	let releaseShared: (() => void) | undefined;
	let sharedStarted: (() => void) | undefined;
	const started = new Promise<void>((resolve) => {
		sharedStarted = resolve;
	});
	const gate = new Promise<void>((resolve) => {
		releaseShared = resolve;
	});
	let gateSharedOnce = true;
	const executor = {
		async composeContainers({
			executable,
			allowEmpty,
		}: Parameters<NonNullable<ExecutionPort["composeContainers"]>>[0]) {
			if (allowEmpty) {
				if (executable.project === "shared" && gateSharedOnce) {
					gateSharedOnce = false;
					sharedStarted?.();
					await gate;
				}
				return [];
			}
			return [
				Bun.hash(executable.project)
					.toString(16)
					.padStart(12, "0")
					.slice(0, 12),
			];
		},
		async composeUp() {
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			return [...containers];
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const scopeA = journal.createScope("client-a", repository, "a");
	const scopeB = journal.createScope("client-b", repository, "b");
	const service = createExecutionService(
		manifest,
		journal,
		{} as never,
		executor,
		{ get: () => undefined },
	);
	const agentA = service.bind("client-a", scopeA.id);
	const agentB = service.bind("client-b", scopeB.id);
	const signal = AbortSignal.timeout(20_000);
	try {
		const first = agentA.launch("one", { app: "one", target: "app" }, signal);
		await started;
		await expect(
			agentB.launch("two", { app: "two", target: "app" }, signal),
		).rejects.toThrow("operation-in-progress");
		expect(agentB.status().owned).toEqual([]);
		const other = await agentB.launch(
			"three",
			{ app: "three", target: "app" },
			signal,
		);
		expect(
			(await agentB.wait(other.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(agentB.status().owned).toHaveLength(1);
		releaseShared?.();
		const launched = await first;
		expect(
			(await agentA.wait(launched.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(agentA.status().owned).toHaveLength(1);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
