import { createHash, randomBytes } from "node:crypto";
import {
	chmodSync,
	type Dirent,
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
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
	repositoryBaseToken,
	repositoryReferences,
} from "../src/configuration/repository-reference.ts";

const checkout = realpathSync(join(import.meta.dir, "../.."));
const url = "http://127.0.0.1:38471";
const marker = "# Managed by agentic-coding installer";
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

function existing(path: string) {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return undefined;
	if (!stat.isFile()) throw new Error(`Not a regular file: ${path}`);
	return readFileSync(path, "utf8");
}

function object(value: unknown, label: string): Record<string, unknown> {
	if (typeof value !== "object" || !value || Array.isArray(value))
		throw new Error(`Expected an object: ${label}`);
	return value as Record<string, unknown>;
}

function parse(text: string | undefined, path: string) {
	try {
		return text === undefined ? {} : object(Bun.JSONC.parse(text), path);
	} catch {
		throw new Error(`Invalid configuration: ${path}`);
	}
}

function atomic(path: string, text: string) {
	const temporary = `${path}.${randomBytes(8).toString("hex")}.tmp`;
	writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
	try {
		renameSync(temporary, path);
	} finally {
		rmSync(temporary, { force: true });
	}
}

function update(path: string, before: string | undefined, after: string) {
	if (before === after) return false;
	mkdirSync(dirname(path), { recursive: true });
	if (before !== undefined) {
		for (let index = 0; ; index++) {
			const backup = `${path}.bak${index ? `.${index}` : ""}`;
			try {
				writeFileSync(backup, before, { flag: "wx", mode: 0o600 });
				break;
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
				if (
					!index &&
					lstatSync(backup).isFile() &&
					readFileSync(backup, "utf8") === before
				)
					break;
			}
		}
	}
	atomic(path, after);
	return true;
}

function privateDirectory(path: string) {
	mkdirSync(path, { recursive: true, mode: 0o700 });
	const stat = lstatSync(path);
	if (!stat.isDirectory()) throw new Error(`Not a directory: ${path}`);
	if ((stat.mode & 0o777) !== 0o700) chmodSync(path, 0o700);
}

function argumentsForInstall(args: string[]) {
	let bun: string | undefined;
	const repositories = new Set([checkout]);
	for (let index = 0; index < args.length; index += 2) {
		const option = args[index];
		const value = args[index + 1];
		if (!value || value.startsWith("--"))
			throw new Error(`Missing value for ${option}`);
		if (option === "--bun" && !bun && isAbsolute(value)) bun = value;
		else if (option === "--repository") {
			const path = realpathSync(resolve(value));
			if (!statSync(path).isDirectory())
				throw new Error(`Not a repository directory: ${path}`);
			repositories.add(path);
		} else throw new Error(`Invalid option: ${option}`);
	}
	if (!bun) throw new Error("An absolute --bun path is required");
	return { bun, repositories: [...repositories] };
}

function packageId(entry: unknown) {
	if (typeof entry === "string") return entry;
	if (entry && typeof entry === "object" && "package" in entry)
		return entry.package;
}

// The document is already validated as JSONC. Locate the effective top-level
// plugins array so appending unrelated plugins need not reserialize its entries.
function appendPlugins(text: string, additions: string[]) {
	const tokens = [
		...text.matchAll(
			/"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[{}[\]:,]|[^\s{}[\]:,/"]+/g,
		),
	].filter(([token]) => !token.startsWith("/"));
	let depth = 0;
	let start = -1;
	let end = -1;
	for (const [index, [token]] of tokens.entries()) {
		if (
			depth === 1 &&
			token.startsWith('"') &&
			tokens[index + 1]?.[0] === ":" &&
			JSON.parse(token) === "plugins"
		) {
			start = tokens[index + 2]?.[0] === "[" ? index + 2 : -1;
			end = -1;
		} else if (start >= 0 && end < 0 && depth === 2 && token === "]") {
			end = index;
		}
		if (token === "{" || token === "[") depth++;
		if (token === "}" || token === "]") depth--;
	}
	if (end < 0) throw new Error("Could not locate the OpenCode plugins array");
	const comma = end === start + 1 || tokens[end - 1][0] === "," ? "" : ",";
	const offset = tokens[end].index;
	return `${text.slice(0, offset)}${comma}\n    ${additions.map((id) => JSON.stringify(id)).join(",\n    ")}\n  ${text.slice(offset)}`;
}

