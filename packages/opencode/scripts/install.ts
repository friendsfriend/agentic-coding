import { createHash, randomBytes } from "node:crypto";
import {
	chmodSync,
	cpSync,
	type Dirent,
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
} from "node:path";
import { build } from "./build.ts";

const packageRoot = resolve(import.meta.dir, "..");
const repoRoot = realpathSync(resolve(packageRoot, "../.."));
const packageManifest = JSON.parse(
	readFileSync(join(packageRoot, "package.json"), "utf8"),
) as { readonly name: string; readonly version: string };
const packageSpec = `${packageManifest.name}@${packageManifest.version}`;
const packageName = packageManifest.name;

const legacyRelative = [
	"opencode/plugin/agent-tree",
	"opencode/plugin/events",
	"opencode/plugin/vim",
	"opencode/plugin/developer-review",
	"environment-mcp/opencode-plugin",
	"opencode/plugins/agent-prompts.ts",
	"opencode/plugins/review-git.ts",
	"opencode/plugins/intellij-mcp.ts",
	"opencode/plugins/intellij-mcp.py",
	"opencode/plugin/openspec-worktree",
] as const;

const legacyUnitMarker = "# Managed by agentic-coding installer";
const legacyUnitName = "environment-mcp.service";
const legacyBridgeUrl = "http://127.0.0.1:38471/mcp";

type JsonObject = Record<string, unknown>;

class InstallError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InstallError";
	}
}

function json(value: unknown): string {
	return `${JSON.stringify(value, null, 2)}\n`;
}

function object(value: unknown, label: string): JsonObject {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		throw new InstallError(`Expected an object: ${label}`);
	return value as JsonObject;
}

function existing(file: string): string | undefined {
	const stat = lstatSync(file, { throwIfNoEntry: false });
	if (!stat) return undefined;
	if (!stat.isFile()) throw new InstallError(`Not a regular file: ${file}`);
	return readFileSync(file, "utf8");
}

function parseConfig(text: string | undefined, file: string): JsonObject {
	if (text === undefined) return {};
	try {
		return object(Bun.JSONC.parse(text), file);
	} catch (error) {
		if (error instanceof InstallError) throw error;
		throw new InstallError(`Invalid configuration: ${file}`);
	}
}

function atomic(file: string, text: string, mode = 0o600) {
	const temporary = `${file}.${randomBytes(8).toString("hex")}.tmp`;
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(temporary, text, { flag: "wx", mode });
	try {
		renameSync(temporary, file);
	} finally {
		rmSync(temporary, { force: true });
	}
}

function backup(file: string, before: string) {
	for (let index = 0; ; index++) {
		const target = `${file}.bak${index ? `.${index}` : ""}`;
		try {
			writeFileSync(target, before, { flag: "wx", mode: 0o600 });
			return;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			if (
				!index &&
				lstatSync(target).isFile() &&
				readFileSync(target, "utf8") === before
			)
				return;
		}
	}
}

function update(file: string, before: string | undefined, after: string) {
	if (before === after) return false;
	mkdirSync(dirname(file), { recursive: true });
	if (before !== undefined) backup(file, before);
	atomic(file, after);
	return true;
}

function packageId(entry: unknown): string | undefined {
	if (typeof entry === "string") return entry;
	if (entry && typeof entry === "object" && !Array.isArray(entry)) {
		const id = (entry as Record<string, unknown>).package;
		if (typeof id === "string") return id;
	}
	return undefined;
}

function canonicalMaybe(file: string): string {
	const resolved = resolve(file);
	try {
		return realpathSync(resolved);
	} catch {
		return resolved;
	}
}

