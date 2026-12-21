import { expect, test } from "bun:test";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

const checkout = realpathSync(join(import.meta.dir, "../.."));
const helper = join(checkout, "environment-mcp/scripts/install-config.ts");
const fakeBun = "/fake tools/bin/bun";
const ui = join(checkout, "environment-mcp/opencode-plugin");
const tree = join(checkout, "opencode/plugin/agent-tree");
const events = join(checkout, "opencode/plugin/events");
const vim = join(checkout, "opencode/plugin/vim");
const developerReview = join(checkout, "opencode/plugin/developer-review");
const linux = process.platform === "linux";
const read = (file: string) => readFileSync(file, "utf8");
const json = (file: string) => JSON.parse(read(file));

function fixture(run: (home: string) => void) {
	const home = mkdtempSync(join(tmpdir(), "install-config-"));
	try {
		run(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

function install(home: string, ...args: string[]) {
	const result = Bun.spawnSync(
		[process.execPath, helper, "--bun", fakeBun, ...args],
		{ env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" },
	);
	return {
		code: result.exitCode,
		status: result.stdout.toString().trim().split(" ")[0],
		message: result.stderr.toString(),
	};
}

const service = (home: string) =>
	join(home, ".config/systemd/user/environment-mcp.service");

test("missing client bindings use canonical paths from a portable allowlist", () =>
	fixture((home) => {
		const config = join(home, ".config/environment-mcp");
		const repository = join(home, "repo");
		mkdirSync(config, { recursive: true });
		mkdirSync(repository);
		symlinkSync(repository, join(home, "alias"));
		const configPath = join(config, "config.json");
		const allowlist = JSON.stringify({
			repositories: [
				checkout,
				`\${ENVIRONMENT_MCP_BASE_DIR}/alias`,
				repository,
			],
		});
		writeFileSync(configPath, allowlist);
		writeFileSync(join(config, ".env"), `ENVIRONMENT_MCP_BASE_DIR=${home}\n`);
		const result = install(home);
		expect(result.code, result.message).toBe(0);
		expect(read(configPath)).toBe(allowlist);
		expect(json(join(config, "clients.json")).clients).toMatchObject([
			{
				id: "opencode-agent",
				repositories: [checkout, realpathSync(repository)],
			},
			{ id: "opencode-ui", repositories: [checkout, realpathSync(repository)] },
		]);
	}));

test("fresh installation refuses a literal repository name that would become a stored expression", () =>
	fixture((home) => {
		const repository = join(home, `\${ENVIRONMENT_MCP_BASE_DIR}`);
		mkdirSync(repository);
		const result = install(home, "--repository", repository);
		expect(result.code).toBe(1);
		expect(result.message).toContain("literal repository path");
		expect(existsSync(join(home, ".config/environment-mcp"))).toBe(false);
	}));

test("fresh installation registers the checkout without targets and creates private credentials and idempotent integration files", () =>
	fixture((home) => {
		const config = join(home, ".config/environment-mcp");
		const code = join(home, ".config/opencode");
		const extra =
			mkdirSync(join(home, "extra"), { recursive: true }) ??
			join(home, "extra");
		const another = join(home, "another");
		mkdirSync(another);
		const args = [
			"--repository",
			extra,
			"--repository",
			`${extra}/.`,
			"--repository",
			another,
		];
		const result = install(home, ...args);
		expect(result.code).toBe(0);
		expect(result.status).toBe(linux ? "changed" : "unsupported");
		const repositories = [checkout, realpathSync(extra), realpathSync(another)];
		expect(json(join(config, "config.json")).repositories).toEqual(
			repositories,
		);
		expect(json(join(config, "environments.json"))).toEqual({
			version: 1,
			projects: [
				{
					id: "agentic-coding",
					repository: checkout,
					defaults: {},
					targets: [],
				},
			],
		});
		const agent = join(config, "agent-token");
		const client = join(config, "client-token");
		expect(read(agent).trim()).toMatch(/^[a-zA-Z0-9_-]{43}$/);
		expect(read(client).trim()).toMatch(/^[a-zA-Z0-9_-]{43}$/);
		expect(read(agent)).not.toBe(read(client));
		expect(json(join(config, "clients.json")).clients).toEqual([
			{ id: "opencode-agent", tokenFile: agent, repositories },
			{ id: "opencode-ui", tokenFile: client, repositories },
		]);
		for (const path of [config, join(home, ".local/state/environment-mcp")])
			expect(statSync(path).mode & 0o777).toBe(0o700);
		for (const path of [
			agent,
			client,
			...["config", "clients", "environments"].map((name) =>
				join(config, `${name}.json`),
			),
		])
			expect(statSync(path).mode & 0o777).toBe(0o600);
		const bridge = join(code, "opencode.jsonc");
		const tui = join(code, "cli.json");
		expect(json(bridge).mcp.servers["environment-mcp"]).toEqual({
			type: "local",
			command: [
				fakeBun,
				join(checkout, "environment-mcp/dist/cli.js"),
				"--connect",
				"--url",
				"http://127.0.0.1:38471/mcp",
				"--token-file",
				agent,
			],
		});
		expect(json(bridge).plugins).toEqual([
			tree,
			events,
			vim,
			developerReview,
			{
				package: ui,
				options: { url: "http://127.0.0.1:38471", tokenFile: client },
			},
		]);
		expect(json(tui).plugins).toEqual([
			tree,
			events,
			vim,
			{
				package: ui,
				options: { url: "http://127.0.0.1:38471", tokenFile: client },
			},
		]);
		if (linux) expect(read(service(home))).toContain('"--port" "38471"');
		else expect(existsSync(service(home))).toBe(false);
		const paths = [bridge, tui, ...(linux ? [service(home)] : [])];
		const inodes = paths.map((path) => statSync(path).ino);
		expect(install(home, ...args)).toMatchObject({
			code: 0,
			status: linux ? "pending" : "unsupported",
		});
		expect(paths.map((path) => statSync(path).ino)).toEqual(inodes);
		for (const path of paths) expect(existsSync(`${path}.bak`)).toBe(false);
	}));

test("adopts existing entries and backs up only changed OpenCode and compatible service files", () =>
	fixture((home) => {
		const code = join(home, ".config/opencode");
		const config = join(home, ".config/environment-mcp");
		mkdirSync(code, { recursive: true });
		mkdirSync(config);
		const old = new Map([
			[join(config, "config.json"), JSON.stringify({ repositories: [home] })],
			[
				join(config, "environments.json"),
				`{"version":1,"projects":[{"id":"agentic-coding","repository":${JSON.stringify(checkout)},"defaults":{"build":"build"},"targets":[{"id":"build","action":"build","runtime":"shell","command":"bun run --cwd environment-mcp build","timeoutMs":300000}]}]}\n`,
			],
			[
				join(config, "clients.json"),
				JSON.stringify({
					version: 1,
					clients: [
						{
							id: "opencode-agent",
							tokenFile: join(config, "custom-agent"),
							repositories: [home],
						},
						{
							id: "opencode-ui",
							tokenFile: join(config, "custom-ui"),
							repositories: [home],
						},
					],
				}),
			],
			[join(config, "custom-agent"), `${"a".repeat(43)}\n`],
		]);
		for (const [path, content] of old) writeFileSync(path, content);
		chmodSync(join(config, "custom-agent"), 0o644);
		const bridge = join(code, "opencode.json");
		const other = join(code, "opencode.jsonc");
		const tui = join(code, "cli.json");
		const browse = { type: "local", command: ["browse"], enabled: false };
		const existingEvents = {
			package: `./${relative(code, events)}`,
			options: { custom: true },
		};
		const mcp = {
			servers: {
				browse,
				"environment-mcp": {
					type: "local",
					command: ["old"],
					cwd: "/old",
					pool: 2,
					custom: true,
				},
			},
		};
		const rewrites = new Map([
			[
				bridge,
				`// keep in backup\n${JSON.stringify({ mcp, theme: "example" })}\n`,
			],
			[
				tui,
				JSON.stringify({
					plugins: [
						"./herdr-opencode",
						tree,
						existingEvents,
						`${events}/`,
						{ package: ui, options: { url: "old", custom: true } },
					],
				}),
			],
		]);
		if (linux) {
			mkdirSync(join(home, ".config/systemd/user"), { recursive: true });
			rewrites.set(
				service(home),
				"[Service]\nExecStart=/bin/bun /previous/environment-mcp/dist/cli.js --serve --port 1234\n",
			);
		}
		writeFileSync(other, "{ /* untouched */ }\n");
		for (const [path, content] of rewrites) writeFileSync(path, content);
		const result = install(home, "--repository", checkout);
		expect(result.code).toBe(0);
		expect(result.message).toContain("does not authorize");
		for (const [path, content] of old) expect(read(path)).toBe(content);
		for (const [path, content] of rewrites)
			expect(read(`${path}.bak`)).toBe(content);
		expect(statSync(join(config, "custom-agent")).mode & 0o777).toBe(0o600);
		expect(read(join(config, "custom-ui")).trim()).toMatch(
			/^[a-zA-Z0-9_-]{43}$/,
		);
		expect(existsSync(join(config, "agent-token"))).toBe(false);
		expect(existsSync(join(config, "client-token"))).toBe(false);
		expect(read(other)).toBe("{ /* untouched */ }\n");
		expect(json(bridge)).toMatchObject({
			theme: "example",
			mcp: {
				servers: {
					browse,
					"environment-mcp": {
						cwd: "/old",
						pool: 2,
						custom: true,
						command: [
							fakeBun,
							join(checkout, "environment-mcp/dist/cli.js"),
							"--connect",
							"--url",
							"http://127.0.0.1:38471/mcp",
							"--token-file",
							join(config, "custom-agent"),
						],
					},
				},
			},
		});
		expect(json(tui).plugins).toEqual([
			"./herdr-opencode",
			tree,
			existingEvents,
			{
				package: ui,
				options: {
					url: "http://127.0.0.1:38471",
					custom: true,
					tokenFile: join(config, "custom-ui"),
				},
			},
			vim,
		]);
		if (linux) {
			const unit = service(home);
			const withoutMarker = read(unit).replace(/^.*\n/, "");
			writeFileSync(unit, withoutMarker);
			expect(install(home)).toMatchObject({ code: 0, status: "changed" });
			expect(read(`${unit}.bak.1`)).toBe(withoutMarker);
		}

		const installed = read(tui);
		expect(install(home).code).toBe(0);
		expect(read(tui)).toBe(installed);
		for (const [path, content] of rewrites)
			expect(read(`${path}.bak`)).toBe(content);
	}));

test("unrecognized service and invalid OpenCode configuration refuse before config writes", () =>
	fixture((home) => {
		const code = join(home, ".config/opencode");
		mkdirSync(code, { recursive: true });
		const path = join(code, "opencode.jsonc");
		writeFileSync(path, "{ invalid");
		expect(install(home)).toMatchObject({
			code: 1,
			message: expect.stringContaining("Invalid configuration"),
		});
		expect(read(path)).toBe("{ invalid");
		expect(existsSync(join(home, ".config/environment-mcp"))).toBe(false);
		if (!linux) return;
		writeFileSync(path, "{}\n");
		mkdirSync(join(home, ".config/systemd/user"), { recursive: true });
		const unrelated =
			"[Service]\nExecStart=/usr/bin/echo /repo/environment-mcp/dist/cli.js --serve\n";
		writeFileSync(service(home), unrelated);
		expect(install(home)).toMatchObject({
			code: 1,
			message: expect.stringContaining("unrelated service"),
		});
		expect(read(service(home))).toBe(unrelated);
		expect(existsSync(`${service(home)}.bak`)).toBe(false);
		expect(existsSync(join(home, ".config/environment-mcp"))).toBe(false);
	}));

test("environment credentials leave their OpenCode entries and token files untouched", () =>
	fixture((home) => {
		const config = join(home, ".config/environment-mcp");
		const code = join(home, ".config/opencode");
		mkdirSync(config, { recursive: true });
		mkdirSync(code, { recursive: true });
		const clients = join(config, "clients.json");
		writeFileSync(
			clients,
			JSON.stringify({
				version: 1,
				clients: [
					{
						id: "opencode-agent",
						tokenEnv: "AGENT_KEY",
						repositories: [checkout],
					},
					{ id: "opencode-ui", tokenEnv: "UI_KEY", repositories: [checkout] },
				],
			}),
		);
		const bridge = join(code, "opencode.json");
		const tui = join(code, "cli.json");
		const existingEvents = { package: `${events}/`, options: { custom: true } };
		const entries = [
			[
				bridge,
				`// keep this line\n${JSON.stringify({ mcp: { servers: { "environment-mcp": { type: "local", command: ["old", "--token-env", "AGENT_KEY"] } } } })}\n`,
			],
			[
				tui,
				`// keep this line too\n${JSON.stringify({ plugins: [tree, existingEvents, vim, { package: ui, options: { url: "custom" } }] })}\n`,
			],
		];
		for (const [file, text] of entries) writeFileSync(file, text);
		const declarations = [
			'Environment="PUBLIC_SETTING=example" \\',
			"# a comment inside the continuation",
			'  "SECOND_SETTING=example"',
			`EnvironmentFile=${home}/credentials.env`,
		].join("\n");
		if (linux) {
			mkdirSync(dirname(service(home)), { recursive: true });
			writeFileSync(
				join(home, "credentials.env"),
				`AGENT_KEY=${"a".repeat(43)}\nUI_KEY=${"b".repeat(43)}\n`,
				{ mode: 0o600 },
			);
			writeFileSync(
				service(home),
				`[Service]\nExecStart=/bin/bun /previous/environment-mcp/dist/cli.js --serve\n${declarations}\n`,
			);
		}

		const result = install(home);
		expect(result.code).toBe(0);
		for (const id of ["opencode-agent", "opencode-ui"])
			expect(result.message).toContain(`${id} requires manual attention`);
		for (const [file, text] of entries) expect(read(file)).toBe(text);
		if (linux) {
			const unit = service(home);
			expect(read(unit)).toContain(declarations);
			expect(result.message).not.toContain("systemd user manager");
			const adopted = read(unit);
			expect(install(home).code).toBe(0);
			expect(read(unit)).toBe(adopted);
		}

		for (const name of ["agent-token", "client-token"])
			expect(existsSync(join(config, name))).toBe(false);
		const preserved = `{ "package": ${JSON.stringify(ui)}, /* keep this */ "options": {"url":"custom"} }`;
		writeFileSync(
			tui,
			`{ "nested": { "plugins": [] }, "plugins": [${preserved}, ${JSON.stringify(existingEvents)},] }\n`,
		);
		expect(install(home).code).toBe(0);
		expect(read(tui)).toContain(preserved);
		expect(Bun.JSONC.parse(read(tui))).toEqual({
			nested: { plugins: [] },
			plugins: [
				{ package: ui, options: { url: "custom" } },
				existingEvents,
				tree,
				vim,
			],
		});
		const merged = Bun.JSONC.parse(read(tui)) as { plugins: unknown[] };
		writeFileSync(
			tui,
			JSON.stringify({
				...merged,
				plugins: [...merged.plugins, { package: events }],
			}),
		);
		expect(install(home).code).toBe(0);
		expect(json(tui)).toEqual(merged);
		const installed = read(tui);
		expect(install(home).code).toBe(0);
		expect(read(tui)).toBe(installed);

		rmSync(bridge);
		rmSync(tui);
		if (linux) rmSync(service(home));
		const fresh = install(home);
		expect(fresh.code).toBe(0);
		if (linux)
			expect(fresh.message).toContain(
				"credential variables must be available to the systemd user manager",
			);
		expect(existsSync(join(code, "opencode.jsonc"))).toBe(false);
		expect(json(tui).plugins).toEqual([tree, events, vim]);
	}));

test("backup collisions keep previous backups and reuse an identical primary backup", () =>
	fixture((home) => {
		const code = join(home, ".config/opencode");
		mkdirSync(code, { recursive: true });
		const bridge = join(code, "opencode.jsonc");
		const tui = join(code, "cli.json");
		writeFileSync(bridge, "{}\n");
		writeFileSync(`${bridge}.bak`, "older backup\n");
		writeFileSync(`${bridge}.bak.1`, "another older backup\n");
		writeFileSync(tui, "{}\n");
		writeFileSync(`${tui}.bak`, "{}\n");
		expect(install(home).code).toBe(0);
		expect(read(`${bridge}.bak`)).toBe("older backup\n");
		expect(read(`${bridge}.bak.1`)).toBe("another older backup\n");
		expect(read(`${bridge}.bak.2`)).toBe("{}\n");
		expect(read(`${tui}.bak`)).toBe("{}\n");
		expect(existsSync(`${tui}.bak.1`)).toBe(false);
	}));

test("fresh configuration rejects more than 64 distinct repositories before writing", () =>
	fixture((home) => {
		const args = Array.from({ length: 64 }, (_, index) => {
			const repo = join(home, String(index));
			mkdirSync(repo);
			return ["--repository", repo];
		}).flat();
		expect(install(home, ...args)).toMatchObject({
			code: 1,
			message: expect.stringContaining("at most 64 distinct repositories"),
		});
		expect(existsSync(join(home, ".config"))).toBe(false);
		expect(existsSync(join(home, ".local"))).toBe(false);
		expect(install(home, ...args.slice(2)).code).toBe(0);
	}));

test("ExecStart drop-ins refuse both adoption and fresh creation without writing files", () => {
	if (!linux) return;
	fixture((home) => {
		const unit = service(home);
		const unitText =
			"[Service]\nExecStart=/bin/bun /previous/environment-mcp/dist/cli.js --serve\n";
		const dropIn = join(`${unit}.d`, "override.conf");
		const code = join(home, ".config/opencode/opencode.jsonc");
		mkdirSync(dirname(dropIn), { recursive: true });
		mkdirSync(dirname(code), { recursive: true });
		writeFileSync(unit, unitText);
		writeFileSync(code, "{ /* retained */ }\n");
		writeFileSync(dropIn, "[Service]\nExecStart=/bin/true\n");
		function expectRefused() {
			expect(install(home)).toMatchObject({
				code: 1,
				message: expect.stringContaining("assigns ExecStart; review manually"),
			});
			expect(read(code)).toBe("{ /* retained */ }\n");
			expect(existsSync(`${unit}.bak`)).toBe(false);
			expect(existsSync(join(home, ".config/environment-mcp"))).toBe(false);
			expect(existsSync(join(home, ".local"))).toBe(false);
		}
		expectRefused();
		expect(read(unit)).toBe(unitText);
		rmSync(unit);
		writeFileSync(dropIn, "[Service]\nExecStart=\n");
		expectRefused();
		expect(existsSync(unit)).toBe(false);
		writeFileSync(
			dropIn,
			"[Service]\n# ExecStart=/bin/true\nEnvironment=PUBLIC_SETTING=example\n",
		);
		expect(install(home).code).toBe(0);
		expect(existsSync(unit)).toBe(true);
	});
});

test("service unit aliases refuse adoption and fresh creation before config writes", () => {
	if (!linux) return;
	fixture((home) => {
		const unit = service(home);
		const root = dirname(unit);
		const alias = join(root, "env-bridge.service");
		const unitText =
			"[Service]\nExecStart=/bin/bun /previous/environment-mcp/dist/cli.js --serve\n";
		const code = join(home, ".config/opencode/opencode.jsonc");
		mkdirSync(root, { recursive: true });
		mkdirSync(dirname(code), { recursive: true });
		writeFileSync(code, "{ /* retained */ }\n");
		symlinkSync("environment-mcp.service", alias);
		function expectRefused(target: string) {
			expect(install(home)).toMatchObject({
				code: 1,
				message: expect.stringContaining(
					`alias ${alias} must be reviewed manually`,
				),
			});
			expect(readlinkSync(alias)).toBe(target);
			expect(read(code)).toBe("{ /* retained */ }\n");
			expect(existsSync(`${unit}.bak`)).toBe(false);
			expect(existsSync(join(home, ".config/environment-mcp"))).toBe(false);
		}
		expectRefused("environment-mcp.service");
		expect(existsSync(unit)).toBe(false);
		rmSync(alias);
		const otherFragment = join(
			home,
			".local/share/systemd/user/environment-mcp.service",
		);
		mkdirSync(dirname(otherFragment), { recursive: true });
		symlinkSync(otherFragment, alias);
		expectRefused(otherFragment);
		expect(existsSync(unit)).toBe(false);
		writeFileSync(otherFragment, unitText);
		expectRefused(otherFragment);
		expect(existsSync(unit)).toBe(false);
		expect(read(otherFragment)).toBe(unitText);
		writeFileSync(unit, unitText);
		rmSync(alias);
		symlinkSync("environment-mcp.service", join(root, "unit-target"));
		symlinkSync("unit-target", alias);
		expectRefused("unit-target");
		expect(read(unit)).toBe(unitText);
	});
});

test("same-name linked unit outside the load roots does not block installation", () => {
	if (!linux) return;
	fixture((home) => {
		const unit = service(home);
		const external = join(home, "preview/environment-mcp.service");
		const preview = join(dirname(unit), "env-preview.service");
		const externalText = "[Service]\nExecStart=/bin/true\n";
		mkdirSync(dirname(unit), { recursive: true });
		mkdirSync(dirname(external), { recursive: true });
		writeFileSync(external, externalText);
		symlinkSync(external, preview);
		expect(install(home)).toMatchObject({ code: 0, status: "changed" });
		expect(read(unit)).toContain('"--serve"');
		expect(
			json(join(home, ".config/environment-mcp/config.json")).repositories,
		).toEqual([checkout]);
		expect(readlinkSync(preview)).toBe(external);
		expect(read(external)).toBe(externalText);
	});
});

test("an in-root alias names Environment MCP even when that fragment links outside", () => {
	if (!linux) return;
	fixture((home) => {
		const unit = service(home);
		const external = join(home, "preview/environment-mcp.service");
		const indirect = join(dirname(unit), "indirect-preview.service");
		const linkedFragment = join(
			home,
			".local/share/systemd/user/environment-mcp.service",
		);
		const externalText = "[Service]\nExecStart=/bin/true\n";
		mkdirSync(dirname(unit), { recursive: true });
		mkdirSync(dirname(external), { recursive: true });
		mkdirSync(dirname(linkedFragment), { recursive: true });
		writeFileSync(external, externalText);
		symlinkSync(external, linkedFragment);
		symlinkSync(linkedFragment, indirect);
		expect(install(home)).toMatchObject({
			code: 1,
			message: expect.stringContaining(
				`alias ${indirect} must be reviewed manually`,
			),
		});
		expect(existsSync(join(home, ".config/environment-mcp"))).toBe(false);
		expect(existsSync(join(home, ".config/opencode"))).toBe(false);
		expect(existsSync(unit)).toBe(false);
		expect(existsSync(`${unit}.bak`)).toBe(false);
		expect(readlinkSync(indirect)).toBe(linkedFragment);
		expect(readlinkSync(linkedFragment)).toBe(external);
		expect(read(external)).toBe(externalText);
	});
});
