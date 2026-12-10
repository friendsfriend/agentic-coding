import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	Client,
	StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OperationRefusal } from "../src/domain/operation.ts";
import type { ProviderPort } from "../src/domain/provider.ts";
import { serveMcpHttp } from "../src/mcp/serve-http.ts";
import type { createCatalogService } from "../src/services/catalog-service.ts";
import {
	createConfigurationRefresh,
	sharedConfigurationBlockers,
} from "../src/services/configuration-refresh.ts";
import { createConfigurationWriteService } from "../src/services/configuration-write-service.ts";
import type { ExecutionSession } from "../src/services/execution-service.ts";
import { openOperationJournal } from "../src/services/operation-journal.ts";

test("MCP HTTP explains only the blockers at the rejecting configuration gate", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-busy-")),
	);
	const repository = path.join(root, "visible-repository");
	const hiddenRepository = path.join(root, "private-repository");
	const repositories = [repository, hiddenRepository];
	fs.mkdirSync(repository);
	fs.mkdirSync(hiddenRepository);
	fs.writeFileSync(
		path.join(root, "config.json"),
		JSON.stringify({ repositories }),
	);
	const definitions = path.join(root, "environments.json");
	const original = JSON.stringify({
		version: 1,
		projects: [{ id: "fixture-app", repository, targets: [] }],
	});
	fs.writeFileSync(definitions, original);
	const token = "fixture".repeat(8);
	const state = path.join(root, "state");
	fs.mkdirSync(state, { mode: 0o700 });
	const journal = openOperationJournal(state, repositories);
	const scope = journal.createScope(
		"private-principal",
		hiddenRepository,
		"fixture",
	);
	const hiddenBinding = journal.bind("private-principal", scope.id);
	const operation = hiddenBinding.admit(
		"private-request",
		"private-request",
		JSON.stringify({
			kind: "executable",
			scope: scope.id,
			principal: "private-principal",
			workspace: scope.workspace,
			intent: { app: "private-app", target: "private-target" },
		}),
		"executable",
	);
	let owned: { id: string; app?: string }[] = [];
	const busyApps = new Set<string>();
	const execution = {
		isBusy: (filter?: { app?: string }) =>
			filter?.app === undefined ? busyApps.size > 0 : busyApps.has(filter.app),
		status: () => ({ owned }),
	} as ExecutionSession;
	const refresh = createConfigurationRefresh({
		configDir: root,
		repositories,
		blockers: () =>
			sharedConfigurationBlockers(
				[
					{
						scopeId: scope.id,
						execution: { isBusy: () => false },
					},
				],
				journal.scopeHasOpenWork,
			),
		apply: () => {
			throw new OperationRefusal("configuration-refresh-invalid");
		},
	});
	const config = createConfigurationWriteService({
		configDir: root,
		repositories,
		refresh,
	});
	const entered = Promise.withResolvers<void>();
	const settle = Promise.withResolvers<never[]>();
	const providers: Pick<ProviderPort, "repositories"> = {
		repositories: () => {
			entered.resolve();
			return settle.promise;
		},
	};
	const server = serveMcpHttp(
		{} as ReturnType<typeof createCatalogService>,
		[{ token, repositories: [repository], execution }],
		{ refresh, config, providers: providers as ProviderPort },
	);
	const client = new Client({ name: "refresh-fixture", version: "1.0.0" });
	const refreshCall = () =>
		client.callTool({ name: "env_refresh", arguments: {} });
	const refusal = (code: string, guidance: string) => ({
		isError: true,
		content: [
			{
				type: "text",
				text: `Environment request refused: ${code}. ${guidance}`,
			},
		],
	});
	const activeGuidance =
		"Execution work is active or unresolved. Wait for active work to settle, check receipts you can access with env_operation or env_history, or ask the controller operator to reconcile unresolved work.";
	let pending: ReturnType<typeof client.callTool> | undefined;
	try {
		await client.connect(
			new StreamableHTTPClientTransport(new URL(server.url), {
				requestInit: { headers: { authorization: `Bearer ${token}` } },
			}),
		);
		expect(await refreshCall()).toMatchObject(
			refusal("configuration-busy", activeGuidance),
		);

		const args = { id: "fixture-app", kind: "app" as const };
		const mutation = { operation: "app-update" as const, ...args };
		const { expectedDigest, confirm } = config.preview(mutation);
		const write = () =>
			client.callTool({
				name: "env_app_update",
				arguments: { ...args, expectedDigest, confirm },
			});
		owned = [];
		busyApps.add("fixture-app");
		expect(await write()).toMatchObject(
			refusal("configuration-busy", activeGuidance),
		);
		busyApps.clear();
		busyApps.add("unrelated-app");
		expect(await write()).toMatchObject(
			refusal(
				"configuration-refresh-invalid",
				`The write was rolled back because configuration refresh was busy. ${activeGuidance}`,
			),
		);
		busyApps.clear();
		owned = [{ id: "visible-workload", app: "fixture-app" }];
		expect(await write()).toMatchObject(
			refusal(
				"configuration-busy",
				"Owned workloads are present. Use env_status to inspect workloads in your own scope; coordinate with the controller operator if the blocker is outside your scope.",
			),
		);
		expect(fs.readFileSync(definitions, "utf8")).toBe(original);
		const createArgs = {
			id: "created-app",
			kind: "app" as const,
			repository,
		};
		const createMutation = {
			operation: "app-create" as const,
			app: createArgs,
		};
		const createPreview = config.preview(createMutation);
		expect(
			await client.callTool({
				name: "env_app_create",
				arguments: {
					...createArgs,
					expectedDigest: createPreview.expectedDigest,
					confirm: createPreview.confirm,
				},
			}),
		).toMatchObject(
			refusal(
				"configuration-refresh-invalid",
				`The write was rolled back because configuration refresh was busy. ${activeGuidance}`,
			),
		);
		expect(fs.readFileSync(definitions, "utf8")).toBe(original);
		owned = [];
		expect(await write()).toMatchObject(
			refusal(
				"configuration-refresh-invalid",
				`The write was rolled back because configuration refresh was busy. ${activeGuidance}`,
			),
		);
		expect(fs.readFileSync(definitions, "utf8")).toBe(original);

		pending = client.callTool({
			name: "env_provider_repos",
			arguments: { provider: "fixture", query: "fixture" },
		});
		await Promise.race([
			entered.promise,
			pending.then(() => {
				throw new Error("Fixture provider did not block");
			}),
		]);
		expect(await refreshCall()).toMatchObject(
			refusal(
				"configuration-busy",
				"Concurrent tool activity is in progress. Retry after that activity settles.",
			),
		);
		settle.resolve([]);
		await pending;

		hiddenBinding.requestCancel(operation.id);
		expect(await write()).toMatchObject(
			refusal(
				"configuration-refresh-invalid",
				"The reload did not apply. Have the operator validate and correct the local configuration before attempting another refresh.",
			),
		);
		expect(fs.readFileSync(definitions, "utf8")).toBe(original);
	} finally {
		settle.resolve([]);
		await pending?.catch(() => undefined);
		await client.close();
		await server.stop();
		journal.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("shared refresh reports active execution without replacing an established refusal", () => {
	const unavailable = new Error("Unavailable fixture observation");
	const unreadable = {
		scopeId: "unreadable",
		execution: {
			isBusy: () => {
				throw unavailable;
			},
		},
	};
	const busy = {
		scopeId: "busy",
		execution: {
			isBusy: () => true,
		},
	};
	expect(() =>
		sharedConfigurationBlockers([unreadable, busy], () => false),
	).toThrow(unavailable);
	expect(
		sharedConfigurationBlockers(
			[unreadable, busy],
			(id) => id === "unreadable",
		),
	).toEqual(["active-work"]);
});

test("refresh publishes complete definitions only when idle and authorization is unchanged", () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-refresh-")),
	);
	const repository = path.join(root, "repo");
	fs.mkdirSync(repository);
	const config = path.join(root, "config.json");
	const definitions = path.join(root, "environments.json");
	fs.writeFileSync(config, JSON.stringify({ repositories: [repository] }));
	const write = (id: string) =>
		fs.writeFileSync(
			definitions,
			JSON.stringify({
				version: 1,
				projects: [{ id, repository, targets: [] }],
			}),
		);
	let idle = true;
	let published = "original";
	const refresh = createConfigurationRefresh({
		configDir: root,
		repositories: [repository],
		blockers: () => (idle ? [] : ["active-work", "owned-workloads"]),
		apply: (next) => {
			published = next.apps[0]?.id ?? "missing";
		},
	});
	try {
		write("updated");
		expect(refresh()).toMatchObject({
			refreshed: true,
			secretsReloaded: false,
		});
		expect(published).toBe("updated");
		idle = false;
		write("blocked");
		expect(refresh).toThrow("configuration-busy");
		expect(published).toBe("updated");
		idle = true;
		fs.writeFileSync(definitions, "invalid private content");
		expect(refresh).toThrow("configuration-refresh-invalid");
		expect(published).toBe("updated");
		write("blocked");
		fs.writeFileSync(
			config,
			JSON.stringify({ repositories: [repository, root] }),
		);
		expect(refresh).toThrow("configuration-refresh-invalid");
		expect(published).toBe("updated");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
