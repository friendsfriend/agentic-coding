import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AppRepositoryFamilyError } from "../src/configuration/app-repository-family.ts";
import { readV2Configuration } from "../src/configuration/v2-configuration.ts";
import type { ConfigurationMutation } from "../src/domain/configuration-write.ts";
import { createCapabilities } from "../src/interface/capabilities.ts";
import { toolRefusal } from "../src/mcp/tool-result.ts";
import { createCatalogService } from "../src/services/catalog-service.ts";
import { createConfigurationRefresh } from "../src/services/configuration-refresh.ts";
import { createConfigurationWriteService } from "../src/services/configuration-write-service.ts";

function fixture() {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "mcp-config-write-")),
	);
	const repository = path.join(root, "repo");
	const configDir = path.join(root, "config");
	fs.mkdirSync(repository);
	fs.mkdirSync(configDir, { mode: 0o700 });
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({ repositories: [repository] }),
	);
	const environments = path.join(configDir, "environments.json");
	fs.writeFileSync(
		environments,
		`${JSON.stringify(
			{
				version: 1,
				projects: [
					{
						id: "app-a",
						kind: "app",
						repository,
						defaults: { build: "build" },
						targets: [
							{
								id: "build",
								action: "build",
								runtime: "shell",
								command: "echo build",
							},
						],
					},
				],
			},
			null,
			2,
		)}\n`,
		{ mode: 0o600 },
	);
	return { root, repository, configDir, environments };
}

function serviceFor(configDir: string, repository: string) {
	let refreshes = 0;
	const service = createConfigurationWriteService({
		configDir,
		repositories: [repository],
		refresh: () => {
			refreshes++;
			return { refreshed: true };
		},
	});
	return { service, refreshes: () => refreshes };
}

async function apply(
	service: ReturnType<typeof createConfigurationWriteService>,
	mutation: ConfigurationMutation,
) {
	const preview = service.preview(mutation);
	expect(preview.status).toBe("confirmation-required");
	return await service.apply(mutation, preview.expectedDigest, preview.confirm);
}

