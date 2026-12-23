import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
	accessSync,
	chmodSync,
	closeSync,
	constants,
	lstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readV2ConfigurationSnapshot } from "../../../../environment-mcp/src/configuration/v2-configuration.ts";
import {
	hostTarget,
	RELEASE_REPOSITORY,
	releaseAssetName,
	releaseAssetUrl,
	type TargetInfo,
} from "./platform.ts";

export const MANAGED_CLIENT_ID = "opencode-plugin";
export const MANAGED_TOKEN_FILE = "opencode-plugin-token";
const DEFAULT_PORT = 38471;
const DEFAULT_SERVER = "environment-mcp";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export type EnvironmentRuntimeErrorCode =
	| "config-missing"
	| "config-invalid"
	| "no-repositories"
	| "binary-unsupported"
	| "binary-missing"
	| "token-invalid"
	| "clients-invalid"
	| "auth-mismatch"
	| "port-conflict"
	| "startup-failed";

export class EnvironmentRuntimeError extends Error {
	constructor(
		readonly code: EnvironmentRuntimeErrorCode,
		message: string,
	) {
		super(message);
		this.name = "EnvironmentRuntimeError";
	}
}

export type EnvironmentRuntimeSettings = {
	readonly configDir: string;
	readonly stateDir: string;
	readonly providerEnvFile: string;
	readonly url: string;
	readonly port: number;
	readonly server: string;
	readonly tokenFileOverride?: string;
	readonly binaryOverride?: string;
};

export type EnvironmentRuntime = {
	readonly url: string;
	readonly port: number;
	readonly configDir: string;
	readonly stateDir: string;
	readonly tokenFile: string;
	readonly binary: string;
	readonly server: string;
	readonly spawned: boolean;
	readonly mcpCommand: readonly string[];
};

export type SpawnedServer = {
	readonly ready: Promise<{ readonly url?: string }>;
	readonly exited: Promise<{
		readonly code: number | null;
		readonly signal: string | null;
		readonly stderr: string;
		readonly error?: Error;
	}>;
	readonly detach: () => void;
	readonly stop?: () => void;
};

export type EnvironmentRuntimeDeps = {
	readonly fetch?: (
		input: string | URL | Request,
		init?: RequestInit,
	) => Promise<Response>;
	readonly readSnapshot?: (configDir: string) => {
		readonly manifest: { readonly repositories: readonly string[] };
	};
	readonly spawnServer?: (input: {
		readonly binary: string;
		readonly args: readonly string[];
		readonly cwd: string;
		readonly env: NodeJS.ProcessEnv;
	}) => SpawnedServer;
	readonly resolveBinary?: (
		settings: EnvironmentRuntimeSettings,
	) => string | undefined;
	readonly packageRoot?: string;
	readonly uid?: number;
	readonly target?: TargetInfo;
	readonly probeTimeoutMs?: number;
	readonly startupTimeoutMs?: number;
	readonly probeIntervalMs?: number;
};