function isWithin(file: string, parent: string): boolean {
	const rel = relative(parent, file);
	return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function legacyPluginPath(
	entry: unknown,
	configDir: string,
): string | undefined {
	const id = packageId(entry);
	if (!id) return undefined;
	if (!isAbsolute(id) && !id.startsWith("./") && !id.startsWith("../"))
		return undefined;
	const resolved = canonicalMaybe(resolve(configDir, id));
	const match = legacyRelative.find(
		(path) => canonicalMaybe(join(repoRoot, path)) === resolved,
	);
	return match ? resolved : undefined;
}

function isUnifiedPackageId(id: string): boolean {
	return (
		id === packageName || id.startsWith(`${packageName}@`) || id === packageSpec
	);
}

function isUnifiedEntry(entry: unknown): boolean {
	const id = packageId(entry);
	return id !== undefined && isUnifiedPackageId(id);
}

function normalizeUnifiedEntry(entry: unknown): unknown {
	if (typeof entry === "string") return packageSpec;
	const record = object(entry, "plugin entry");
	return { ...record, package: packageSpec };
}

function ensureUnifiedEntry(
	entries: readonly unknown[],
	configDir: string,
	migrate: boolean,
): { entries: unknown[]; changed: boolean } {
	const seen = new Set<string>();
	let changed = false;
	const next: unknown[] = [];
	for (const entry of entries) {
		if (migrate && legacyPluginPath(entry, configDir)) {
			changed = true;
			continue;
		}
		if (isUnifiedEntry(entry)) {
			if (seen.has("unified")) {
				changed = true;
				continue;
			}
			seen.add("unified");
			const normalized = normalizeUnifiedEntry(entry);
			if (JSON.stringify(normalized) !== JSON.stringify(entry)) changed = true;
			next.push(normalized);
			continue;
		}
		next.push(entry);
	}
	if (!seen.has("unified")) {
		next.push(packageSpec);
		changed = true;
	}
	return { entries: next, changed };
}

function commandExecutableBun(value: unknown): boolean {
	return (
		typeof value === "string" && (value === "bun" || basename(value) === "bun")
	);
}

function legacyBridgeCommand(command: unknown): boolean {
	if (
		!Array.isArray(command) ||
		command.length !== 7 ||
		!command.every((item) => typeof item === "string")
	)
		return false;
	const [executable, cli, mode, urlFlag, url, tokenFlag, tokenFile] =
		command as string[];
	if (!commandExecutableBun(executable)) return false;
	if (
		canonicalMaybe(cli as string) !==
		canonicalMaybe(join(repoRoot, "environment-mcp/dist/cli.js"))
	)
		return false;
	if (mode !== "--connect" || urlFlag !== "--url" || url !== legacyBridgeUrl)
		return false;
	return (
		tokenFlag === "--token-file" &&
		typeof tokenFile === "string" &&
		isAbsolute(tokenFile)
	);
}

function removeLegacyBridge(config: JsonObject): boolean {
	const mcp = config.mcp;
	if (mcp === undefined) return false;
	if (typeof mcp !== "object" || mcp === null || Array.isArray(mcp))
		return false;
	const servers = (mcp as Record<string, unknown>).servers;
	if (typeof servers !== "object" || servers === null || Array.isArray(servers))
		return false;
	const serverMap = servers as Record<string, unknown>;
	const bridge = serverMap["environment-mcp"];
	if (typeof bridge !== "object" || bridge === null || Array.isArray(bridge))
		return false;
	if (!legacyBridgeCommand((bridge as Record<string, unknown>).command))
		return false;
	const nextServers = { ...serverMap };
	delete nextServers["environment-mcp"];
	config.mcp = { ...(mcp as Record<string, unknown>), servers: nextServers };
	return true;
}

function configPlans(home: string, env: NodeJS.ProcessEnv) {
	const configDir = join(
		env.XDG_CONFIG_HOME || join(home, ".config"),
		"opencode",
	);
	const existingServerConfigs = ["opencode.json", "opencode.jsonc"].map(
		(name) => join(configDir, name),
	);
	const loaded = existingServerConfigs.map((file) => ({
		file,
		before: existing(file),
	}));
	const parsed = loaded.map(({ file, before }) => ({
		file,
		before,
		config: parseConfig(before, file),
	}));
	const hasEnvironmentBridge = (config: JsonObject) => {
		const mcp = config.mcp;
		if (typeof mcp !== "object" || mcp === null || Array.isArray(mcp))
			return false;
		const servers = (mcp as Record<string, unknown>).servers;
		return (
			typeof servers === "object" &&
			servers !== null &&
			!Array.isArray(servers) &&
			Object.hasOwn(servers, "environment-mcp")
		);
	};
	const chosen =
		parsed.find(({ config }) => hasEnvironmentBridge(config)) ??
		parsed.find(({ before }) => before !== undefined) ??
		parsed[0];
	if (!chosen)
		throw new InstallError(`No OpenCode server config path resolved.`);
	if (
		chosen.config.plugins !== undefined &&
		!Array.isArray(chosen.config.plugins)
	)
		throw new InstallError(`Expected a plugins array: ${chosen.file}`);

	const cliPath = join(configDir, "cli.json");
	const cliBefore = existing(cliPath);
	const cliConfig = parseConfig(cliBefore, cliPath);
	if (cliConfig.plugins !== undefined && !Array.isArray(cliConfig.plugins))
		throw new InstallError(`Expected a plugins array: ${cliPath}`);
	return {
		configDir,
		server: { ...chosen, configDir },
		cli: { file: cliPath, before: cliBefore, config: cliConfig, configDir },
	};
}

function removeEmptyDirectory(directory: string) {
	try {
		if (readdirSync(directory).length === 0)
			rmSync(directory, {
				recursive: false,
				force: false,
			});
	} catch {
		// Missing or non-empty directories are fine.
	}
}

const legacyAssetRoots = [
	"opencode/agent",
	"opencode/skills",
	"opencode/plugins",
	"opencode/plugin/agent-tree",
	"opencode/plugin/events",
	"opencode/plugin/vim",
	"opencode/plugin/developer-review",
	"opencode/plugin/openspec-worktree",
	"environment-mcp/opencode-plugin",
] as const;

const REMOVED_LEGACY_PLUGIN_DIRECTORIES = [
	"agent-tree",
	"events",
	"vim",
	"developer-review",
	"openspec-worktree",
	"environment-mcp",
];

function withinAny(file: string, roots: readonly string[]): boolean {
	return roots.some((root) => isWithin(file, root));
}

function removeLegacySymlinks(configDir: string) {
	const assetRoots = legacyAssetRoots.map((relative) =>
		join(repoRoot, relative),
	);
	const effectiveRoots = assetRoots.flatMap((root) => {
		const canonical = canonicalMaybe(root);
		return canonical === root ? [root] : [root, canonical];
	});
	const removed: string[] = [];
	const visit = (directory: string) => {
		let entries: Dirent[];
		try {
			entries = readdirSync(directory, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (entry.name === "node_modules" || entry.name === ".git") continue;
			const path = join(directory, entry.name);
			if (entry.isSymbolicLink()) {
				let target: string;
				try {
					target = readlinkSync(path);
				} catch {
					continue;
				}
				const resolved = isAbsolute(target)
					? resolve(target)
					: resolve(dirname(path), target);
				const canonical = canonicalMaybe(resolved);
				if (
					!withinAny(resolved, effectiveRoots) &&
					!withinAny(canonical, effectiveRoots)
				)
					continue;
				rmSync(path, { force: true });
				removed.push(path);
			} else if (entry.isDirectory()) {
				if (
					REMOVED_LEGACY_PLUGIN_DIRECTORIES.includes(entry.name) &&
					directory === join(configDir, "plugin")
				) {
					// A copied or materialized legacy plugin directory stays untouched.
					continue;
				}
				visit(path);
			}
		}
	};
	for (const name of ["agent", "skills", "plugins", "plugin"]) {
		const directory = join(configDir, name);
		const stat = lstatSync(directory, { throwIfNoEntry: false });
		if (!stat) continue;
		if (stat.isSymbolicLink()) {
			let target: string;
			try {
				target = readlinkSync(directory);
			} catch {
				continue;
			}
			const resolved = isAbsolute(target)
				? resolve(target)
				: resolve(dirname(directory), target);
			if (
				withinAny(resolved, effectiveRoots) ||
				withinAny(canonicalMaybe(resolved), effectiveRoots)
			) {
				rmSync(directory, { force: true });
				removed.push(directory);
			}
			continue;
		}
		if (stat.isDirectory()) visit(directory);
	}
	for (const path of removed) {
		const parent = dirname(path);
		if (isWithin(parent, configDir)) removeEmptyDirectory(parent);
	}
	for (const name of ["plugins", "plugin"]) {
		const directory = join(configDir, name);
		if (!isWithin(directory, configDir)) continue;
		const stat = lstatSync(directory, { throwIfNoEntry: false });
		if (stat?.isDirectory()) removeEmptyDirectory(directory);
	}
}

function removeLegacyBinaryLink(home: string) {
	const link = join(home, ".local/bin/environment-mcp");
	const stat = lstatSync(link, { throwIfNoEntry: false });
	if (!stat?.isSymbolicLink()) return;
	let target: string;
	try {
		target = readlinkSync(link);
	} catch {
		return;
	}
	const resolved = isAbsolute(target)
		? resolve(target)
		: resolve(dirname(link), target);
	const legacyCli = join(repoRoot, "environment-mcp/dist/cli.js");
	const matches =
		canonicalMaybe(resolved) === canonicalMaybe(legacyCli) ||
		resolved === legacyCli;
	if (!matches) return;
	rmSync(link, { force: true });
}

function removeLegacyUnit(home: string, env: NodeJS.ProcessEnv) {
	const configHome = env.XDG_CONFIG_HOME || join(home, ".config");
	const unit = join(configHome, "systemd/user", legacyUnitName);
	const before = existing(unit);
	if (before === undefined) return;
	if (!before.includes(legacyUnitMarker)) return;
	if (process.platform === "linux") {
		try {
			Bun.spawnSync(
				["systemctl", "--user", "disable", "--now", legacyUnitName],
				{ stdout: "ignore", stderr: "ignore" },
			);
		} catch {
			// The user manager may be unavailable.
		}
	}
	backup(unit, before);
	rmSync(unit, { force: true });
	if (process.platform === "linux") {
		try {
			Bun.spawnSync(["systemctl", "--user", "daemon-reload"], {
				stdout: "ignore",
				stderr: "ignore",
			});
		} catch {
			// Ignore missing user manager.
		}
	}
}

function hashFile(hash: ReturnType<typeof createHash>, file: string) {
	const stat = statSync(file);
	const rel = relative(repoRoot, file);
	hash.update(`${rel}:${stat.size}:${Math.trunc(stat.mtimeMs)}\n`);
	if (rel.includes("/bin/environment-mcp")) return;
	hash.update(readFileSync(file));
}

function hashTree(
	hash: ReturnType<typeof createHash>,
	root: string,
	files: readonly string[],
) {
	for (const file of files) {
		const path = join(root, file);
		const stat = lstatSync(path, { throwIfNoEntry: false });
		if (!stat) continue;
		if (stat.isDirectory()) {
			const walk = (directory: string) => {
				for (const entry of readdirSync(directory, {
					withFileTypes: true,
				}).sort((a, b) => a.name.localeCompare(b.name))) {
					const child = join(directory, entry.name);
					if (entry.isDirectory()) walk(child);
					else if (entry.isFile()) hashFile(hash, child);
				}
			};
			walk(path);
		} else if (stat.isFile()) {
			hashFile(hash, path);
		}
	}
}

function platformInfo() {
	const os = process.platform;
	const cpu = process.arch;
	const target = `${os}-${cpu}`;
	if (
		!["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"].includes(target)
	)
		throw new InstallError(
			`Unsupported platform ${os}-${cpu}; this build supports darwin-arm64, darwin-x64, linux-arm64 and linux-x64.`,
		);
	return {
		target,
		packageName: `${packageName.replace(/\/opencode$/, "")}/environment-mcp-${target}`,
		directory: join(repoRoot, "packages", `environment-mcp-${target}`),
	};
}

function stagingFiles(platformDirectory: string) {
	const hash = createHash("sha256");
	hashTree(hash, packageRoot, [
		"package.json",
		"dist",
		"gui",
		"README.md",
		"LICENSE",
	]);
	hashTree(hash, platformDirectory, [
		"package.json",
		"bin/environment-mcp",
		"README.md",
	]);
	return hash.digest("hex");
}

type InstallState = {
	readonly version: 1;
	readonly digest: string;
	readonly packageSpec: string;
	readonly path: string;
};

function readInstallState(file: string): InstallState | undefined {
	try {
		const value = JSON.parse(
			readFileSync(file, "utf8"),
		) as Partial<InstallState>;
		if (
			value.version === 1 &&
			typeof value.digest === "string" &&
			typeof value.packageSpec === "string" &&
			typeof value.path === "string" &&
			existsSync(value.path)
		)
			return value as InstallState;
	} catch {
		// Missing or stale install state is replaced.
	}
	return undefined;
}

function stagePackage(
	home: string,
	platform: ReturnType<typeof platformInfo>,
	stateRoot: string,
	env: NodeJS.ProcessEnv,
) {
	const binary = join(platform.directory, "bin/environment-mcp");
	if (!existsSync(binary))
		throw new InstallError(
			`Environment MCP binary for ${platform.target} is missing; run plugin:build first.`,
		);
	const digest = stagingFiles(platform.directory);
	const stateFile = join(stateRoot, "install.json");
	const prior = readInstallState(stateFile);
	if (prior?.digest === digest && prior.packageSpec === packageSpec)
		return prior.path;

	const cacheHome = env.XDG_CACHE_HOME || join(home, ".cache");
	const specRoot = join(cacheHome, "opencode/npm", packageSpec);
	mkdirSync(specRoot, { recursive: true, mode: 0o755 });
	let timestamp = Date.now();
	while (existsSync(join(specRoot, String(timestamp)))) timestamp++;
	const temporary = join(specRoot, `.tmp-${timestamp}`);
	const target = join(specRoot, String(timestamp));
	const modules = join(temporary, "node_modules/@agentic-coding");
	const installedPackage = join(modules, "opencode");
	const installedPlatform = join(modules, `environment-mcp-${platform.target}`);
	rmSync(temporary, { recursive: true, force: true });
	try {
		mkdirSync(installedPackage, { recursive: true, mode: 0o755 });
		for (const file of ["package.json", "README.md", "LICENSE"]) {
			const source = join(packageRoot, file);
			if (existsSync(source)) cpSync(source, join(installedPackage, file));
		}
		cpSync(join(packageRoot, "dist"), join(installedPackage, "dist"), {
			recursive: true,
			preserveTimestamps: true,
		});
		const guiSource = join(packageRoot, "gui");
		if (existsSync(guiSource))
			cpSync(guiSource, join(installedPackage, "gui"), {
				recursive: true,
				preserveTimestamps: true,
			});
		mkdirSync(installedPlatform, { recursive: true, mode: 0o755 });
		for (const file of ["package.json", "README.md"]) {
			const source = join(platform.directory, file);
			if (existsSync(source)) cpSync(source, join(installedPlatform, file));
		}
		const installedBin = join(installedPlatform, "bin/environment-mcp");
		mkdirSync(dirname(installedBin), { recursive: true, mode: 0o755 });
		cpSync(binary, installedBin);
		chmodSync(installedBin, 0o755);
		renameSync(temporary, target);
	} catch (error) {
		rmSync(temporary, { recursive: true, force: true });
		throw error;
	}
	for (const entry of readdirSync(specRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === String(timestamp)) continue;
		if (/^\d+$/.test(entry.name) || entry.name.startsWith(".tmp-"))
			rmSync(join(specRoot, entry.name), { recursive: true, force: true });
	}
	mkdirSync(stateRoot, { recursive: true, mode: 0o700 });
	atomic(
		stateFile,
		json({
			version: 1,
			digest,
			packageSpec,
			path: target,
		} satisfies InstallState),
	);
	return target;
}

export type InstallOptions = {
	readonly skipBuild?: boolean;
	readonly home?: string;
	readonly env?: NodeJS.ProcessEnv;
};

export function stageLocalPackage(
	options: { readonly home?: string; readonly env?: NodeJS.ProcessEnv } = {},
) {
	const env = options.env ?? process.env;
	const home = options.home ?? homedir();
	const platform = platformInfo();
	const stateRoot = join(
		env.XDG_STATE_HOME || join(home, ".local/state"),
		"agentic-coding",
	);
	return {
		stage: stagePackage(home, platform, stateRoot, env),
		stateRoot,
		platform: platform.target,
		packageSpec,
		packageName,
	};
}

export async function install(options: InstallOptions = {}) {
	const env = options.env ?? process.env;
	const home = options.home ?? homedir();
	const platform = platformInfo();
	const cfg = configPlans(home, env);
	const stateRoot = join(
		env.XDG_STATE_HOME || join(home, ".local/state"),
		"agentic-coding",
	);
	const migrationMarker = join(stateRoot, "migration-v1.json");
	const migrate = !existsSync(migrationMarker);

	if (!options.skipBuild) await build({ binaries: true });

	const stage = stagePackage(home, platform, stateRoot, env);

	const serverPlugins = Array.isArray(cfg.server.config.plugins)
		? cfg.server.config.plugins
		: [];
	const cliPlugins = Array.isArray(cfg.cli.config.plugins)
		? cfg.cli.config.plugins
		: [];

	const serverNext: JsonObject = { ...cfg.server.config };
	const serverPluginsResult = ensureUnifiedEntry(
		serverPlugins,
		cfg.configDir,
		migrate,
	);
	serverNext.plugins = serverPluginsResult.entries;
	const bridgeMigrated = migrate && removeLegacyBridge(serverNext);
	const serverChanged = serverPluginsResult.changed || bridgeMigrated;

	const cliNext: JsonObject = { ...cfg.cli.config };
	const cliPluginsResult = ensureUnifiedEntry(
		cliPlugins,
		cfg.cli.configDir,
		migrate,
	);
	cliNext.plugins = cliPluginsResult.entries;
	const cliChanged = cliPluginsResult.changed;

	if (migrate) {
		removeLegacySymlinks(cfg.configDir);
		removeLegacyBinaryLink(home);
		removeLegacyUnit(home, env);
	}
	if (serverChanged || migrate || cfg.server.before === undefined) {
		const before =
			cfg.server.before === undefined ? undefined : json(cfg.server.config);
		const after = json(serverNext);
		// When there were no changes and the file already exists, do not rewrite
		// its original formatting.
		if (cfg.server.before === undefined || before !== after)
			update(cfg.server.file, cfg.server.before, after);
	}
	if (cliChanged || migrate || cfg.cli.before === undefined) {
		const before =
			cfg.cli.before === undefined ? undefined : json(cfg.cli.config);
		const after = json(cliNext);
		if (cfg.cli.before === undefined || before !== after)
			update(cfg.cli.file, cfg.cli.before, after);
	}
	mkdirSync(stateRoot, { recursive: true, mode: 0o700 });
	if (migrate) {
		atomic(
			migrationMarker,
			json({
				version: 1,
				migratedAt: new Date().toISOString(),
				packageSpec,
			}),
		);
	}
	return {
		packageSpec,
		stage,
		configDirectory: cfg.configDir,
		serverConfig: cfg.server.file,
		tuiConfig: cfg.cli.file,
		migrated: migrate,
	};
}

if (import.meta.main) {
	try {
		const result = await install({
			skipBuild: process.argv.includes("--skip-build"),
		});
		console.log(
			[
				`Installed ${result.packageSpec}`,
				`Staged plugin: ${result.stage}`,
				`Server config: ${result.serverConfig}`,
				`TUI config: ${result.tuiConfig}`,
				result.migrated
					? "Migrated legacy installation once."
					: "Legacy migration already completed.",
			].join("\n"),
		);
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : "Plugin installation failed.",
		);
		process.exitCode = 1;
	}
}