function openCode(
	home: string,
	command: string[] | undefined,
	clientToken: string | undefined,
) {
	const dir = join(home, ".config/opencode");
	const candidates = ["opencode.jsonc", "opencode.json"].map((name) => {
		const path = join(dir, name);
		const before = existing(path);
		const config = parse(before, path);
		const mcp = object(config.mcp ?? {}, `${path}: mcp`);
		const servers = object(mcp.servers ?? {}, `${path}: mcp.servers`);
		return { path, before, config, mcp, servers };
	});
	const chosen =
		candidates.find(({ servers }) =>
			Object.hasOwn(servers, "environment-mcp"),
		) ?? candidates[0];
	const ui = join(checkout, "environment-mcp/opencode-plugin");
	const events = join(checkout, "opencode/plugin/events");
	const developerReview = join(checkout, "opencode/plugin/developer-review");
	if (command) {
		const bridge = object(
			chosen.servers["environment-mcp"] ?? {},
			"environment-mcp server",
		);
		chosen.servers["environment-mcp"] = { ...bridge, type: "local", command };
		chosen.mcp.servers = chosen.servers;
		chosen.config.mcp = chosen.mcp;

		const desktopLocal = [
			join(checkout, "opencode/plugin/agent-tree"),
			events,
			join(checkout, "opencode/plugin/vim"),
			developerReview,
			...(clientToken ? [ui] : []),
		];
		const resolveLocalPluginId = (
			entry: unknown,
			managed: readonly string[],
		) => {
			const id = packageId(entry);
			if (
				typeof id === "string" &&
				(isAbsolute(id) || id.startsWith("./") || id.startsWith("../"))
			) {
				const resolved = resolve(dir, id);
				if (managed.includes(resolved)) return resolved;
			}
			return id;
		};
		const existingDesktopPlugins = chosen.config.plugins ?? [];
		if (!Array.isArray(existingDesktopPlugins))
			throw new Error(`Expected a plugins array: ${chosen.path}`);
		const seenDesktop = new Set<string>();
		chosen.config.plugins = existingDesktopPlugins
			.filter((entry) => {
				const id = resolveLocalPluginId(entry, desktopLocal);
				if (typeof id !== "string" || !desktopLocal.includes(id)) return true;
				if (seenDesktop.has(id)) return false;
				seenDesktop.add(id);
				return true;
			})
			.map((entry) => {
				if (!clientToken || resolveLocalPluginId(entry, desktopLocal) !== ui)
					return entry;
				const plugin = typeof entry === "string" ? {} : object(entry, ui);
				return {
					...plugin,
					package: ui,
					options: {
						...object(plugin.options ?? {}, `${ui}: options`),
						url,
						tokenFile: clientToken,
					},
				};
			})
			.concat(
				desktopLocal
					.filter((id) => !seenDesktop.has(id))
					.map((id) =>
						id === ui && clientToken
							? { package: ui, options: { url, tokenFile: clientToken } }
							: id,
					),
			);
	}

	const path = join(dir, "cli.json");
	const before = existing(path);
	const cli = parse(before, path);
	const plugins = cli.plugins ?? [];
	if (!Array.isArray(plugins))
		throw new Error(`Expected a plugins array: ${path}`);
	// Match local path spellings relative to cli.json as OpenCode does. Do
	// not resolve package names or rewrite the retained entry and its options.
	const localPluginId = (entry: unknown) => {
		const id = packageId(entry);
		if (
			typeof id === "string" &&
			(isAbsolute(id) || id.startsWith("./") || id.startsWith("../")) &&
			resolve(dir, id) === events
		)
			return events;
		return id;
	};

	const local = [
		join(checkout, "opencode/plugin/agent-tree"),
		events,
		join(checkout, "opencode/plugin/vim"),
	];
	if (!clientToken) {
		const firstEvents = plugins.findIndex(
			(entry) => localPluginId(entry) === events,
		);
		const merged = plugins.filter(
			(entry, index) =>
				localPluginId(entry) !== events || index === firstEvents,
		);
		const additions = local.filter(
			(id) => !merged.some((entry) => localPluginId(entry) === id),
		);
		const desired =
			merged.length !== plugins.length
				? json({ ...cli, plugins: [...merged, ...additions] })
				: !additions.length
					? before
					: before !== undefined && Array.isArray(cli.plugins)
						? appendPlugins(before, additions)
						: json({ ...cli, plugins: additions });
		return () => {
			if (command) update(chosen.path, chosen.before, json(chosen.config));
			if (desired !== undefined) update(path, before, desired);
		};
	}
	local.push(ui);
	const seen = new Set<string>();
	cli.plugins = plugins
		.filter((entry) => {
			const id = localPluginId(entry);
			if (typeof id !== "string" || !local.includes(id)) return true;
			if (seen.has(id)) return false;
			seen.add(id);
			return true;
		})
		.map((entry) => {
			if (packageId(entry) !== ui) return entry;
			const plugin = typeof entry === "string" ? {} : object(entry, ui);
			return {
				...plugin,
				package: ui,
				options: {
					...object(plugin.options ?? {}, `${ui}: options`),
					url,
					tokenFile: clientToken,
				},
			};
		})
		.concat(
			local
				.filter((id) => !seen.has(id))
				.map((id) =>
					id === ui
						? { package: ui, options: { url, tokenFile: clientToken } }
						: id,
				),
		);
	return () => {
		if (command) update(chosen.path, chosen.before, json(chosen.config));
		update(path, before, json(cli));
	};
}