function optionText(
	options: Readonly<Record<string, unknown>> | undefined,
	key: string,
): string | undefined {
	const value = options?.[key];
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function envText(env: NodeJS.ProcessEnv, key: string): string | undefined {
	const value = env[key];
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionPort(
	options: Readonly<Record<string, unknown>> | undefined,
): number | undefined {
	const value = options?.port;
	if (typeof value === "number" && Number.isInteger(value)) return value;
	if (typeof value === "string" && /^\d+$/.test(value.trim()))
		return Number(value.trim());
	return undefined;
}

function validPort(value: number): boolean {
	return Number.isInteger(value) && value > 0 && value <= 65535;
}

function normalizeLoopbackUrl(raw: string): {
	readonly url: string;
	readonly port: number;
} {
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		throw new EnvironmentRuntimeError(
			"config-invalid",
			"Environment MCP URL must be an http://127.0.0.1 URL",
		);
	}
	if (
		parsed.protocol !== "http:" ||
		parsed.hostname !== "127.0.0.1" ||
		parsed.username ||
		parsed.password ||
		parsed.search ||
		parsed.hash ||
		(parsed.pathname !== "/" && parsed.pathname !== "") ||
		!parsed.port
	)
		throw new EnvironmentRuntimeError(
			"config-invalid",
			"Environment MCP URL must be an http://127.0.0.1:PORT loopback URL",
		);
	const port = Number(parsed.port);
	if (!validPort(port))
		throw new EnvironmentRuntimeError(
			"config-invalid",
			"Environment MCP port must be between 1 and 65535",
		);
	return { url: `http://127.0.0.1:${port}`, port };
}

export function resolveRuntimeSettings(
	options?: Readonly<Record<string, unknown>>,
	env: NodeJS.ProcessEnv = process.env,
	home: string = homedir(),
): EnvironmentRuntimeSettings {
	const portOption =
		optionPort(options) ??
		(envText(env, "ENVIRONMENT_MCP_PORT")
			? Number(envText(env, "ENVIRONMENT_MCP_PORT"))
			: undefined) ??
		DEFAULT_PORT;
	if (!validPort(portOption))
		throw new EnvironmentRuntimeError(
			"config-invalid",
			"Environment MCP port must be between 1 and 65535",
		);
	const rawUrl =
		optionText(options, "url") ??
		envText(env, "ENVIRONMENT_MCP_URL") ??
		`http://127.0.0.1:${portOption}`;
	const loopback = normalizeLoopbackUrl(rawUrl);
	const configDir = path.resolve(
		optionText(options, "configDir") ??
			envText(env, "ENVIRONMENT_MCP_CONFIG_DIR") ??
			path.join(home, ".config/environment-mcp"),
	);
	const stateDir = path.resolve(
		optionText(options, "stateDir") ??
			envText(env, "ENVIRONMENT_MCP_STATE_DIR") ??
			path.join(home, ".local/state/environment-mcp"),
	);
	const providerEnvFile = path.resolve(
		optionText(options, "providerEnvFile") ??
			path.join(configDir, "provider.env"),
	);
	const tokenFileOverrideRaw =
		optionText(options, "tokenFile") ??
		envText(env, "ENVIRONMENT_MCP_TOKEN_FILE");
	const binaryOverrideRaw =
		optionText(options, "binary") ?? envText(env, "ENVIRONMENT_MCP_BINARY");
	return {
		configDir,
		stateDir,
		providerEnvFile,
		url: loopback.url,
		port: loopback.port,
		server: optionText(options, "server") ?? DEFAULT_SERVER,
		...(tokenFileOverrideRaw
			? { tokenFileOverride: path.resolve(tokenFileOverrideRaw) }
			: {}),
		...(binaryOverrideRaw
			? { binaryOverride: path.resolve(binaryOverrideRaw) }
			: {}),
	};
}

function regularFile(file: string): boolean {
	try {
		const stat = lstatSync(file);
		return stat.isFile();
	} catch {
		return false;
	}
}

function validateConfiguredRepositories(
	settings: EnvironmentRuntimeSettings,
	deps: EnvironmentRuntimeDeps,
): readonly string[] {
	for (const name of ["config.json", "environments.json"]) {
		const file = path.join(settings.configDir, name);
		if (!regularFile(file))
			throw new EnvironmentRuntimeError(
				"config-missing",
				`Environment MCP configuration is missing ${file}; create config.json and environments.json before loading the integration.`,
			);
	}
	let snapshot: {
		readonly manifest: { readonly repositories: readonly string[] };
	};
	try {
		snapshot = (deps.readSnapshot ?? readV2ConfigurationSnapshot)(
			settings.configDir,
		);
	} catch (error) {
		throw new EnvironmentRuntimeError(
			"config-invalid",
			`Environment MCP configuration is invalid: ${error instanceof Error ? error.message : "configuration rejected"}`,
		);
	}
	const repositories = snapshot.manifest.repositories;
	if (!repositories.length || repositories.length > 64)
		throw new EnvironmentRuntimeError(
			"no-repositories",
			"Environment MCP configuration has no authorized repositories; add repository paths to config.json.",
		);
	return repositories;
}

function executable(file: string): boolean {
	try {
		const stat = statSync(file);
		if (!stat.isFile()) return false;
		accessSync(file, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

function packageRoot(): string {
	const fromDist = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
	if (path.basename(fromDist) === "src") return path.dirname(fromDist);
	return fromDist;
}

type ReleaseChecksums = {
	readonly version: string;
	readonly repository?: string;
	readonly sha256: Readonly<Record<string, string>>;
};

function readReleaseChecksums(root: string): ReleaseChecksums | undefined {
	const file = path.join(root, "release-checksums.json");
	if (!regularFile(file)) return undefined;
	try {
		const parsed = JSON.parse(
			readFileSync(file, "utf8"),
		) as Partial<ReleaseChecksums>;
		if (
			typeof parsed.version !== "string" ||
			!parsed.version.trim() ||
			typeof parsed.sha256 !== "object" ||
			parsed.sha256 === null ||
			Array.isArray(parsed.sha256)
		)
			return undefined;
		return {
			version: parsed.version.trim(),
			...(typeof parsed.repository === "string" && parsed.repository.trim()
				? { repository: parsed.repository.trim() }
				: {}),
			sha256: parsed.sha256 as Record<string, string>,
		};
	} catch {
		return undefined;
	}
}

function sha256Hex(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

async function ensureGitHubReleaseBinary(
	root: string,
	target: TargetInfo,
	deps: EnvironmentRuntimeDeps,
	env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
	const manifest = readReleaseChecksums(root);
	if (!manifest) return undefined;
	const asset = releaseAssetName(target.target);
	const expected = manifest.sha256[asset]?.toLowerCase();
	if (!expected || !/^[0-9a-f]{64}$/.test(expected)) return undefined;
	const home = env.HOME || homedir();
	const cacheHome = env.XDG_CACHE_HOME || path.join(home, ".cache");
	const cacheDir = path.join(cacheHome, "agentic-coding", "bin");
	const destination = path.join(
		cacheDir,
		`${asset}-${manifest.version}-${expected.slice(0, 12)}`,
	);
	if (executable(destination)) {
		try {
			if (sha256Hex(readFileSync(destination)) === expected) return destination;
		} catch {
			// Fall through and re-download if unreadable.
		}
	}

	const url = releaseAssetUrl(
		manifest.version,
		target.target,
		manifest.repository ?? RELEASE_REPOSITORY,
	);
	const fetcher = deps.fetch ?? fetch;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 60_000);
	let response: Response;
	let bytes: Uint8Array;
	try {
		response = await fetcher(url, { signal: controller.signal });
		if (!response.ok)
			throw new EnvironmentRuntimeError(
				"binary-missing",
				`Failed to download Environment MCP binary from ${url} (HTTP ${response.status}).`,
			);
		bytes = new Uint8Array(await response.arrayBuffer());
	} catch (error) {
		if (error instanceof EnvironmentRuntimeError) throw error;
		throw new EnvironmentRuntimeError(
			"binary-missing",
			`Failed to download Environment MCP binary from ${url}: ${error instanceof Error ? error.message : "network error"}`,
		);
	} finally {
		clearTimeout(timer);
	}
	const actual = sha256Hex(bytes);
	if (actual !== expected)
		throw new EnvironmentRuntimeError(
			"binary-missing",
			`Environment MCP binary checksum mismatch for ${asset} (expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…).`,
		);
	mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
	const temporary = `${destination}.${randomBytes(6).toString("hex")}.tmp`;
	writeFileSync(temporary, bytes, { flag: "wx", mode: 0o755 });
	try {
		chmodSync(temporary, 0o755);
		renameSync(temporary, destination);
	} finally {
		rmSync(temporary, { force: true });
	}
	return destination;
}

async function resolveRuntimeBinary(
	settings: EnvironmentRuntimeSettings,
	deps: EnvironmentRuntimeDeps,
	env: NodeJS.ProcessEnv,
): Promise<string> {
	if (deps.resolveBinary) {
		const resolved = deps.resolveBinary(settings);
		if (!resolved)
			throw new EnvironmentRuntimeError(
				"binary-missing",
				"Environment MCP binary is unavailable for this platform.",
			);
		return resolved;
	}
	if (settings.binaryOverride) {
		if (!executable(settings.binaryOverride))
			throw new EnvironmentRuntimeError(
				"binary-missing",
				`Environment MCP binary is missing or not executable: ${settings.binaryOverride}`,
			);
		return settings.binaryOverride;
	}
	const target = deps.target ?? hostTarget();
	const root = deps.packageRoot ?? packageRoot();
	const candidates: string[] = [];
	if (!deps.packageRoot) {
		const require = createRequire(import.meta.url);
		try {
			const manifest = require.resolve(`${target.packageName}/package.json`);
			candidates.push(
				path.join(path.dirname(manifest), "bin", "environment-mcp"),
			);
		} catch {
			// Locally staged platform package not present; use local/release fallbacks.
		}
	}
	candidates.push(
		path.resolve(root, "..", target.packageDirectory, "bin", "environment-mcp"),
		path.join(root, "bin", "environment-mcp"),
		path.join(root, "bin", `environment-mcp-${target.target}`),
		path.join(root, "native", target.target, "environment-mcp"),
	);
	const found = candidates.find(executable);
	if (found) return found;
	const downloaded = await ensureGitHubReleaseBinary(root, target, deps, env);
	if (downloaded) return downloaded;
	throw new EnvironmentRuntimeError(
		"binary-missing",
		`Environment MCP binary for ${target.target} is unavailable; run bun run plugin:build or install from a GitHub release.`,
	);
}

function readPrivateToken(file: string, uid: number): string | undefined {
	if (!path.isAbsolute(file)) return undefined;
	let stat: ReturnType<typeof lstatSync>;
	try {
		stat = lstatSync(file);
	} catch {
		return undefined;
	}
	if (
		!stat.isFile() ||
		stat.nlink !== 1 ||
		stat.uid !== uid ||
		(stat.mode & 0o077) !== 0 ||
		stat.size > 4096
	)
		return undefined;
	try {
		const token = readFileSync(file, "utf8").trim();
		return TOKEN_PATTERN.test(token) ? token : undefined;
	} catch {
		return undefined;
	}
}

function atomicWrite(file: string, content: string, mode: number) {
	const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
	writeFileSync(temporary, content, { flag: "wx", mode });
	try {
		renameSync(temporary, file);
	} finally {
		rmSync(temporary, { force: true });
	}
}

function ensureTokenFile(file: string, uid: number): string {
	const existing = readPrivateToken(file, uid);
	if (existing) return existing;
	try {
		const stat = lstatSync(file);
		if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== uid)
			throw new EnvironmentRuntimeError(
				"token-invalid",
				`Environment MCP token path is not a private regular file: ${file}`,
			);
		if ((stat.mode & 0o077) !== 0 || stat.size > 4096)
			throw new EnvironmentRuntimeError(
				"token-invalid",
				`Environment MCP token file is not private: ${file}`,
			);
		const token = readFileSync(file, "utf8").trim();
		if (!TOKEN_PATTERN.test(token))
			throw new EnvironmentRuntimeError(
				"token-invalid",
				`Environment MCP token file is invalid: ${file}`,
			);
		return token;
	} catch (error) {
		if (error instanceof EnvironmentRuntimeError) throw error;
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const token = randomBytes(32).toString("base64url");
	try {
		writeFileSync(file, `${token}\n`, { flag: "wx", mode: 0o600 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		const concurrent = readPrivateToken(file, uid);
		if (!concurrent)
			throw new EnvironmentRuntimeError(
				"token-invalid",
				`Environment MCP token file is invalid: ${file}`,
			);
		return concurrent;
	}
	return token;
}

const IDENTIFIER = /^[a-z][a-z0-9-]{0,63}$/;
const TOKEN_ENV = /^[A-Z_][A-Z0-9_]{0,127}$/;
const TOP_LEVEL_CLIENT_KEYS = new Set(["version", "workspaceRoot", "clients"]);
const CLIENT_KEYS = new Set([
	"id",
	"repository",
	"repositories",
	"tokenEnv",
	"tokenFile",
	"provisioning",
]);
const MAX_CLIENTS = 32;

function boundedString(value: unknown, max = 4096): value is string {
	return typeof value === "string" && value.length > 0 && value.length <= max;
}

function validWorkspaceRoot(value: unknown): boolean {
	return boundedString(value) && value.startsWith("/");
}

function validateClient(
	value: unknown,
	index: number,
	file: string,
	seen: Set<string>,
): asserts value is Record<string, unknown> {
	const label = `Environment MCP clients configuration ${file}: clients[${index}]`;
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} must be an object.`,
		);
	const client = value as Record<string, unknown>;
	for (const key of Object.keys(client))
		if (!CLIENT_KEYS.has(key))
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`${label} has an unsupported field: ${key}.`,
			);
	if (typeof client.id !== "string" || !IDENTIFIER.test(client.id))
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} has an invalid id.`,
		);
	if (seen.has(client.id))
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${file} has duplicate client id ${client.id}.`,
		);
	seen.add(client.id);
	const hasRepository = client.repository !== undefined;
	const hasRepositories = client.repositories !== undefined;
	if (hasRepository === hasRepositories)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} must set exactly one of repository or repositories.`,
		);
	if (
		hasRepository &&
		(!boundedString(client.repository) || !client.repository.trim())
	)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} has an invalid repository.`,
		);
	if (hasRepositories) {
		const repositories = client.repositories;
		if (
			!Array.isArray(repositories) ||
			repositories.length < 1 ||
			repositories.length > 64 ||
			repositories.some((repository) => !boundedString(repository))
		)
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`${label} has invalid repositories.`,
			);
	}
	const hasTokenEnv = client.tokenEnv !== undefined;
	const hasTokenFile = client.tokenFile !== undefined;
	if (hasTokenEnv === hasTokenFile)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} must set exactly one of tokenEnv or tokenFile.`,
		);
	if (
		hasTokenEnv &&
		(typeof client.tokenEnv !== "string" || !TOKEN_ENV.test(client.tokenEnv))
	)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} has an invalid tokenEnv reference.`,
		);
	if (
		hasTokenFile &&
		(!boundedString(client.tokenFile) || !path.isAbsolute(client.tokenFile))
	)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`${label} has an invalid tokenFile reference.`,
		);
	if (client.provisioning !== undefined) {
		const provisioning = client.provisioning;
		if (
			!provisioning ||
			typeof provisioning !== "object" ||
			Array.isArray(provisioning)
		)
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`${label} has invalid provisioning settings.`,
			);
		const record = provisioning as Record<string, unknown>;
		const keys = Object.keys(record);
		if (
			keys.length !== 1 ||
			keys[0] !== "workspaceRoot" ||
			!validWorkspaceRoot(record.workspaceRoot)
		)
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`${label} has invalid provisioning settings.`,
			);
	}
}

function ensureManagedClient(
	settings: EnvironmentRuntimeSettings,
	repositories: readonly string[],
	uid: number,
): {
	readonly clientsPath: string;
	readonly tokenFile: string;
	readonly candidateTokenFiles: readonly string[];
} {
	const clientsPath = path.join(settings.configDir, "clients.json");
	const tokenFile = path.join(settings.configDir, MANAGED_TOKEN_FILE);
	let raw: string | undefined;
	try {
		const stat = lstatSync(clientsPath);
		if (!stat.isFile())
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`Environment MCP clients configuration is not a regular file: ${clientsPath}`,
			);
		raw = readFileSync(clientsPath, "utf8");
	} catch (error) {
		if (
			error instanceof EnvironmentRuntimeError ||
			(error as NodeJS.ErrnoException).code !== "ENOENT"
		)
			throw error;
	}
	let document: Record<string, unknown> = { version: 1, clients: [] };
	let existing = false;
	if (raw !== undefined) {
		existing = true;
		try {
			const parsed = JSON.parse(raw);
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
				throw new Error("not an object");
			document = parsed as Record<string, unknown>;
		} catch {
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`Environment MCP clients configuration is invalid: ${clientsPath}`,
			);
		}
		for (const key of Object.keys(document))
			if (!TOP_LEVEL_CLIENT_KEYS.has(key))
				throw new EnvironmentRuntimeError(
					"clients-invalid",
					`Environment MCP clients configuration has an unsupported field: ${key}.`,
				);
		if (document.version !== 1 || !Array.isArray(document.clients))
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`Environment MCP clients configuration must contain version 1 and a clients array: ${clientsPath}`,
			);
		if (
			document.workspaceRoot !== undefined &&
			!validWorkspaceRoot(document.workspaceRoot)
		)
			throw new EnvironmentRuntimeError(
				"clients-invalid",
				`Environment MCP clients configuration has an invalid workspaceRoot: ${clientsPath}`,
			);
	}
	const clients = (document.clients ?? []) as unknown[];
	if (!Array.isArray(clients))
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`Environment MCP clients configuration is invalid: ${clientsPath}`,
		);
	if (clients.length > MAX_CLIENTS)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`Environment MCP clients configuration has too many clients: ${clientsPath}`,
		);
	const seen = new Set<string>();
	for (const [index, client] of clients.entries())
		validateClient(client, index, clientsPath, seen);
	const managed = clients.filter((client): client is Record<string, unknown> =>
		Boolean(
			client &&
				typeof client === "object" &&
				!Array.isArray(client) &&
				(client as Record<string, unknown>).id === MANAGED_CLIENT_ID,
		),
	);
	if (managed.length > 1)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`Environment MCP clients configuration has duplicate ${MANAGED_CLIENT_ID} bindings.`,
		);
	if (!managed.length && clients.length >= MAX_CLIENTS)
		throw new EnvironmentRuntimeError(
			"clients-invalid",
			`Environment MCP clients configuration already contains the maximum number of clients: ${clientsPath}`,
		);
	const previous = managed[0] ?? {};
	const binding: Record<string, unknown> = {
		...previous,
		id: MANAGED_CLIENT_ID,
		tokenFile,
		repositories: [...repositories],
	};
	delete binding.repository;
	delete binding.tokenEnv;
	const nextClients = [
		...clients.filter(
			(client) =>
				!(
					client &&
					typeof client === "object" &&
					!Array.isArray(client) &&
					(client as Record<string, unknown>).id === MANAGED_CLIENT_ID
				),
		),
		binding,
	];
	const nextDocument = {
		...document,
		version: 1,
		clients: nextClients,
	};
	const unchanged =
		existing && JSON.stringify(nextDocument) === JSON.stringify(document);
	if (!unchanged) {
		ensureTokenFile(tokenFile, uid);
		atomicWrite(
			clientsPath,
			`${JSON.stringify(nextDocument, null, 2)}\n`,
			0o600,
		);
	} else {
		ensureTokenFile(tokenFile, uid);
	}
	const candidates = new Set<string>();
	if (settings.tokenFileOverride) candidates.add(settings.tokenFileOverride);
	candidates.add(tokenFile);
	for (const client of nextClients) {
		if (
			client &&
			typeof client === "object" &&
			!Array.isArray(client) &&
			typeof (client as Record<string, unknown>).tokenFile === "string"
		)
			candidates.add((client as Record<string, unknown>).tokenFile as string);
	}
	for (const candidate of [...candidates]) {
		if (path.isAbsolute(candidate)) candidates.add(path.resolve(candidate));
	}
	return {
		clientsPath,
		tokenFile,
		candidateTokenFiles: [...candidates],
	};
}

function ensurePrivateDirectory(directory: string) {
	try {
		const stat = lstatSync(directory);
		if (!stat.isDirectory())
			throw new EnvironmentRuntimeError(
				"startup-failed",
				`Environment MCP state path is not a directory: ${directory}`,
			);
	} catch (error) {
		if (error instanceof EnvironmentRuntimeError) throw error;
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		mkdirSync(directory, { recursive: true, mode: 0o700 });
	}
	const stat = lstatSync(directory);
	if (!stat.isDirectory())
		throw new EnvironmentRuntimeError(
			"startup-failed",
			`Environment MCP state path is not a directory: ${directory}`,
		);
	if ((stat.mode & 0o777) !== 0o700) chmodSync(directory, 0o700);
}

type ProbeOutcome =
	| { readonly kind: "ok"; readonly tokenFile: string; readonly token: string }
	| { readonly kind: "auth" }
	| { readonly kind: "conflict"; readonly reason: string }
	| { readonly kind: "unreachable" };

async function probeToken(
	settings: EnvironmentRuntimeSettings,
	tokenFile: string,
	uid: number,
	deps: EnvironmentRuntimeDeps,
): Promise<ProbeOutcome> {
	const token = readPrivateToken(tokenFile, uid);
	if (!token) return { kind: "unreachable" };
	const controller = new AbortController();
	const timer = setTimeout(
		() => controller.abort(),
		deps.probeTimeoutMs ?? 2500,
	);
	try {
		const response = await (deps.fetch ?? fetch)(
			`${settings.url}/capabilities`,
			{
				redirect: "error",
				signal: controller.signal,
				headers: {
					accept: "application/json",
					authorization: `Bearer ${token}`,
				},
			},
		);
		if (response.status === 401 || response.status === 403)
			return { kind: "auth" };
		if (response.status !== 200)
			return { kind: "conflict", reason: `HTTP ${response.status}` };
		let body: unknown;
		try {
			body = await response.json();
		} catch {
			return { kind: "conflict", reason: "invalid capability response" };
		}
		if (
			!body ||
			typeof body !== "object" ||
			!Array.isArray((body as Record<string, unknown>).actions)
		)
			return { kind: "conflict", reason: "unexpected capability response" };
		return { kind: "ok", tokenFile, token };
	} catch {
		return { kind: "unreachable" };
	} finally {
		clearTimeout(timer);
	}
}

async function probeCandidates(
	settings: EnvironmentRuntimeSettings,
	candidateTokenFiles: readonly string[],
	uid: number,
	deps: EnvironmentRuntimeDeps,
): Promise<ProbeOutcome> {
	let auth = false;
	for (const tokenFile of candidateTokenFiles) {
		const outcome = await probeToken(settings, tokenFile, uid, deps);
		if (outcome.kind === "ok") return outcome;
		if (outcome.kind === "conflict") return outcome;
		if (outcome.kind === "auth") auth = true;
	}
	return auth ? { kind: "auth" } : { kind: "unreachable" };
}

function spawnCompiledServer(input: {
	readonly binary: string;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly env: NodeJS.ProcessEnv;
}): SpawnedServer {
	const logFile = path.join(
		input.cwd,
		`opencode-environment-mcp-${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}.log`,
	);
	let logDescriptor: number | undefined;
	try {
		logDescriptor = openSync(logFile, "w", 0o600);
	} catch {
		logDescriptor = undefined;
	}
	const child = spawn(input.binary, [...input.args], {
		cwd: input.cwd,
		env: input.env,
		detached: true,
		stdio: ["ignore", "ignore", logDescriptor ?? "ignore"],
	});
	if (logDescriptor !== undefined) closeSync(logDescriptor);
	child.unref();
	const readLog = () => {
		try {
			return readFileSync(logFile, "utf8").slice(-4096);
		} catch {
			return "";
		}
	};
	const ready = Promise.withResolvers<{ readonly url?: string }>();
	const exited = Promise.withResolvers<{
		readonly code: number | null;
		readonly signal: string | null;
		readonly stderr: string;
		readonly error?: Error;
	}>();
	let settled = false;
	let exitedSettled = false;
	const finishExit = (value: {
		readonly code: number | null;
		readonly signal: string | null;
		readonly error?: Error;
	}) => {
		if (exitedSettled) return;
		exitedSettled = true;
		if (!settled) {
			settled = true;
			ready.reject(new Error("Environment MCP exited before readiness"));
		}
		exited.resolve({ ...value, stderr: readLog() });
	};
	const reader = setInterval(() => {
		if (settled) {
			clearInterval(reader);
			return;
		}
		const match = /Environment MCP: (http:\/\/127\.0\.0\.1:(\d+)\/mcp)/.exec(
			readLog(),
		);
		if (!match) return;
		settled = true;
		clearInterval(reader);
		ready.resolve({ url: `http://127.0.0.1:${match[2]}` });
	}, 25);
	reader.unref?.();
	child.once("error", (error) => {
		clearInterval(reader);
		finishExit({ code: null, signal: null, error });
	});
	child.once("close", (code, signal) => {
		clearInterval(reader);
		finishExit({ code, signal });
	});
	const cleanupLog = () => {
		try {
			rmSync(logFile, { force: true });
		} catch {
			// Best-effort log cleanup.
		}
	};
	return {
		ready: ready.promise,
		exited: exited.promise,
		detach: () => {
			clearInterval(reader);
			if (exitedSettled) cleanupLog();
			child.unref();
		},
		stop: () => {
			clearInterval(reader);
			if (!exitedSettled) child.kill("SIGTERM");
			cleanupLog();
		},
	};
}

