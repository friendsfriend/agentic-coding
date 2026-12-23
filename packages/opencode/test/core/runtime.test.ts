import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	EnvironmentRuntimeError,
	ensureEnvironmentRuntime,
	MANAGED_CLIENT_ID,
	MANAGED_TOKEN_FILE,
	resolveRuntimeSettings,
	type SpawnedServer,
} from "../../src/core/runtime.ts";

function withTempDir<T>(run: (dir: string) => Promise<T> | T): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "opencode-runtime-test-"));
	return Promise.resolve()
		.then(() => run(dir))
		.finally(() => {
			rmSync(dir, { recursive: true, force: true });
		});
}

function writeValidConfig(configDir: string, repositories: string[]) {
	mkdirSync(configDir, { recursive: true, mode: 0o700 });
	writeFileSync(
		join(configDir, "config.json"),
		`${JSON.stringify({ repositories }, null, 2)}\n`,
		{ mode: 0o600 },
	);
	writeFileSync(
		join(configDir, "environments.json"),
		`${JSON.stringify({ version: 1, projects: [] }, null, 2)}\n`,
		{ mode: 0o600 },
	);
}

function writeFakeBinary(dir: string, name = "fake-environment-mcp"): string {
	const file = join(dir, name);
	writeFileSync(file, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
	return file;
}

function okCapabilitiesResponse(): Response {
	return new Response(JSON.stringify({ actions: [] }), {
		status: 200,
		headers: { "content-type": "application/json" },
	});
}

test("missing, invalid, or empty repository configuration fails without writing user config", async () => {
	await withTempDir(async (dir) => {
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const binary = writeFakeBinary(dir);

		await expect(
			ensureEnvironmentRuntime(
				{ configDir, stateDir, binary, port: 41001 },
				{
					fetch: async () => {
						throw new Error("unreachable");
					},
				},
			),
		).rejects.toMatchObject({ code: "config-missing" });
		expect(existsSync(join(configDir, "config.json"))).toBe(false);
		expect(existsSync(join(configDir, "environments.json"))).toBe(false);
		expect(existsSync(join(configDir, ".env"))).toBe(false);

		mkdirSync(configDir, { recursive: true });
		writeFileSync(join(configDir, "config.json"), "{ invalid");
		writeFileSync(join(configDir, "environments.json"), "{}");
		await expect(
			ensureEnvironmentRuntime({ configDir, stateDir, binary, port: 41001 }),
		).rejects.toMatchObject({ code: "config-invalid" });

		writeValidConfig(configDir, []);
		await expect(
			ensureEnvironmentRuntime({ configDir, stateDir, binary, port: 41001 }),
		).rejects.toMatchObject({ code: "config-invalid" });
	});
});

test("preserves existing clients.json fields and unrelated clients, reuses accepted token without spawning", async () => {
	await withTempDir(async (dir) => {
		const repoPath = join(dir, "repo-a");
		mkdirSync(repoPath, { recursive: true });
		const repo = realpathSync(repoPath);
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const binary = writeFakeBinary(dir);
		writeValidConfig(configDir, [repo]);

		const existingToken = "a".repeat(48);
		const existingTokenFile = join(configDir, "client-token");
		writeFileSync(existingTokenFile, `${existingToken}\n`, { mode: 0o600 });
		const clientsPath = join(configDir, "clients.json");
		writeFileSync(
			clientsPath,
			JSON.stringify(
				{
					version: 1,
					workspaceRoot: dir,
					clients: [
						{
							id: "opencode-installer-space",
							tokenFile: existingTokenFile,
							repositories: [repo],
						},
					],
				},
				null,
				2,
			),
			{ mode: 0o600 },
		);

		let spawned = false;
		const seenAuth: string[] = [];
		const runtime = await ensureEnvironmentRuntime(
			{ configDir, stateDir, binary, port: 41002 },
			{
				fetch: async (_url, init) => {
					const auth = new Headers(init?.headers).get("authorization") ?? "";
					seenAuth.push(auth);
					if (auth === `Bearer ${existingToken}`)
						return okCapabilitiesResponse();
					return new Response("unauthorized", { status: 401 });
				},
				spawnServer: () => {
					spawned = true;
					throw new Error("should not spawn");
				},
			},
		);

		expect(spawned).toBe(false);
		expect(runtime.spawned).toBe(false);
		expect(runtime.tokenFile).toBe(existingTokenFile);
		expect(runtime.mcpCommand).toEqual([
			binary,
			"--connect",
			"--url",
			"http://127.0.0.1:41002/mcp",
			"--token-file",
			existingTokenFile,
		]);
		expect(seenAuth).toContain(`Bearer ${existingToken}`);

		const updatedClients = JSON.parse(readFileSync(clientsPath, "utf8")) as {
			version: number;
			workspaceRoot: string;
			clients: Array<{ id: string; tokenFile: string; repositories: string[] }>;
		};
		expect(updatedClients.workspaceRoot).toBe(dir);
		expect(updatedClients.clients.map((c) => c.id)).toEqual([
			"opencode-installer-space",
			MANAGED_CLIENT_ID,
		]);
		const managedTokenFile = join(configDir, MANAGED_TOKEN_FILE);
		expect(statSync(managedTokenFile).mode & 0o777).toBe(0o600);
	});
});

test("refuses malformed clients.json and non-private token files without overwriting", async () => {
	await withTempDir(async (dir) => {
		const repoPath = join(dir, "repo-a");
		mkdirSync(repoPath, { recursive: true });
		const repo = realpathSync(repoPath);
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const binary = writeFakeBinary(dir);
		writeValidConfig(configDir, [repo]);

		const clientsPath = join(configDir, "clients.json");
		const badClients = JSON.stringify({
			version: 1,
			unexpected: true,
			clients: [],
		});
		writeFileSync(clientsPath, badClients, { mode: 0o600 });
		await expect(
			ensureEnvironmentRuntime({ configDir, stateDir, binary, port: 41003 }),
		).rejects.toMatchObject({ code: "clients-invalid" });
		expect(readFileSync(clientsPath, "utf8")).toBe(badClients);

		rmSync(clientsPath);
		const managedToken = join(configDir, MANAGED_TOKEN_FILE);
		writeFileSync(managedToken, `${"b".repeat(48)}\n`, { mode: 0o644 });
		chmodSync(managedToken, 0o644);
		await expect(
			ensureEnvironmentRuntime({ configDir, stateDir, binary, port: 41003 }),
		).rejects.toMatchObject({ code: "token-invalid" });
		expect(statSync(managedToken).mode & 0o777).toBe(0o644);
	});
});

test("reports auth-mismatch and port-conflict without spawning a second server", async () => {
	await withTempDir(async (dir) => {
		const repoPath = join(dir, "repo-a");
		mkdirSync(repoPath, { recursive: true });
		const repo = realpathSync(repoPath);
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const binary = writeFakeBinary(dir);
		writeValidConfig(configDir, [repo]);

		let spawnCalls = 0;
		const spawnServer = (): SpawnedServer => {
			spawnCalls++;
			throw new Error("should not spawn");
		};

		await expect(
			ensureEnvironmentRuntime(
				{ configDir, stateDir, binary, port: 41004 },
				{
					fetch: async () => new Response("denied", { status: 401 }),
					spawnServer,
				},
			),
		).rejects.toMatchObject({ code: "auth-mismatch" });

		await expect(
			ensureEnvironmentRuntime(
				{ configDir, stateDir, binary, port: 41004 },
				{
					fetch: async () =>
						new Response(JSON.stringify({ hello: "world" }), {
							status: 200,
						}),
					spawnServer,
				},
			),
		).rejects.toMatchObject({ code: "port-conflict" });

		expect(spawnCalls).toBe(0);
	});
});

test("spawns detached server with canonical stateDir, optional provider.env, and handles fast exit and busy-lock retry", async () => {
	await withTempDir(async (dir) => {
		const repoPath = join(dir, "repo-a");
		mkdirSync(repoPath, { recursive: true });
		const repo = realpathSync(repoPath);
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const binary = writeFakeBinary(dir);
		writeValidConfig(configDir, [repo]);
		const providerEnv = join(configDir, "provider.env");
		writeFileSync(providerEnv, "TOKEN_REF=placeholder\n", { mode: 0o600 });

		// 1) Fast child exit fails quickly with startup-failed
		let stopped = false;
		await expect(
			ensureEnvironmentRuntime(
				{ configDir, stateDir, port: 41005 },
				{
					fetch: async () => {
						throw new Error("ECONNREFUSED");
					},
					spawnServer: () => ({
						ready: Promise.reject(new Error("exited")),
						exited: Promise.resolve({
							code: 2,
							signal: null,
							stderr: "fatal error",
						}),
						detach: () => {},
						stop: () => {
							stopped = true;
						},
					}),
					probeIntervalMs: 10,
					startupTimeoutMs: 500,
				},
				{ ...process.env, ENVIRONMENT_MCP_BINARY: binary },
			),
		).rejects.toThrow(EnvironmentRuntimeError);
		expect(stopped).toBe(true);

		// 2) Busy-lock exit retries until concurrent server responds
		let probeCount = 0;
		let capturedArgs: readonly string[] = [];
		let capturedBinary = "";
		let capturedCwd = "";
		const runtime = await ensureEnvironmentRuntime(
			{ configDir, stateDir, port: 41006 },
			{
				fetch: async () => {
					probeCount++;
					if (probeCount >= 3) return okCapabilitiesResponse();
					throw new Error("ECONNREFUSED");
				},
				spawnServer: (input) => {
					capturedArgs = input.args;
					capturedBinary = input.binary;
					capturedCwd = input.cwd;
					return {
						ready: Promise.reject(new Error("lock busy")),
						exited: Promise.resolve({
							code: 1,
							signal: null,
							stderr: "journal lock is busy",
						}),
						detach: () => {},
					};
				},
				probeIntervalMs: 10,
				startupTimeoutMs: 1000,
			},
			{ ...process.env, ENVIRONMENT_MCP_BINARY: binary },
		);

		const canonicalState = realpathSync(stateDir);
		expect(capturedBinary).toBe(binary);
		expect(capturedCwd).toBe(canonicalState);
		expect(capturedArgs).toEqual([
			"--serve",
			"--config-dir",
			configDir,
			"--state-dir",
			canonicalState,
			"--clients",
			join(configDir, "clients.json"),
			"--port",
			"41006",
			"--provider-env-file",
			providerEnv,
		]);
		expect(runtime.spawned).toBe(true);
		expect(runtime.stateDir).toBe(canonicalState);
		expect(runtime.tokenFile).toBe(join(configDir, MANAGED_TOKEN_FILE));
	});
});

test("resolveRuntimeSettings validates loopback URL and port bounds", () => {
	expect(() =>
		resolveRuntimeSettings({ url: "http://example.com:38471" }),
	).toThrow(EnvironmentRuntimeError);
	expect(() => resolveRuntimeSettings({ port: 99999 })).toThrow(
		EnvironmentRuntimeError,
	);
	const settings = resolveRuntimeSettings(
		{ port: 41234, server: "custom-env" },
		{},
		"/tmp/fake-home",
	);
	expect(settings.url).toBe("http://127.0.0.1:41234");
	expect(settings.server).toBe("custom-env");
});

test("attaches to winning concurrent server even when losing child exits with empty stderr", async () => {
	await withTempDir(async (dir) => {
		const repoPath = join(dir, "repo-a");
		mkdirSync(repoPath, { recursive: true });
		const repo = realpathSync(repoPath);
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const binary = writeFakeBinary(dir);
		writeValidConfig(configDir, [repo]);

		let probeCalls = 0;
		const runtime = await ensureEnvironmentRuntime(
			{ configDir, stateDir, binary, port: 41007 },
			{
				fetch: async () => {
					probeCalls++;
					if (probeCalls >= 2) return okCapabilitiesResponse();
					throw new Error("ECONNREFUSED");
				},
				spawnServer: () => ({
					ready: Promise.reject(new Error("exited")),
					exited: Promise.resolve({
						code: 1,
						signal: null,
						stderr: "",
					}),
					detach: () => {},
				}),
				probeIntervalMs: 10,
				startupTimeoutMs: 500,
			},
		);

		expect(runtime.spawned).toBe(true);
		expect(probeCalls).toBe(2);
	});
});

test("downloads and caches GitHub Release binary with strict SHA-256 verification", async () => {
	await withTempDir(async (dir) => {
		const repoPath = join(dir, "repo-a");
		mkdirSync(repoPath, { recursive: true });
		const repo = realpathSync(repoPath);
		const configDir = join(dir, "config");
		const stateDir = join(dir, "state");
		const cacheHome = join(dir, "cache");
		const fakePkgRoot = join(dir, "pkg");
		mkdirSync(fakePkgRoot, { recursive: true });
		writeValidConfig(configDir, [repo]);

		const payload = Buffer.from("#!/bin/sh\nexit 0\n");
		const validSha = createHash("sha256").update(payload).digest("hex");
		const target = {
			target: "darwin-arm64" as const,
			os: "darwin" as const,
			cpu: "arm64" as const,
			bunTarget: "bun-darwin-arm64",
			packageName: "@agentic-coding/environment-mcp-darwin-arm64",
			packageDirectory: "environment-mcp-darwin-arm64",
		};
		writeFileSync(
			join(fakePkgRoot, "release-checksums.json"),
			JSON.stringify({
				version: "0.1.0",
				repository: "friendsfriend/agentic-coding",
				sha256: { "environment-mcp-darwin-arm64": "0".repeat(64) },
			}),
		);

		// 1) Checksum mismatch refuses download without leaving a cached binary
		await expect(
			ensureEnvironmentRuntime(
				{ configDir, stateDir, port: 41008 },
				{
					packageRoot: fakePkgRoot,
					target,
					fetch: async () => new Response(payload, { status: 200 }),
				},
				{ ...process.env, HOME: dir, XDG_CACHE_HOME: cacheHome },
			),
		).rejects.toMatchObject({ code: "binary-missing" });
		const expectedCached = join(
			cacheHome,
			`agentic-coding/bin/environment-mcp-darwin-arm64-0.1.0-${validSha.slice(0, 12)}`,
		);
		expect(existsSync(expectedCached)).toBe(false);

		// 2) Valid checksum downloads, caches with 0755, and reuses on second call
		writeFileSync(
			join(fakePkgRoot, "release-checksums.json"),
			JSON.stringify({
				version: "0.1.0",
				repository: "friendsfriend/agentic-coding",
				sha256: { "environment-mcp-darwin-arm64": validSha },
			}),
		);
		let downloads = 0;
		const runtime = await ensureEnvironmentRuntime(
			{ configDir, stateDir, port: 41008 },
			{
				packageRoot: fakePkgRoot,
				target,
				fetch: async (input) => {
					const url = String(input);
					if (url.includes("/releases/download/opencode-v0.1.0/")) {
						downloads++;
						return new Response(payload, { status: 200 });
					}
					return okCapabilitiesResponse();
				},
			},
			{ ...process.env, HOME: dir, XDG_CACHE_HOME: cacheHome },
		);
		expect(downloads).toBe(1);
		expect(runtime.binary).toBe(expectedCached);
		expect(statSync(expectedCached).mode & 0o755).toBe(0o755);

		// Second call reuses cached binary without downloading again
		await ensureEnvironmentRuntime(
			{ configDir, stateDir, port: 41008 },
			{
				packageRoot: fakePkgRoot,
				target,
				fetch: async (input) => {
					const url = String(input);
					if (url.includes("/releases/download/")) {
						downloads++;
						throw new Error("should not re-download");
					}
					return okCapabilitiesResponse();
				},
			},
			{ ...process.env, HOME: dir, XDG_CACHE_HOME: cacheHome },
		);
		expect(downloads).toBe(1);
	});
});
