import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { createCapabilities } from "../src/interface/capabilities.ts";
import { createExecutionService } from "../src/services/execution-service.ts";
import { createGitActionService } from "../src/services/git-action-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

function git(cwd: string, ...args: string[]) {
	const child = Bun.spawnSync(["git", "-C", cwd, ...args], {
		stdout: "ignore",
		stderr: "ignore",
	});
	if (child.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

test("two authenticated scopes cannot share or replace the same live preview", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-cross-client-")),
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
	git(repository, "worktree", "add", "--quiet", "-b", "linked", linked);
	fs.writeFileSync(path.join(linked, "compose.yaml"), "services: {}\n");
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
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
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
							project: "fixture",
							services: ["api"],
						},
					},
				],
			},
		],
	});
	const containerId = "a".repeat(64);
	let composeCount = 0;
	const stopped: string[] = [];
	const executor = {
		async dockerBuild() {
			return {
				exitCode: 0,
				timedOut: false,
				output: "built",
				truncated: false,
				imageId: `sha256:${"b".repeat(64)}`,
			};
		},
		async composeUp() {
			composeCount++;
			return { exitCode: 0, timedOut: false, output: "", truncated: false };
		},
		async composeContainers({ allowEmpty }: { allowEmpty?: boolean }) {
			return allowEmpty ? [] : [containerId];
		},
		async containersReady() {
			return { readiness: "ready" as const, source: "docker-running" as const };
		},
		async stopContainers({ containers }: { containers: string[] }) {
			stopped.push(...containers);
			return containers;
		},
		async logs() {
			return "";
		},
	} as unknown as ExecutionPort;
	const journal = openOperationJournal(state, [repository]);
	const scopeA = journal.createScope("client-a", repository, "scope-a");
	const scopeB = journal.createScope("client-b", repository, "scope-b");
	const service = createExecutionService(
		manifest,
		journal,
		{} as never,
		executor,
		{ get: () => undefined },
	);
	const clientA = service.bind("client-a", scopeA.id);
	const clientB = service.bind("client-b", scopeB.id);
	const signal = AbortSignal.timeout(20_000);
	try {
		const first = await clientA.launch(
			"a",
			{ app: "api", target: "app", worktree: linked },
			signal,
		);
		expect(
			(await clientA.wait(first.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(composeCount).toBe(1);

		await expect(
			clientB.launch(
				"b",
				{ app: "api", target: "app", worktree: linked },
				signal,
			),
		).rejects.toThrow("operation-in-progress");
		await expect(
			clientB.launch(
				"b-replace",
				{ app: "api", target: "app", worktree: linked, replace: true },
				signal,
			),
		).rejects.toThrow("operation-in-progress");
		await expect(
			clientB.stop("api", signal, undefined, linked),
		).rejects.toThrow("operation-in-progress");
		expect(composeCount).toBe(1);
		expect(stopped).toEqual([]);
		expect(clientA.status().owned).toHaveLength(1);

		await expect(
			clientA.admit(
				"a-direct",
				{ app: "api", target: "direct", worktree: linked },
				signal,
			),
		).rejects.toThrow("operation-in-progress");
		expect(composeCount).toBe(1);

		const capabilitiesB = createCapabilities({
			catalog: { list: () => ({ apps: [] }) } as never,
			repositories: [repository],
			git: {
				changes: async (directory: string) => ({
					repository: directory,
					changes: [],
				}),
			} as never,
			gitActions: createGitActionService(),
			execution: clientB,
			safety: service.safetyInventory(),
			workspaceApps: () => [{ id: "api", repository }],
		});
		const retirement = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(retirement).toMatchObject({
			removalAllowed: false,
			foreignOwned: [
				expect.objectContaining({
					scope: scopeA.id,
					app: "api",
					workspace: linked,
				}),
			],
			blockers: expect.arrayContaining(["foreign-owned-resources"]),
		});
		await capabilitiesB.invoke(
			"env_workspace_retire",
			{ directory: linked },
			{ signal },
		);
		expect(clientA.status().owned).toHaveLength(1);
		expect(stopped).toEqual([]);

		expect(await clientA.stop("api", signal, undefined, linked)).toMatchObject({
			stopped: [containerId.slice(0, 12)],
			remaining: 0,
		});
		const second = await clientB.launch(
			"b-after-stop",
			{ app: "api", target: "app", worktree: linked },
			signal,
		);
		expect(
			(await clientB.wait(second.operation.id, 5, signal)).receipt,
		).toMatchObject({ status: "completed", kind: "launch" });
		expect(composeCount).toBe(2);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