function busyStartupFailure(result: {
	readonly code: number | null;
	readonly signal: string | null;
	readonly stderr: string;
	readonly error?: Error;
}): boolean {
	return (
		!result.error &&
		/(lock|in use|journal|busy|another controller)/i.test(result.stderr)
	);
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function ensureEnvironmentRuntime(
	options?: Readonly<Record<string, unknown>>,
	deps: EnvironmentRuntimeDeps = {},
	env: NodeJS.ProcessEnv = process.env,
): Promise<EnvironmentRuntime> {
	const settings = resolveRuntimeSettings(options, env);
	const uid = deps.uid ?? process.getuid?.() ?? 0;
	const repositories = validateConfiguredRepositories(settings, deps);
	const binary = await resolveRuntimeBinary(settings, deps, env);
	const managed = ensureManagedClient(settings, repositories, uid);

	const existing = await probeCandidates(
		settings,
		managed.candidateTokenFiles,
		uid,
		deps,
	);
	if (existing.kind === "ok") {
		return runtimeResult(settings, binary, existing.tokenFile, false);
	}
	if (existing.kind === "auth")
		throw new EnvironmentRuntimeError(
			"auth-mismatch",
			`Environment MCP is running at ${settings.url} but rejected every configured client token; reconcile clients.json and token files before retrying.`,
		);
	if (existing.kind === "conflict")
		throw new EnvironmentRuntimeError(
			"port-conflict",
			`Environment MCP port ${settings.port} is occupied by an unexpected service (${existing.reason}).`,
		);

	ensurePrivateDirectory(settings.stateDir);
	const canonicalStateDir = realpathSync(settings.stateDir);
	const effectiveSettings: EnvironmentRuntimeSettings =
		canonicalStateDir === settings.stateDir
			? settings
			: { ...settings, stateDir: canonicalStateDir };
	const args = [
		"--serve",
		"--config-dir",
		effectiveSettings.configDir,
		"--state-dir",
		effectiveSettings.stateDir,
		"--clients",
		managed.clientsPath,
		"--port",
		String(effectiveSettings.port),
	];
	if (regularFile(effectiveSettings.providerEnvFile))
		args.push("--provider-env-file", effectiveSettings.providerEnvFile);
	const spawnServer = deps.spawnServer ?? spawnCompiledServer;
	const started = spawnServer({
		binary,
		args,
		cwd: effectiveSettings.stateDir,
		env,
	});
	void started.ready.catch(() => {});
	const startupDeadline = Date.now() + (deps.startupTimeoutMs ?? 15_000);
	const probeInterval = deps.probeIntervalMs ?? 150;
	let exitedResult:
		| {
				readonly code: number | null;
				readonly signal: string | null;
				readonly stderr: string;
				readonly error?: Error;
		  }
		| undefined;
	const exitWatcher = started.exited.then((result) => {
		exitedResult = result;
		return result;
	});
	const exitedFailure = () => {
		if (!exitedResult || busyStartupFailure(exitedResult)) return undefined;
		const code = (exitedResult.error as NodeJS.ErrnoException | undefined)
			?.code;
		const detail = exitedResult.error
			? code
				? ` (${code})`
				: ""
			: exitedResult.signal
				? ` (${exitedResult.signal})`
				: exitedResult.code !== null
					? ` (exit ${exitedResult.code})`
					: "";
		return new EnvironmentRuntimeError(
			"startup-failed",
			`Environment MCP exited before becoming ready${detail}.`,
		);
	};
	try {
		for (;;) {
			const outcome = await probeCandidates(
				effectiveSettings,
				managed.candidateTokenFiles,
				uid,
				deps,
			);
			if (outcome.kind === "ok") {
				return runtimeResult(
					effectiveSettings,
					binary,
					outcome.tokenFile,
					true,
				);
			}
			if (outcome.kind === "auth")
				throw new EnvironmentRuntimeError(
					"auth-mismatch",
					`Environment MCP is running at ${effectiveSettings.url} but rejected every configured client token; reconcile clients.json and token files before retrying.`,
				);
			if (outcome.kind === "conflict")
				throw new EnvironmentRuntimeError(
					"port-conflict",
					`Environment MCP port ${effectiveSettings.port} is occupied by an unexpected service (${outcome.reason}).`,
				);
			await Promise.resolve();
			const failure = exitedFailure();
			if (failure) throw failure;
			const remaining = startupDeadline - Date.now();
			if (remaining <= 0) break;
			if (exitedResult) {
				await delay(Math.min(probeInterval, remaining));
			} else {
				await Promise.race([
					delay(Math.min(probeInterval, remaining)),
					exitWatcher,
				]);
			}
		}
		throw new EnvironmentRuntimeError(
			"startup-failed",
			`Environment MCP did not become ready at ${effectiveSettings.url} before the startup timeout.`,
		);
	} catch (error) {
		started.stop?.();
		throw error;
	} finally {
		started.detach();
	}
}

function runtimeResult(
	settings: EnvironmentRuntimeSettings,
	binary: string,
	tokenFile: string,
	spawned: boolean,
): EnvironmentRuntime {
	return {
		url: settings.url,
		port: settings.port,
		configDir: settings.configDir,
		stateDir: settings.stateDir,
		tokenFile,
		binary,
		server: settings.server,
		spawned,
		mcpCommand: [
			binary,
			"--connect",
			"--url",
			`${settings.url}/mcp`,
			"--token-file",
			tokenFile,
		],
	};
}

export function runtimeDiagnostic(error: unknown): string {
	if (error instanceof EnvironmentRuntimeError) return error.message;
	if (error instanceof Error && error.message) return error.message;
	return "Environment MCP integration unavailable";
}