test("linked checkout proposals and legacy conflicts leave configuration untouched", async () => {
	const { root, repository, configDir, environments } = fixture();
	try {
		const linked = path.join(root, "linked");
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
			"--quiet",
			"--allow-empty",
			"-m",
			"fixture",
		);
		git("worktree", "add", "--quiet", "--detach", linked);
		const repositories = [repository, linked];
		fs.writeFileSync(
			path.join(configDir, "config.json"),
			JSON.stringify({ repositories }),
		);
		const before = fs.readFileSync(environments, "utf8");
		expect(readV2Configuration(configDir).apps.map((app) => app.id)).toEqual([
			"app-a",
		]);
		const service = createConfigurationWriteService({
			configDir,
			repositories,
			refresh: () => {
				throw new Error("Refused writes must not refresh");
			},
		});
		const mutation: ConfigurationMutation = {
			operation: "app-create",
			app: { id: "linked-app", repository: linked },
		};
		const preview = async (authorized: string[]) => {
			const capabilities = createCapabilities({
				repositories: authorized,
				config: service,
				catalog: {} as never,
				git: {} as never,
				gitActions: {} as never,
			});
			return capabilities
				.invoke("env_app_create", mutation.app, {
					signal: AbortSignal.timeout(1000),
				})
				.catch(toolRefusal);
		};
		const authorized = JSON.stringify(await preview([repository]));
		expect(authorized).toContain("config-repository-family");
		expect(authorized).toContain(repository);
		const masked = JSON.stringify(await preview([linked]));
		expect(masked).toContain("config-invalid");
		expect(masked).not.toContain(repository);
		await expect(
			service.apply(mutation, service.revision().digest, "0".repeat(64)),
		).rejects.toThrow("primary checkout");
		expect(fs.readFileSync(environments, "utf8")).toBe(before);
		expect(fs.readdirSync(configDir).sort()).toEqual([
			"config.json",
			"environments.json",
		]);
		const empty = JSON.stringify({ version: 1, projects: [] });
		fs.writeFileSync(environments, empty);
		expect(() => service.preview(mutation)).toThrow("primary checkout");
		expect(fs.readFileSync(environments, "utf8")).toBe(empty);
		fs.writeFileSync(environments, before);
		const alias = path.join(root, "alias");
		fs.symlinkSync(repository, alias);
		expect(() =>
			service.preview({
				operation: "app-create",
				app: { id: "alias-app", repository: alias },
			}),
		).toThrow("primary checkout");
		const legacy = JSON.parse(before);
		legacy.projects.push({ ...mutation.app, kind: "app", targets: [] });
		fs.writeFileSync(environments, JSON.stringify(legacy));
		const compatibility = createCatalogService({
			file: environments,
			format: "v2-catalog",
			repositories,
		});
		expect(compatibility.list({ offset: 0, limit: 10 })).toMatchObject({
			executionAvailable: false,
			total: 2,
		});
		fs.writeFileSync(
			path.join(configDir, ".env"),
			`ENVIRONMENT_MCP_BASE_DIR=${root}\n`,
		);
		const portableLegacy = JSON.stringify(legacy).replace(
			JSON.stringify(linked),
			JSON.stringify(`\${ENVIRONMENT_MCP_BASE_DIR}/linked`),
		);
		fs.writeFileSync(environments, portableLegacy);
		const result = Bun.spawnSync([
			process.execPath,
			path.resolve(import.meta.dir, "../src/cli.ts"),
			"--doctor",
			"--config-dir",
			configDir,
		]);
		expect(result.exitCode).toBe(1);
		expect(JSON.parse(result.stdout.toString())).toMatchObject({
			status: "invalid",
			issues: expect.arrayContaining([
				{
					issue: "duplicate-app-repository-family",
					apps: ["app-a", "linked-app"],
					primary: repository,
					repositories,
				},
			]),
		});
		expect(() =>
			service.preview({
				operation: "target-update",
				app: "app-a",
				id: "build",
				profile: "alternate",
			}),
		).toThrow("primary checkout");
		expect(fs.readFileSync(environments, "utf8")).toBe(portableLegacy);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("separate Git metadata is not a linked checkout or a primary source recommendation", () => {
	const { root, repository, configDir, environments } = fixture();
	try {
		const metadata = path.join(root, "metadata");
		const linked = path.join(root, "linked");
		const git = (...args: string[]) => {
			const result = Bun.spawnSync(["git", "-C", repository, ...args]);
			if (result.exitCode !== 0) throw new Error(result.stderr.toString());
		};
		git("init", "--quiet", "--separate-git-dir", metadata);
		git(
			"-c",
			"user.name=Fixture",
			"-c",
			"user.email=fixture@example.invalid",
			"commit",
			"--quiet",
			"--allow-empty",
			"-m",
			"fixture",
		);
		git("worktree", "add", "--quiet", "--detach", linked);
		expect(readV2Configuration(configDir).apps[0]?.repository).toBe(repository);
		const source = path.join(repository, "app");
		fs.mkdirSync(source);
		fs.writeFileSync(
			path.join(configDir, "config.json"),
			JSON.stringify({ repositories: [linked, source] }),
		);
		fs.writeFileSync(
			environments,
			JSON.stringify({
				version: 1,
				projects: [{ id: "linked", repository: linked, targets: [] }],
			}),
		);
		try {
			readV2Configuration(configDir);
			throw new Error("Expected linked checkout refusal");
		} catch (error) {
			expect(error).toMatchObject({
				issues: [
					{
						issue: "linked-app-repository",
						apps: ["linked"],
						primary: repository,
						repositories: [linked],
					},
				],
			});
			expect(JSON.stringify(error)).not.toContain(metadata);
			if (!(error instanceof AppRepositoryFamilyError)) throw error;
			expect(JSON.stringify(toolRefusal(error.refusal([source])))).toContain(
				JSON.stringify(source).slice(1, -1),
			);
			expect(error.refusal([linked]).code).toBe("config-invalid");
		}
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("native writes preserve a stored repository reference without widening authority", async () => {
	const { root, repository, configDir, environments } = fixture();
	try {
		const expression = `\${ENVIRONMENT_MCP_BASE_DIR}/repo`;
		const env = path.join(configDir, ".env");
		const config = path.join(configDir, "config.json");
		fs.writeFileSync(config, JSON.stringify({ repositories: [expression] }));
		fs.writeFileSync(env, `ENVIRONMENT_MCP_BASE_DIR=${root}\n`);
		fs.writeFileSync(
			environments,
			fs.readFileSync(environments, "utf8").replace(repository, expression),
		);
		let refreshedRepository: string | undefined;
		const refresh = createConfigurationRefresh({
			configDir,
			repositories: [repository],
			blockers: () => [],
			apply: (manifest) => {
				refreshedRepository = manifest.apps[0]?.repository;
			},
		});
		const service = createConfigurationWriteService({
			configDir,
			repositories: [repository],
			refresh,
		});
		const mutation = {
			operation: "app-update",
			id: "app-a",
			kind: "library",
		} as const;
		expect(() =>
			service.preview({ ...mutation, repository: expression }),
		).toThrow("config-invalid");
		await apply(service, { ...mutation, repository });
		const saved = fs.readFileSync(environments, "utf8");
		expect(JSON.parse(saved).projects[0]).toMatchObject({
			repository: expression,
			kind: "library",
		});
		expect(refreshedRepository).toBe(repository);

		const next = { ...mutation, kind: "app" } as const;
		const preview = service.preview(next);
		const otherBase = path.join(root, "other");
		fs.writeFileSync(env, `ENVIRONMENT_MCP_BASE_DIR=${otherBase}\n`);
		expect(() => service.preview(next)).toThrow(
			/^config-invalid: environments\.json projects\[0\]\.repository: ENVIRONMENT_MCP_BASE_DIR must name an accessible absolute directory$/,
		);
		fs.mkdirSync(path.join(otherBase, "repo"), { recursive: true });
		expect(() => refresh()).toThrow("configuration-refresh-invalid");
		const refusal = await service
			.apply(next, preview.expectedDigest, preview.confirm)
			.then(() => undefined, toolRefusal);
		expect(refusal?.isError).toBe(true);
		expect(refusal?.content[0]?.text).toContain(
			"config-invalid. environments.json projects[0].repository: repository reference is not authorized.",
		);
		expect(refusal?.content[0]?.text).not.toContain(root);
		expect(refusal?.content[0]?.text).not.toContain(expression);
		expect(fs.readFileSync(environments, "utf8")).toBe(saved);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("a portable repository edit confirms and publishes the same identity", async () => {
	const { root, repository, configDir, environments } = fixture();
	try {
		const env = path.join(configDir, ".env");
		const otherBase = path.join(root, "other");
		const otherRepository = path.join(otherBase, "repo");
		fs.mkdirSync(otherRepository, { recursive: true });
		const repositories = [repository, otherRepository];
		fs.writeFileSync(
			path.join(configDir, "config.json"),
			JSON.stringify({ repositories }),
		);
		fs.writeFileSync(env, `ENVIRONMENT_MCP_BASE_DIR=${root}\n`);
		const before = JSON.stringify({
			version: 1,
			projects: [
				{
					id: "app-a",
					repository: `\${ENVIRONMENT_MCP_BASE_DIR}/repo`,
					targets: [],
				},
			],
		});
		fs.writeFileSync(environments, before);
		const published: (string | undefined)[] = [];
		const refresh = createConfigurationRefresh({
			configDir,
			repositories,
			blockers: () => [],
			apply: (manifest) => published.push(manifest.apps[0]?.repository),
		});
		const service = createConfigurationWriteService({
			configDir,
			repositories,
			refresh: (validated) => {
				fs.writeFileSync(env, `ENVIRONMENT_MCP_BASE_DIR=${otherBase}\n`);
				return refresh(validated);
			},
		});
		const mutation = {
			operation: "app-update",
			id: "app-a",
			repository,
		} as const;
		const preview = service.preview(mutation);
		const kindEdit = {
			operation: "app-update",
			id: "app-a",
			kind: "library",
		} as const;
		const kindPreview = service.preview(kindEdit);
		const deleteApp = {
			operation: "app-delete",
			id: "app-a",
			deleteTargets: false,
		} as const;
		const deletePreview = service.preview(deleteApp);
		fs.writeFileSync(env, `ENVIRONMENT_MCP_BASE_DIR=${otherBase}\n`);
		const changed = await service.apply(
			mutation,
			preview.expectedDigest,
			preview.confirm,
		);
		expect(changed).toEqual(service.preview(mutation));
		expect(changed).toMatchObject({ status: "confirmation-required" });
		expect(changed).not.toMatchObject({ nextDigest: preview.nextDigest });
		const changedIdentity = await service.apply(
			kindEdit,
			kindPreview.expectedDigest,
			kindPreview.confirm,
		);
		expect(changedIdentity).toMatchObject({
			status: "confirmation-required",
			nextDigest: kindPreview.nextDigest,
		});
		expect(changedIdentity).not.toMatchObject({ confirm: kindPreview.confirm });
		const changedDelete = await service.apply(
			deleteApp,
			deletePreview.expectedDigest,
			deletePreview.confirm,
		);
		expect(changedDelete).toMatchObject({
			status: "confirmation-required",
			nextDigest: deletePreview.nextDigest,
		});
		expect(changedDelete).not.toMatchObject({ confirm: deletePreview.confirm });
		expect(fs.readFileSync(environments, "utf8")).toBe(before);
		expect(published).toEqual([]);

		fs.writeFileSync(env, `ENVIRONMENT_MCP_BASE_DIR=${root}\n`);
		expect(await apply(service, kindEdit)).toMatchObject({
			status: "completed",
		});
		expect(published).toEqual([repository]);
		refresh();
		expect(published).toEqual([repository, otherRepository]);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("configuration writes preview, validate, back up and refresh", async () => {
	const { root, repository, configDir, environments } = fixture();
	const { service, refreshes } = serviceFor(configDir, repository);
	try {
		const before = service.revision();
		const mutation: ConfigurationMutation = {
			operation: "app-create",
			app: { id: "app-b", kind: "library", repository },
		};
		const preview = service.preview(mutation);
		expect(preview).toMatchObject({
			status: "confirmation-required",
			expectedDigest: before.digest,
		});
		expect(service.revision().digest).toBe(before.digest);
		expect(fs.readFileSync(environments, "utf8")).not.toContain("app-b");

		const mismatch = await service.apply(
			mutation,
			preview.expectedDigest,
			"0".repeat(64),
		);
		expect(mismatch).toMatchObject({ status: "confirmation-required" });
		expect(service.revision().digest).toBe(before.digest);

		const completed = await service.apply(
			mutation,
			preview.expectedDigest,
			preview.confirm,
		);
		expect(completed).toMatchObject({ status: "completed" });
		expect(service.revision()).toMatchObject({ apps: 2, targets: 1 });
		expect(fs.readFileSync(environments, "utf8")).toContain("app-b");
		expect(
			fs
				.readdirSync(configDir)
				.some((entry) => entry.startsWith("environments.json.mcp-bak-")),
		).toBe(true);
		expect(refreshes()).toBe(1);

		await expect(
			service.apply(mutation, preview.expectedDigest, preview.confirm),
		).rejects.toMatchObject({ code: "config-stale" });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("app and target CRUD enforce defaults and references", async () => {
	const { root, repository, configDir, environments } = fixture();
	const { service } = serviceFor(configDir, repository);
	try {
		await expect(
			apply(service, {
				operation: "app-create",
				app: { id: "unauthorized", repository: "/outside" },
			}),
		).rejects.toMatchObject({ code: "config-invalid" });

		await apply(service, {
			operation: "target-create",
			mode: "duplicate",
			app: "app-a",
			sourceApp: "app-a",
			sourceTarget: "build",
			id: "build-qa",
			profile: "qa",
		});
		expect(service.revision().targets).toBe(2);

		await apply(service, {
			operation: "target-update",
			app: "app-a",
			id: "build-qa",
			profile: "review",
			timeoutSec: 30,
		});
		expect(fs.readFileSync(environments, "utf8")).toContain(
			'"profile": "review"',
		);

		await apply(service, {
			operation: "target-create",
			mode: "shell",
			app: "app-a",
			id: "run",
			action: "run",
			command: "sleep 1",
		});
		await apply(service, {
			operation: "target-update",
			app: "app-a",
			id: "run",
			prerequisites: [{ app: "app-a", target: "build" }],
			environment: { MODE: "test" },
			secretRefs: { TOKEN: "FIXTURE_TOKEN" },
			readyText: "ready",
		});
		const updated = fs.readFileSync(environments, "utf8");
		expect(updated).toContain('"MODE": "test"');
		expect(updated).toContain('"TOKEN": "FIXTURE_TOKEN"');
		expect(updated).toContain('"readyText": "ready"');
		await apply(service, {
			operation: "target-update",
			app: "app-a",
			id: "run",
			environment: {},
			secretRefs: {},
		});
		expect(fs.readFileSync(environments, "utf8")).not.toContain(
			'"MODE": "test"',
		);

		await expect(
			apply(service, {
				operation: "target-delete",
				app: "app-a",
				id: "build",
			}),
		).rejects.toMatchObject({ code: "target-is-default" });

		await apply(service, {
			operation: "app-update",
			id: "app-a",
			defaults: { build: "build", run: "run" },
		});
		expect(fs.readFileSync(environments, "utf8")).toContain('"run": "run"');
		await apply(service, {
			operation: "app-update",
			id: "app-a",
			defaults: {},
		});
		await expect(
			apply(service, {
				operation: "target-delete",
				app: "app-a",
				id: "build",
			}),
		).rejects.toMatchObject({ code: "target-referenced" });

		await apply(service, {
			operation: "target-delete",
			app: "app-a",
			id: "run",
		});
		await apply(service, {
			operation: "target-delete",
			app: "app-a",
			id: "build",
		});
		expect(service.revision().targets).toBe(1);

		await apply(service, {
			operation: "app-create",
			app: { id: "app-b", repository },
		});
		await apply(service, {
			operation: "target-create",
			mode: "shell",
			app: "app-b",
			id: "test",
			action: "test",
			command: "echo test",
			profile: "ci",
		});
		await expect(
			apply(service, {
				operation: "app-delete",
				id: "app-b",
				deleteTargets: false,
			}),
		).rejects.toMatchObject({ code: "app-has-targets" });
		await apply(service, {
			operation: "app-delete",
			id: "app-b",
			deleteTargets: true,
		});
		expect(fs.readFileSync(environments, "utf8")).not.toContain('"app-b"');
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