function unitArgument(value: string) {
	return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("%", "%%")}"`;
}

const unitName = "environment-mcp.service";
const unitPath = (home: string) => join(home, ".config/systemd/user", unitName);
const activationPath = (state: string) => join(state, "activated-unit.sha256");
const hashUnit = (content: string) =>
	createHash("sha256").update(content).digest("hex");

const generatedPath = (bun: string) =>
	`Environment=${unitArgument(`PATH=${dirname(bun)}:/usr/local/bin:/usr/bin:/bin`)}`;

// Read service assignments while retaining physical lines for directives that
// must be copied verbatim. systemd joins continuations across comment lines.
function* serviceAssignments(text: string) {
	let section = "";
	let logical = "";
	let physical: string[] = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (/^[#;]/.test(line)) {
			if (physical.length) physical.push(raw);
			continue;
		}
		physical.push(raw);
		if (raw.endsWith("\\")) {
			logical += `${line.slice(0, -1)} `;
			continue;
		}
		logical = `${logical}${line}`.trim();
		if (/^\[.*\]$/.test(logical)) section = logical;
		const assignment = /^([A-Za-z]+)\s*=\s*(.*)$/.exec(logical);
		if (section === "[Service]" && assignment)
			yield {
				key: assignment[1],
				value: assignment[2],
				raw: physical.join("\n"),
			};
		logical = "";
		physical = [];
	}
}

function canonicalIfPresent(path: string) {
	try {
		return realpathSync(path);
	} catch (error) {
		if (
			["ENOENT", "ENOTDIR", "ELOOP"].includes(
				(error as NodeJS.ErrnoException).code ?? "",
			)
		)
			return undefined;
		throw error;
	}
}

