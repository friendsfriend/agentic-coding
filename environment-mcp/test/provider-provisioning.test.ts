import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createProviderCheckout } from "../src/adapters/process/provider-checkout.ts";
import { pinProvisioningRoot } from "../src/configuration/provisioning-root.ts";
import { OperationRefusal } from "../src/domain/operation.ts";
import { startSharedServer } from "../src/services/shared-server.ts";
import { createHttpUiCapabilityApi } from "../src/ui/http-capability-api.ts";

test("server-wide provisioning publishes a durable checkout only for the creating client", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "provider-onboarding-")),
	);
	const directory = path.join(root, "state");
	const workspaceRoot = path.join(root, "workspaces");
	const overrideRoot = path.join(root, "override");
	const existing = path.join(root, "existing");
	const configDir = path.join(root, "config");
	const clients = path.join(root, "clients.json");
	const environments = path.join(configDir, "environments.json");
	for (const folder of [
		configDir,
		existing,
		workspaceRoot,
		overrideRoot,
		directory,
	])
		fs.mkdirSync(folder, { mode: 0o700 });
	const alpha = "a".repeat(32);
	const beta = "b".repeat(32);
	const alphaFile = path.join(root, "alpha");
	const betaFile = path.join(root, "beta");
	fs.writeFileSync(alphaFile, alpha, { mode: 0o600 });
	fs.writeFileSync(betaFile, beta, { mode: 0o600 });
	const alphaClient = {
		id: "alpha",
		repository: existing,
		tokenFile: alphaFile,
	};
	const betaClient = { id: "beta", repository: existing, tokenFile: betaFile };
	const writeClients = (
		defaultRoot?: string,
		alphaRoot?: string,
		betaRoot?: string,
	) => {
		fs.writeFileSync(
			clients,
			JSON.stringify({
				version: 1,
				workspaceRoot: defaultRoot,
				clients: [
					{
						...alphaClient,
						provisioning: alphaRoot ? { workspaceRoot: alphaRoot } : undefined,
					},
					{
						...betaClient,
						provisioning: betaRoot ? { workspaceRoot: betaRoot } : undefined,
					},
				],
			}),
		);
	};
	writeClients(workspaceRoot, undefined, overrideRoot);
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({
			repositories: [existing],
			providers: [
				{
					name: "fixture",
					type: "gitlab",
					baseUrl: "https://provider.test",
					tokenRef: "FIXTURE_TOKEN",
				},
			],
		}),
	);
	fs.writeFileSync(
		path.join(configDir, ".env"),
		"FIXTURE_TOKEN=fake-secret-for-local-test",
		{ mode: 0o600 },
	);
	const original = JSON.stringify({ version: 1, projects: [] });
	fs.writeFileSync(environments, original);
	let refuse = true;
	let replaceRoot = false;
	const movedRoot = `${workspaceRoot}-moved`;
	let attempts = 0;
	const adapters: NonNullable<Parameters<typeof startSharedServer>[1]> = {
		providerFetch: (async (request: URL | Request | string) => {
			const url = new URL(String(request));
			if (url.origin !== "https://provider.test")
				throw new Error("Unexpected origin");
			if (replaceRoot) {
				replaceRoot = false;
				fs.renameSync(workspaceRoot, movedRoot);
				fs.mkdirSync(workspaceRoot, { mode: 0o700 });
			}
			return Response.json(
				url.pathname.endsWith("/branches")
					? [{ name: "main" }, { name: "release" }]
					: { path_with_namespace: "example/library", default_branch: "main" },
			);
		}) as typeof fetch,
		async checkout({ repository }) {
			attempts++;
			fs.mkdirSync(repository);
			return {
				verify() {
					if (refuse) throw new OperationRefusal("repository-unauthorized");
				},
				discard() {
					fs.rmdirSync(repository);
				},
			};
		},
	};
	const options = { configDir, directory, clients, port: 0, idleTimeoutSec: 0 };
	let server: Awaited<ReturnType<typeof startSharedServer>> | undefined;
	try {
		server = await startSharedServer(options, adapters);
		const creator = createHttpUiCapabilityApi({
			url: server.url,
			token: alpha,
		});
		const other = createHttpUiCapabilityApi({ url: server.url, token: beta });
		const input = {
			id: "library",
			kind: "library",
			provider: "fixture",
			repository: "example/library",
			branch: "release",
		};
		expect((await creator.list()).map((entry) => entry.name)).toContain(
			"env_app_provision",
		);
		const overridePreview = await other.invoke("env_app_provision", input);
		expect(overridePreview.status).toBe("confirmation-required");
		expect(path.dirname(String(overridePreview.repository))).toBe(overrideRoot);
		const preview = await creator.invoke("env_app_provision", input);
		const repository = String(preview.repository);
		expect(preview).toMatchObject({
			status: "confirmation-required",
			branch: "release",
		});
		expect(path.dirname(repository)).toBe(workspaceRoot);
		expect(attempts).toBe(0);
		const confirmed = {
			...input,
			expectedDigest: preview.expectedDigest,
			confirm: preview.confirm,
		};
		replaceRoot = true;
		await expect(
			creator.invoke("env_app_provision", confirmed),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		expect(fs.readdirSync(workspaceRoot)).toEqual([]);
		expect(attempts).toBe(0);
		fs.rmdirSync(workspaceRoot);
		fs.renameSync(movedRoot, workspaceRoot);
		expect(
			await creator.invoke("env_app_provision", {
				...confirmed,
				branch: "main",
			}),
		).toMatchObject({ status: "confirmation-required" });
		expect(attempts).toBe(0);
		await expect(
			creator.invoke("env_app_provision", confirmed),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		expect(fs.readFileSync(environments, "utf8")).toBe(original);
		expect(fs.readdirSync(workspaceRoot)).toEqual([]);
		refuse = false;
		expect(await creator.invoke("env_app_provision", confirmed)).toMatchObject({
			status: "completed",
		});
		expect(await creator.invoke("env_list", {})).toMatchObject({
			apps: [{ id: "library", repository, targets: [] }],
		});
		expect(await creator.invoke("env_status", { repository })).toMatchObject({
			scope: { state: "active" },
		});
		expect(await other.invoke("env_list", {})).toMatchObject({
			apps: [],
			repositories: [existing],
		});
		await expect(
			other.invoke("env_git_changes", { repository, session: true }),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		await expect(
			other.invoke("env_target_create", {
				mode: "shell",
				app: "library",
				id: "run",
				action: "run",
				command: "echo unsafe",
			}),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		await server.stop();
		writeClients(undefined, workspaceRoot);
		server = await startSharedServer(options, adapters);
		const resumed = createHttpUiCapabilityApi({
			url: server.url,
			token: alpha,
		});
		const unaffected = createHttpUiCapabilityApi({
			url: server.url,
			token: beta,
		});
		expect((await resumed.list()).map((entry) => entry.name)).toContain(
			"env_app_provision",
		);
		expect((await unaffected.list()).map((entry) => entry.name)).not.toContain(
			"env_app_provision",
		);
		expect(await resumed.invoke("env_status", { repository })).toMatchObject({
			scope: { state: "active" },
		});
		await expect(
			unaffected.invoke("env_status", { repository }),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		expect(attempts).toBe(2);
		expect(await resumed.invoke("env_clusters", {})).toMatchObject({
			clusters: [{ repositories: [existing, repository] }],
		});
		expect(await unaffected.invoke("env_clusters", {})).toMatchObject({
			clusters: [{ repositories: [existing] }],
		});
		const alias = path.join(root, "workspace-alias");
		fs.symlinkSync(root, alias);
		const portable = `\${ENVIRONMENT_MCP_BASE_DIR}/${path.relative(root, repository)}`;
		fs.appendFileSync(
			path.join(configDir, ".env"),
			`\nENVIRONMENT_MCP_BASE_DIR=${alias}\n`,
		);
		const configFile = path.join(configDir, "config.json");
		const operatorConfig = JSON.parse(fs.readFileSync(configFile, "utf8"));
		operatorConfig.repositories.push(portable);
		fs.writeFileSync(configFile, JSON.stringify(operatorConfig));
		const document = JSON.parse(fs.readFileSync(environments, "utf8"));
		delete document.provisionedRepositories;
		document.projects[0].repository = portable;
		fs.writeFileSync(environments, JSON.stringify(document));
		fs.renameSync(repository, `${repository}-original`);
		expect(await resumed.invoke("env_clusters", {})).toMatchObject({
			clusters: [{ repositories: [existing] }],
		});
		expect(await unaffected.invoke("env_list", {})).toMatchObject({
			apps: [],
			repositories: [existing],
		});
		await server.stop();
		writeClients(workspaceRoot, undefined, path.join(root, "missing"));
		server = await startSharedServer(options, adapters);
		const quarantined = createHttpUiCapabilityApi({
			url: server.url,
			token: alpha,
		});
		const unrelated = createHttpUiCapabilityApi({
			url: server.url,
			token: beta,
		});
		expect((await unrelated.list()).map((entry) => entry.name)).not.toContain(
			"env_app_provision",
		);
		expect(await unrelated.invoke("env_list", {})).toMatchObject({
			apps: [],
			repositories: [existing],
		});
		await expect(
			quarantined.invoke("env_status", { repository }),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		fs.mkdirSync(repository);
		await expect(
			quarantined.invoke("env_git_changes", { repository, session: true }),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		const local = { id: "local", repository: existing };
		const localPreview = await unrelated.invoke("env_app_create", local);
		expect(
			await unrelated.invoke("env_app_create", {
				...local,
				expectedDigest: localPreview.expectedDigest,
				confirm: localPreview.confirm,
			}),
		).toMatchObject({ status: "completed" });
		expect(
			fs.readFileSync(path.join(directory, "diagnostics.jsonl"), "utf8"),
		).toContain("provisioning-checkout-quarantined");
	} finally {
		await server?.stop();
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test("an existing checkout on a different branch is never switched or removed", async () => {
	const root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "provider-existing-")),
	);
	const repository = path.join(root, "checkout");
	const remote = "https://provider.test/example/library.git";
	const gitDirectory = path.join(repository, ".git");
	const head = path.join(gitDirectory, "HEAD");
	try {
		fs.mkdirSync(repository);
		fs.chmodSync(root, 0o777);
		expect(() => pinProvisioningRoot(repository)).toThrow(
			"repository-unauthorized",
		);
		fs.chmodSync(root, 0o700);
		fs.mkdirSync(gitDirectory);
		fs.writeFileSync(head, "ref: refs/heads/main\n");
		fs.writeFileSync(
			path.join(gitDirectory, "config"),
			`[remote "origin"]\n\turl = ${remote}\n`,
		);
		const checkout = createProviderCheckout(
			[
				{
					name: "fixture",
					type: "gitlab",
					baseUrl: "https://provider.test",
					username: "",
					tokenRef: "FIXTURE_TOKEN",
				},
			],
			{
				get() {
					throw new Error("An existing checkout needs no clone credential");
				},
			},
		);
		await expect(
			checkout(
				{
					provider: "fixture",
					repository,
					branch: "release",
					source: {
						reference: "example/library",
						remote,
						defaultBranch: "main",
						branches: ["main", "release"],
					},
					verifyRoot: pinProvisioningRoot(root),
				},
				new AbortController().signal,
			),
		).rejects.toMatchObject({ code: "repository-unauthorized" });
		expect(fs.readFileSync(head, "utf8")).toBe("ref: refs/heads/main\n");
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
