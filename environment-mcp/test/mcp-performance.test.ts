import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readGitOperation } from "../src/adapters/process/git-actions.ts";
import { createKubernetesAdapter } from "../src/adapters/process/kubernetes.ts";
import { createRuntimeExecutor } from "../src/adapters/process/runtime-executor.ts";
import { serverManifestSchema } from "../src/configuration/server-manifest.ts";
import type { ExecutionPort } from "../src/domain/execution.ts";
import { openJournalStore } from "../src/persistence/journal-store.ts";
import { createCatalogService } from "../src/services/catalog-service.ts";
import {
	createExecutionService,
	type ExecutionSession,
} from "../src/services/execution-service.ts";
import {
	createMultiRepositoryExecutionSession,
	createRepositoryRuntime,
} from "../src/services/multi-repository-session.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

test("catalog service caches unchanged v2 config and still detects edits and allowlist changes", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-catalog-cache-")),
	);
	const repoA = path.join(root, "repo-a");
	const repoB = path.join(root, "repo-b");
	const configDir = path.join(root, "config");
	fs.mkdirSync(repoA);
	fs.mkdirSync(repoB);
	fs.mkdirSync(configDir);
	const file = path.join(configDir, "environments.json");
	const writeConfig = (appId: string, repositories: string[]) => {
		fs.writeFileSync(
			path.join(configDir, "config.json"),
			JSON.stringify({ repositories }),
		);
		fs.writeFileSync(
			file,
			JSON.stringify({
				version: 1,
				projects: [
					{
						id: appId,
						repository: repoA,
						targets: [
							{
								id: "check",
								action: "test",
								runtime: "shell",
								program: "true",
							},
						],
					},
				],
			}),
		);
	};
	try {
		writeConfig("api", [repoA]);
		const catalog = createCatalogService({
			file,
			format: "v2-config",
			repositories: [],
		});
		const first = catalog.list({ offset: 0, limit: 20 });
		const second = catalog.list({ offset: 0, limit: 20 });
		expect(first.apps.map((app) => app.id)).toEqual(["api"]);
		expect(second.apps.map((app) => app.id)).toEqual(["api"]);

		// Mutating config invalidates the metadata-keyed cache.
		writeConfig("worker", [repoA]);
		const third = catalog.list({ offset: 0, limit: 20 });
		expect(third.apps.map((app) => app.id)).toEqual(["worker"]);

		// Changing the repository allowlist still refuses after startup.
		writeConfig("worker", [repoA, repoB]);
		expect(() => catalog.list({ offset: 0, limit: 20 })).toThrow(
			"Repository allowlist changed",
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("journal store caches reads across transactions and rolls back cleanly on error", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-journal-cache-")),
	);
	const repo = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repo);
	fs.mkdirSync(state, { mode: 0o700 });
	const store = openJournalStore(state, [repo]);
	try {
		const initial = store.read();
		expect(initial.eventSeq).toBe(0);
		expect(store.read()).toBe(initial);

		store.transaction((doc) => {
			doc.eventSeq = 3;
		});
		expect(store.read().eventSeq).toBe(3);

		expect(() =>
			store.transaction((doc) => {
				doc.eventSeq = 99;
				throw new Error("abort");
			}),
		).toThrow("abort");
		expect(store.read().eventSeq).toBe(3);
	} finally {
		store.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("multi-repository containerStats deduplicates shared services and aggregateHistory bounds descending paging", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-multi-perf-")),
	);
	const first = path.join(root, "first");
	const second = path.join(root, "second");
	const state = path.join(root, "state");
	fs.mkdirSync(first);
	fs.mkdirSync(second);
	fs.mkdirSync(state, { mode: 0o700 });
	const journal = openOperationJournal(state, [first, second]);
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [first, second],
		services: [],
		apps: [],
	});
	const statsCalls: { repo: string; includeShared?: boolean }[] = [];
	const historyPages: number[] = [];
	const bindings = [first, second].map((repository, repoIndex) => {
		const scope = journal.createScope("client", repository, repository);
		const values = Array.from({ length: 60 }, (_, index) => ({
			id: `${repoIndex}-${index}`,
			createdAt: 1000 - index * 2 - repoIndex,
		}));
		const execution = {
			history(offset: number, limit: number) {
				historyPages.push(offset);
				return {
					operations: values.slice(offset, offset + limit),
					total: values.length,
					nextOffset: offset + limit < values.length ? offset + limit : null,
				};
			},
			async containerStats(
				_signal: AbortSignal,
				options?: { includeSharedServices?: boolean },
			) {
				statsCalls.push({
					repo: repository,
					includeShared: options?.includeSharedServices,
				});
				const containers = [
					{
						container: `${repoIndex}`.repeat(64),
						provider: "docker" as const,
						app: `app-${repoIndex}`,
					},
					...(options?.includeSharedServices !== false
						? [
								{
									container: "f".repeat(64),
									provider: "docker" as const,
									service: "postgres",
								},
							]
						: []),
				];
				return { containers, unavailable: 0, note: "test" };
			},
		} as unknown as ExecutionSession;
		return { repository, scopeId: scope.id, scope, execution };
	});
	const session = createMultiRepositoryExecutionSession(
		manifest,
		journal,
		bindings.map((binding) =>
			createRepositoryRuntime({
				repository: binding.repository,
				create: () => binding,
			}),
		),
	);
	try {
		const stats = await session.containerStats(new AbortController().signal);
		expect(statsCalls).toEqual([
			{ repo: first, includeShared: true },
			{ repo: second, includeShared: false },
		]);
		expect(stats.containers.map((entry) => entry.container)).toEqual([
			"0".repeat(64),
			"f".repeat(64),
			"1".repeat(64),
		]);

		const page = session.history(0, 20);
		expect(page.total).toBe(120);
		expect(page.operations).toHaveLength(20);
		// Each descending binding should only read its first page (offset 0) for offset=0, limit=20.
		expect(historyPages).toEqual([0, 0]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("runtime executor batches containersReady metadata and parallelizes logs and stopContainers", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-executor-perf-")),
	);
	const docker = path.join(root, "docker");
	const logFile = path.join(root, "calls.log");
	fs.writeFileSync(
		docker,
		`#!/bin/sh
echo "$@" >> "${logFile}"
case "$1" in
  inspect)
    printf 'true\\thealthy\\t"web"\\nfalse\\tnone\\t"worker"\\n'
    ;;
  logs)
    shift 3
    printf 'log-for-%s\\n' "$1"
    ;;
  rm)
    shift 2
    if [ "$1" = "${"b".repeat(64)}" ]; then exit 1; fi
    exit 0
    ;;
esac
`,
		{ mode: 0o700 },
	);
	const executor = createRuntimeExecutor({ docker });
	const signal = new AbortController().signal;
	const idA = "a".repeat(64);
	const idB = "b".repeat(64);
	const idC = "c".repeat(64);
	try {
		const ready = await executor.containersReady({
			socket: path.join(root, "docker.sock"),
			containers: [idA, idB],
			includeService: true,
			signal,
		});
		const byContainer = (ready as Record<symbol, unknown>)[
			Symbol.for("environment-mcp.containersReadyByContainer")
		] as Record<
			string,
			{ readiness: string; source: string; service?: string }
		>;
		expect(byContainer[idA]).toEqual({
			readiness: "ready",
			source: "docker-health",
			service: "web",
		});
		expect(byContainer[idB]).toEqual({
			readiness: "waiting",
			source: "docker-running",
			service: "worker",
		});

		const logs = await executor.logs({
			socket: path.join(root, "docker.sock"),
			containers: [idA, idB],
			tail: 10,
			redact: (value) => value,
			signal,
		});
		expect(logs).toContain(`== ${idA.slice(0, 12)} ==\nlog-for-${idA}`);
		expect(logs).toContain(`== ${idB.slice(0, 12)} ==\nlog-for-${idB}`);
		expect(logs.indexOf(idA)).toBeLessThan(logs.indexOf(idB));

		const stopped = await executor.stopContainers({
			socket: path.join(root, "docker.sock"),
			containers: [idA, idB, idC],
			signal,
		});
		expect(stopped).toEqual([idA, idC]);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("readGitOperation returns undefined quickly when repository is idle", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-git-op-")),
	);
	try {
		fs.mkdirSync(path.join(root, ".git"));
		const state = await readGitOperation(root, new AbortController().signal);
		expect(state).toBeUndefined();
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("symlinked clusters.json and .env edits invalidate caches", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-symlink-cache-")),
	);
	const repoA = path.join(root, "repo-a");
	const repoB = path.join(root, "repo-b");
	const configDir = path.join(root, "config");
	fs.mkdirSync(repoA);
	fs.mkdirSync(repoB);
	fs.mkdirSync(configDir);
	try {
		// Symlinked clusters.json target edits must invalidate Kubernetes adapter cache.
		const kubeconfigFile = path.join(configDir, "kubeconfig");
		fs.writeFileSync(kubeconfigFile, "apiVersion: v1\nkind: Config\n", {
			mode: 0o600,
		});
		const clustersTarget = path.join(root, "clusters-target.json");
		fs.writeFileSync(
			clustersTarget,
			JSON.stringify({
				version: 1,
				clusters: [
					{
						id: "dev",
						context: "ctx-a",
						kubeconfig: kubeconfigFile,
						repositories: [repoA],
					},
				],
			}),
		);
		fs.symlinkSync(clustersTarget, path.join(configDir, "clusters.json"));
		const k8s = createKubernetesAdapter(configDir, [repoA]);
		expect(k8s.list([repoA]).find((c) => c.id === "dev")?.context).toBe(
			"ctx-a",
		);
		fs.writeFileSync(
			clustersTarget,
			JSON.stringify({
				version: 1,
				clusters: [
					{
						id: "dev",
						context: "ctx-b",
						kubeconfig: kubeconfigFile,
						repositories: [repoA],
					},
				],
			}),
		);
		expect(k8s.list([repoA]).find((c) => c.id === "dev")?.context).toBe(
			"ctx-b",
		);

		// Editing configDir/.env must invalidate catalog cache when ${ENVIRONMENT_MCP_BASE_DIR} is used.
		fs.writeFileSync(
			path.join(configDir, ".env"),
			`ENVIRONMENT_MCP_BASE_DIR=${repoA}\n`,
		);
		fs.writeFileSync(
			path.join(configDir, "environments.json"),
			JSON.stringify({
				version: 1,
				projects: [
					{
						id: "api",
						repository: ["$", "{ENVIRONMENT_MCP_BASE_DIR}"].join(""),
						targets: [
							{
								id: "check",
								action: "test",
								runtime: "shell",
								program: "true",
							},
						],
					},
				],
			}),
		);
		const catalog = createCatalogService({
			file: path.join(configDir, "environments.json"),
			format: "v2-config",
			repositories: [repoA, repoB],
		});
		expect(catalog.list({ offset: 0, limit: 10 }).apps[0]?.repository).toBe(
			repoA,
		);
		fs.writeFileSync(
			path.join(configDir, ".env"),
			`ENVIRONMENT_MCP_BASE_DIR=${repoB}\n`,
		);
		expect(catalog.list({ offset: 0, limit: 10 }).apps[0]?.repository).toBe(
			repoB,
		);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("stageWorkloads falls back to per-container containersReady when byContainer metadata is absent", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-stage-fallback-")),
	);
	const repo = path.join(root, "repo");
	const state = path.join(root, "state");
	fs.mkdirSync(repo);
	fs.mkdirSync(state, { mode: 0o700 });
	Bun.spawnSync(["git", "init", "-q"], { cwd: repo });
	Bun.spawnSync(
		[
			"git",
			"-c",
			"user.name=test",
			"-c",
			"user.email=test@example.com",
			"commit",
			"--allow-empty",
			"-q",
			"-m",
			"init",
		],
		{ cwd: repo },
	);
	const socket = path.join(root, "docker.sock");
	const idA = "a".repeat(64);
	const idB = "b".repeat(64);
	const manifest = serverManifestSchema.parse({
		version: 1,
		repositories: [repo],
		services: [],
		apps: [
			{
				id: "api",
				repository: repo,
				targets: [
					{
						id: "run",
						action: "run",
						runtime: "docker",
						executable: {
							kind: "container-run",
							provider: "docker",
							socket,
							name: "environment-mcp-api-run",
							image: "example:latest",
							timeoutSec: 30,
						},
					},
				],
			},
			{
				id: "worker",
				repository: repo,
				targets: [
					{
						id: "run",
						action: "run",
						runtime: "docker",
						executable: {
							kind: "container-run",
							provider: "docker",
							socket,
							name: "environment-mcp-worker-run",
							image: "example:latest",
							timeoutSec: 30,
						},
					},
				],
			},
		],
	});
	let startedCount = 0;
	const readyCalls: string[][] = [];
	const executor: ExecutionPort = {
		async containerRun() {
			startedCount++;
			return {
				exitCode: 0,
				containerId: startedCount === 1 ? idA : idB,
				output: "ok",
				timedOut: false,
				truncated: false,
			};
		},
		async containersReady({ containers }) {
			readyCalls.push([...containers]);
			if (containers.length > 1) {
				// Aggregate response without byContainer symbol must trigger per-container fallback.
				return { readiness: "waiting", source: "docker-running" };
			}
			return containers[0] === idA
				? { readiness: "ready", source: "docker-running" }
				: { readiness: "waiting", source: "docker-running" };
		},
		async stopContainers({ containers }) {
			return [...containers];
		},
		async logs() {
			return "";
		},
		async processStart() {
			throw new Error("unexpected");
		},
		async command() {
			throw new Error("unexpected");
		},
		async dockerBuild() {
			throw new Error("unexpected");
		},
		async composeUp() {
			throw new Error("unexpected");
		},
		async composeContainers() {
			throw new Error("unexpected");
		},
	};
	const journal = openOperationJournal(state, [repo]);
	const scope = journal.createScope("client", repo, "scope");
	const service = createExecutionService(
		manifest,
		journal,
		{
			async inspect() {
				return { status: "absent" };
			},
		},
		executor,
		{ get: () => undefined },
	);
	const agent = service.bind("client", scope.id);
	const signal = new AbortController().signal;
	try {
		await agent.executeIntent("req-1", { app: "api", target: "run" }, signal);
		await agent.executeIntent(
			"req-2",
			{ app: "worker", target: "run" },
			signal,
		);
		readyCalls.length = 0;
		const { workloads } = await agent.workloads(repo, signal);
		expect(readyCalls[0]?.length).toBe(2);
		expect(readyCalls.slice(1).sort()).toEqual([[idA], [idB]]);
		expect(workloads.map((w) => w.state).sort()).toEqual(["exited", "running"]);
	} finally {
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
