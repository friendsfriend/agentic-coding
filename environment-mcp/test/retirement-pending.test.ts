import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ContainerInspectionPort } from "../src/domain/dependency-binding.ts";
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

test("retirement sees a foreign pending admission before the journal record exists", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-retirement-pending-")),
	);
	const repository = path.join(root, "repo");
	const linked = path.join(root, "linked");
	const state = path.join(root, "state");
	fs.mkdirSync(repository);
	fs.mkdirSync(state, { mode: 0o700 });
	fs.mkdirSync(path.join(repository, "apps", "api"), { recursive: true });
	fs.writeFileSync(path.join(repository, "apps", "api", ".keep"), "");
	fs.writeFileSync(path.join(repository, "other.txt"), "clean\n");
	fs.writeFileSync(path.join(repository, "compose.yaml"), "services: {}\n");
	git(repository, "init", "--quiet");
	git(repository, "config", "user.name", "Fixture");
	git(repository, "config", "user.email", "fixture@example.invalid");
	git(repository, "add", ".");
	git(repository, "commit", "--quiet", "-m", "fixture");
	git(repository, "worktree", "add", "--quiet", "-b", "linked", linked);
	fs.writeFileSync(path.join(linked, "compose.yaml"), "services: {}\n");
	const binding = {
		kind: "docker-container",
		socket: "/configured-only/docker.sock",
		containerName: "environment-mcp-postgres",
		image: "postgres:17.4",
		labels: { "com.docker.compose.project": "environment-mcp" },
		network: { name: "environment-mcp", alias: "postgres" },
		readiness: "running",
	} as const;
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repository],
		services: [{ id: "postgres", runtime: "docker", binding }],
		apps: [
			{
				id: "api",
				repository,
				targets: [
					{
						id: "app",
						action: "run",
						runtime: "compose",
						launch: { build: [] },
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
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
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
						executable: {
							kind: "compose",
							socket: "/fixture/docker.sock",
							file: path.join(repository, "compose.yaml"),
							project: "fixture",
							services: ["api"],
						},
					},
					{
						id: "build",
						action: "build",
						runtime: "shell",
						dependsOn: [{ service: "postgres", lifecycle: "shared" }],
						executable: {
							kind: "command",
							program: "/bin/true",
							args: [],
						},
					},
				],
			},
		],
	});
	type Gate = {
		started: Promise<void>;
		release: () => void;
		wait: Promise<void>;
		markStarted: () => void;
	};
	let gate: Gate | undefined;
	const createGate = (): Gate => {
		let start: (() => void) | undefined;
		let release: (() => void) | undefined;
		const started = new Promise<void>((resolve) => {
			start = resolve;
		});
		const wait = new Promise<void>((resolve) => {
			release = resolve;
		});
		const value = {
			started,
			release: () => release?.(),
			wait,
			markStarted: () => start?.(),
		};
		gate = value;
		return value;
	};
	const containers = {
		async inspect() {
			if (!gate) return { status: "absent" as const };
			const current = gate;
			current.markStarted();
			await current.wait;
			return { status: "absent" as const };
		},
	} as unknown as ContainerInspectionPort;
	const journal = openOperationJournal(state, [repository]);
	const scopeA = journal.createScope("client-a", repository, "scope-a");
	const scopeB = journal.createScope("client-b", repository, "scope-b");
	const service = createExecutionService(
		manifest,
		journal,
		containers,
		{} as never,
		{ get: () => undefined },
	);
	const clientA = service.bind("client-a", scopeA.id);
	const clientB = service.bind("client-b", scopeB.id);
	const signal = AbortSignal.timeout(20_000);
	const realGit = createGitActionService();
	let dirtyRoot = false;
	const changeRequests: string[] = [];
	const capabilitiesB = createCapabilities({
		catalog: { list: () => ({ apps: [] }) } as never,
		repositories: [repository],
		git: {
			changes: async (directory: string) => {
				changeRequests.push(directory);
				return {
					repository: directory,
					changes:
						dirtyRoot && path.resolve(directory) === path.resolve(linked)
							? [{ path: "other.txt", staged: false, kind: "modified" }]
							: [],
				};
			},
		} as never,
		gitActions: {
			...realGit,
			branches: async (repositoryPath: string) => ({
				repository: repositoryPath,
				branches: [
					{
						name: "linked",
						current: true,
						upstream: "origin/linked",
						ahead: 0,
						behind: 0,
					},
				],
				remoteBranches: [],
			}),
		},
		execution: clientB,
		safety: service.safetyInventory(),
		workspaceApps: () => [{ id: "api", repository }],
	});
	try {
		const launchGate = createGate();
		const launch = clientA.launch(
			"pending",
			{ app: "api", target: "app", worktree: linked },
			signal,
		);
		await launchGate.started;
		expect(clientA.isBusy()).toBe(true);
		expect(clientB.isBusy()).toBe(false);
		const during = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(during).toMatchObject({
			removalAllowed: false,
			pending: [expect.objectContaining({ workspace: linked })],
			blockers: expect.arrayContaining(["pending-admission"]),
		});
		launchGate.release();
		await expect(launch).rejects.toThrow();
		const after = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(after.pending).toEqual([]);
		expect(clientA.isBusy()).toBe(false);
		expect(
			(after.blockers as readonly string[]).includes("pending-admission"),
		).toBe(false);

		const directGate = createGate();
		const direct = clientA.admit(
			"direct-pending",
			{ app: "api", target: "direct", worktree: linked },
			signal,
		);
		await directGate.started;
		expect(clientA.isBusy()).toBe(true);
		expect(clientB.isBusy()).toBe(false);
		const directDuring = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(directDuring).toMatchObject({
			removalAllowed: false,
			pending: [expect.objectContaining({ workspace: linked })],
			blockers: expect.arrayContaining(["pending-admission"]),
		});
		directGate.release();
		await expect(direct).rejects.toThrow();
		const buildGate = createGate();
		const build = clientA.admit(
			"build-pending",
			{ app: "api", target: "build", worktree: linked },
			signal,
		);
		await buildGate.started;
		expect(clientA.isBusy()).toBe(true);
		const buildDuring = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(buildDuring).toMatchObject({
			removalAllowed: false,
			pending: [expect.objectContaining({ workspace: linked })],
			blockers: expect.arrayContaining(["pending-admission"]),
		});
		buildGate.release();
		await expect(build).rejects.toThrow();
		const buildAfter = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(buildAfter.pending).toEqual([]);
		expect(
			(buildAfter.blockers as readonly string[]).includes("pending-admission"),
		).toBe(false);

		const directAfter = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: linked },
			{ signal },
		);
		expect(directAfter.pending).toEqual([]);
		expect(clientA.isBusy()).toBe(false);

		dirtyRoot = true;
		const dirtySubdirectory = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: path.join(linked, "apps", "api") },
			{ signal },
		);
		expect(dirtySubdirectory).toMatchObject({
			removalAllowed: false,
			blockers: expect.arrayContaining(["dirty-or-untracked-files"]),
		});
		expect(changeRequests.at(-1)).toBe(linked);
		dirtyRoot = false;
		const cleanSubdirectory = await capabilitiesB.invoke(
			"env_workspace_retirement",
			{ directory: path.join(linked, "apps", "api") },
			{ signal },
		);
		expect(cleanSubdirectory).toMatchObject({ removalAllowed: true });
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