// The first in-root service name determines the alias, even when that
// fragment is itself a link to a file outside the load path.
function aliasesEnvironmentService(
	alias: string,
	loadRootPrefixes: readonly string[],
) {
	const seen = new Set<string>();
	let link = alias;
	while (!seen.has(link)) {
		seen.add(link);
		const target = resolve(dirname(link), readlinkSync(link));
		if (!loadRootPrefixes.some((prefix) => target.startsWith(prefix)))
			return false;
		const name = basename(target);
		if (name.endsWith(".service")) return name === unitName;
		if (!lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
			return false;
		link = target;
	}
	return false;
}

function checkServiceAliases(
	root: string,
	loadRootPrefixes: readonly string[],
) {
	let entries: Dirent[];
	try {
		entries = readdirSync(root, { withFileTypes: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw new Error(
			`Cannot inspect systemd unit aliases in ${root}; review manually.`,
		);
	}
	for (const entry of entries) {
		if (
			entry.name === unitName ||
			!entry.name.endsWith(".service") ||
			!entry.isSymbolicLink()
		)
			continue;
		const alias = join(root, entry.name);
		let matches: boolean;
		try {
			matches = aliasesEnvironmentService(alias, loadRootPrefixes);
		} catch {
			throw new Error(
				`Cannot inspect systemd unit alias ${alias}; review manually.`,
			);
		}
		if (matches)
			throw new Error(
				`Systemd unit alias ${alias} must be reviewed manually before installing ${unitName}.`,
			);
	}
}

function checkServiceOverrides(home: string) {
	const paths = (value: string | undefined, fallback: string) =>
		(value || fallback).split(":").filter(isAbsolute);
	const xdg = (value: string | undefined, fallback: string) =>
		value && isAbsolute(value) ? value : fallback;
	const config = xdg(process.env.XDG_CONFIG_HOME, join(home, ".config"));
	const data = xdg(process.env.XDG_DATA_HOME, join(home, ".local/share"));
	const runtime = xdg(
		process.env.XDG_RUNTIME_DIR,
		`/run/user/${process.getuid?.()}`,
	);
	const roots = new Set([
		join(home, ".config/systemd/user"),
		join(config, "systemd/user"),
		join(config, "systemd/user.control"),
		join(config, "systemd/user.attached"),
		...paths(process.env.XDG_CONFIG_DIRS, "/etc/xdg").map((dir) =>
			join(dir, "systemd/user"),
		),
		join(home, ".local/share/systemd/user"),
		join(data, "systemd/user"),
		...paths(process.env.XDG_DATA_DIRS, "/usr/local/share:/usr/share").map(
			(dir) => join(dir, "systemd/user"),
		),
		...[
			"user",
			"user.control",
			"user.attached",
			"transient",
			"generator.early",
			"generator",
			"generator.late",
		].map((dir) => join(runtime, "systemd", dir)),
		"/etc/systemd/user",
		"/run/systemd/user",
		"/usr/local/lib/systemd/user",
		"/usr/lib/systemd/user",
		"/lib/systemd/user",
		...paths(process.env.SYSTEMD_UNIT_PATH, ""),
	]);
	const loadRootPrefixes = [
		...new Set(
			[...roots].flatMap((root) => {
				const lexical = resolve(root);
				const canonical = canonicalIfPresent(lexical);
				return canonical ? [lexical, canonical] : [lexical];
			}),
		),
	].map((dir) => (dir.endsWith("/") ? dir : `${dir}/`));
	for (const root of roots) {
		checkServiceAliases(root, loadRootPrefixes);
		for (const suffix of [
			`${unitName}.d`,
			"environment-.service.d",
			"service.d",
		]) {
			const dir = join(root, suffix);
			let files: string[];
			try {
				files = readdirSync(dir);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
				throw new Error(
					`Cannot inspect systemd drop-ins in ${dir}; review manually.`,
				);
			}
			for (const name of files.filter((file) => file.endsWith(".conf"))) {
				const path = join(dir, name);
				let text: string;
				try {
					if (realpathSync(path) === "/dev/null") continue;
					if (!statSync(path).isFile()) throw new Error("Not a regular file");
					text = readFileSync(path, "utf8");
				} catch {
					throw new Error(
						`Cannot inspect systemd drop-in ${path}; review manually.`,
					);
				}
				for (const assignment of serviceAssignments(text)) {
					if (assignment.key === "ExecStart")
						throw new Error(
							`Systemd drop-in ${path} assigns ExecStart; review manually before installing ${unitName}.`,
						);
				}
			}
		}
	}
}

// Recognize the simple argv syntax used by the installer and manual units.
function servingBun(
	assignments: Iterable<{ key: string; value: string }>,
	bun: string,
) {
	const starts: string[] = [];
	for (const { key, value } of assignments) {
		if (key !== "ExecStart") continue;
		if (value) starts.push(value);
		else starts.length = 0;
	}
	if (starts.length !== 1) return undefined;
	const argv: string[] = [];
	let rest = starts[0].replace(/^:/, "");
	while (rest) {
		const word =
			/^(?:"((?:[^"\\]|\\["\\])*)"|'([^']*)'|([^\s"'\\;]+))(?=\s|$)/.exec(rest);
		if (!word) return undefined;
		argv.push(
			(word[1]?.replace(/\\(["\\])/g, "$1") ?? word[2] ?? word[3]).replaceAll(
				"%%",
				"%",
			),
		);
		rest = rest.slice(word[0].length).trimStart();
	}
	if (argv[0] === "/usr/bin/env" && argv[1] === "bun") argv.shift();
	return (argv[0] === bun ||
		argv[0] === "bun" ||
		(isAbsolute(argv[0] ?? "") && basename(argv[0]) === "bun")) &&
		isAbsolute(argv[1] ?? "") &&
		argv[1].endsWith("/environment-mcp/dist/cli.js") &&
		argv[2] === "--serve"
		? argv[0]
		: undefined;
}

function service(
	home: string,
	bun: string,
	cli: string,
	config: string,
	state: string,
	usesTokenEnv: boolean,
) {
	if (process.platform !== "linux") return () => "unsupported";
	const path = unitPath(home);
	checkServiceOverrides(home);
	const before = existing(path);
	const assignments =
		before === undefined ? [] : [...serviceAssignments(before)];
	const oldBun = servingBun(assignments, bun);
	if (before !== undefined && !oldBun)
		throw new Error(`Refusing to overwrite an unrelated service unit: ${path}`);
	const environment = assignments.filter(
		({ key }) => key === "Environment" || key === "EnvironmentFile",
	);
	if (oldBun) {
		const previousPath = generatedPath(oldBun);
		const generated = environment.findIndex(({ raw }) => raw === previousPath);
		if (generated >= 0) environment.splice(generated, 1);
	}
	if (usesTokenEnv && !environment.some(({ value }) => value))
		console.warn(
			"Warning: clients.json uses tokenEnv; those credential variables must be available to the systemd user manager.",
		);
	if (/[\r\n]|\s$/.test(checkout) || checkout.endsWith("\\"))
		throw new Error(
			"Checkout path cannot be represented in a systemd WorkingDirectory",
		);
	const command = [
		bun,
		cli,
		"--serve",
		"--config-dir",
		config,
		"--state-dir",
		state,
		"--clients",
		join(config, "clients.json"),
		"--port",
		"38471",
	];
	// The ':' prefix disables systemd environment substitution in ExecStart.
	const desired = `${marker}
[Unit]
Description=Environment MCP shared server

[Service]
WorkingDirectory=${checkout.replaceAll("%", "%%")}
${[generatedPath(bun), ...environment.map(({ raw }) => raw)].join("\n")}
ExecStart=:${command.map(unitArgument).join(" ")}
Restart=on-failure

[Install]
WantedBy=default.target
`;
	const hash = hashUnit(desired);
	const activated = existing(activationPath(state));
	return () => {
		const changed = update(path, before, desired);
		return `${changed ? "changed" : activated === `${hash}\n` ? "unchanged" : "pending"} ${hash}`;
	};
}

function checkRepositoryLimit(config: string, repositories: string[]) {
	if (
		repositories.length > 64 &&
		existing(join(config, "config.json")) === undefined
	)
		throw new Error(
			"Fresh Environment MCP configuration supports at most 64 distinct repositories, including the checkout.",
		);
}

function withinConfig(path: string, config: string) {
	if (!path.startsWith(`${config}/`)) return false;
	for (
		let parent = dirname(path);
		parent !== config;
		parent = dirname(parent)
	) {
		const stat = lstatSync(parent, { throwIfNoEntry: false });
		if (stat && !stat.isDirectory()) return false;
	}
	return true;
}

function install() {
	const { bun, repositories } = argumentsForInstall(process.argv.slice(2));
	const home = homedir();
	const config = join(home, ".config/environment-mcp");
	const state = join(home, ".local/state/environment-mcp");
	const cli = join(checkout, "environment-mcp/dist/cli.js");
	const configPath = join(config, "config.json");
	const previousConfig = existing(configPath);
	const environmentsPath = join(config, "environments.json");
	if (
		(previousConfig === undefined &&
			repositories.some((entry) => entry.includes(repositoryBaseToken))) ||
		(checkout.includes(repositoryBaseToken) &&
			existing(environmentsPath) === undefined)
	)
		throw new Error(
			"A literal repository path containing the repository base token cannot be written to native configuration.",
		);
	checkRepositoryLimit(config, repositories);
	const authorized =
		previousConfig === undefined
			? repositories
			: parse(previousConfig, configPath).repositories;
	if (
		!Array.isArray(authorized) ||
		!authorized.every((entry) => typeof entry === "string")
	)
		throw new Error(`Invalid repositories: ${configPath}`);
	const clientsPath = join(config, "clients.json");
	const previousClients = existing(clientsPath);
	const resolveReference = repositoryReferences(config);
	const resolved = (entry: string, index: number) => {
		const reference = resolveReference(
			entry,
			`config.json repositories[${index}]`,
		);
		if (reference !== undefined) return reference;
		if (!isAbsolute(entry))
			throw new Error(`Invalid repository: ${configPath}`);
		const canonical = realpathSync(entry);
		if (!statSync(canonical).isDirectory())
			throw new Error(`Invalid repository: ${configPath}`);
		return canonical;
	};
	const defaultRepositories =
		previousClients !== undefined
			? []
			: previousConfig === undefined
				? repositories
				: [...new Set(authorized.map(resolved))];
	if (
		previousConfig !== undefined &&
		!(previousClients === undefined
			? defaultRepositories.includes(checkout)
			: authorized.some((entry, index) => {
					try {
						return resolved(entry, index) === checkout;
					} catch {
						return false;
					}
				}))
	)
		console.warn(
			`Warning: ${configPath} does not authorize ${checkout}; update it manually.`,
		);

	const defaults = [
		{
			id: "opencode-agent",
			tokenFile: join(config, "agent-token"),
			repositories: defaultRepositories,
		},
		{
			id: "opencode-ui",
			tokenFile: join(config, "client-token"),
			repositories: defaultRepositories,
		},
	];
	const rawClients =
		previousClients === undefined
			? defaults
			: parse(previousClients, clientsPath).clients;
	if (!Array.isArray(rawClients))
		throw new Error(`Invalid clients: ${clientsPath}`);
	const clients = rawClients;
	const tokens = new Map<string, boolean>();
	function tokenFor(id: string) {
		const bindings = clients.filter(
			(value) => value && typeof value === "object" && value.id === id,
		);
		const binding = bindings.length === 1 ? bindings[0] : undefined;
		const tokenFile: unknown = binding?.tokenFile;
		if (
			binding?.tokenEnv === undefined &&
			typeof tokenFile === "string" &&
			isAbsolute(tokenFile)
		) {
			const path = resolve(tokenFile);
			const inside = path === tokenFile && withinConfig(path, config);
			const stat = lstatSync(tokenFile, { throwIfNoEntry: false });
			const reserved = [
				configPath,
				clientsPath,
				join(config, "environments.json"),
			].includes(path);
			const usable =
				stat?.isFile() &&
				stat.nlink === 1 &&
				stat.uid === process.getuid?.() &&
				(inside || (stat.mode & 0o077) === 0) &&
				stat.size <= 4096 &&
				/^[A-Za-z0-9_-]{32,128}$/.test(readFileSync(tokenFile, "utf8").trim());
			if (!reserved && (usable || (inside && !stat))) {
				if (inside) tokens.set(path, Boolean(stat));
				return tokenFile;
			}
		}
		console.warn(
			`Warning: ${id} requires manual attention (missing usable tokenFile or uses tokenEnv); leaving its OpenCode entry untouched.`,
		);
	}
	const agentToken = tokenFor("opencode-agent");
	const clientToken = tokenFor("opencode-ui");
	const writeOpenCode = openCode(
		home,
		agentToken
			? [
					bun,
					cli,
					"--connect",
					"--url",
					`${url}/mcp`,
					"--token-file",
					agentToken,
				]
			: undefined,
		clientToken,
	);
	const writeService = service(
		home,
		bun,
		cli,
		config,
		state,
		clients.some((binding) => typeof binding?.tokenEnv === "string"),
	);
	const files = [
		[configPath, json({ repositories })],
		[
			environmentsPath,
			json({
				version: 1,
				projects: [
					{
						id: "agentic-coding",
						repository: checkout,
						defaults: {},
						targets: [],
					},
				],
			}),
		],
		[clientsPath, json({ version: 1, clients: defaults })],
	] as const;
	const missing = files.filter(([path]) => existing(path) === undefined);
	privateDirectory(config);
	privateDirectory(state);
	for (const [path, content] of missing) atomic(path, content);
	for (const [path, exists] of tokens) {
		if (!exists) {
			mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
			writeFileSync(path, `${randomBytes(32).toString("base64url")}\n`, {
				flag: "wx",
				mode: 0o600,
			});
		} else if ((statSync(path).mode & 0o777) !== 0o600) chmodSync(path, 0o600);
	}
	writeOpenCode();
	const status = writeService();
	console.error(`Configured OpenCode and Environment MCP (${url})`);
	console.log(status);
}

function recordActivation(hash: string) {
	const home = homedir();
	const content = existing(unitPath(home));
	if (content === undefined || hashUnit(content) !== hash)
		throw new Error(
			"Service unit changed before activation could be recorded; run the installer again.",
		);
	const state = join(home, ".local/state/environment-mcp");
	privateDirectory(state);
	const path = activationPath(state);
	if (existing(path) !== `${hash}\n`) atomic(path, `${hash}\n`);
}

try {
	if (process.argv[2] === "--record-activation")
		recordActivation(process.argv[3]);
	else if (process.argv[2] === "--check-repositories")
		checkRepositoryLimit(
			join(homedir(), ".config/environment-mcp"),
			argumentsForInstall(process.argv.slice(3)).repositories,
		);
	else install();
} catch (error) {
	console.error(
		error instanceof Error ? error.message : "Installer configuration failed",
	);
	process.exitCode = 1;
}
