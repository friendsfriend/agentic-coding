import { expect, test } from "bun:test";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { install } from "../../scripts/install.ts";

const repoRoot = realpathSync(resolve(import.meta.dir, "../../../.."));

function withFixture(
	run: (home: string, env: NodeJS.ProcessEnv) => Promise<void>,
) {
	const home = mkdtempSync(join(tmpdir(), "opencode-install-test-"));
	const env: NodeJS.ProcessEnv = {
		...process.env,
		HOME: home,
		XDG_CONFIG_HOME: join(home, ".config"),
		XDG_CACHE_HOME: join(home, ".cache"),
		XDG_STATE_HOME: join(home, ".local/state"),
	};
	return run(home, env).finally(() => {
		rmSync(home, { recursive: true, force: true });
	});
}

test("fresh install stages package, creates opencode.json & cli.json, and never creates Environment MCP user config", async () => {
	await withFixture(async (home, env) => {
		const result = await install({ skipBuild: true, home, env });
		expect(result.migrated).toBe(true);
		expect(result.serverConfig).toBe(
			join(home, ".config/opencode/opencode.json"),
		);
		expect(result.tuiConfig).toBe(join(home, ".config/opencode/cli.json"));
		expect(existsSync(result.stage)).toBe(true);
		expect(
			existsSync(
				join(
					result.stage,
					"node_modules/@agentic-coding/opencode/dist/server.js",
				),
			),
		).toBe(true);

		const serverConfig = JSON.parse(readFileSync(result.serverConfig, "utf8"));
		const cliConfig = JSON.parse(readFileSync(result.tuiConfig, "utf8"));
		expect(serverConfig.plugins).toEqual([result.packageSpec]);
		expect(cliConfig.plugins).toEqual([result.packageSpec]);

		expect(existsSync(join(home, ".config/environment-mcp/config.json"))).toBe(
			false,
		);
		expect(
			existsSync(join(home, ".config/environment-mcp/environments.json")),
		).toBe(false);
		expect(existsSync(join(home, ".config/environment-mcp/.env"))).toBe(false);

		// Second run is idempotent and does not re-migrate
		const second = await install({ skipBuild: true, home, env });
		expect(second.migrated).toBe(false);
		expect(second.stage).toBe(result.stage);
	});
});

test("one-time migration removes repo-owned legacy entries/symlinks/bridge/unit and preserves user config", async () => {
	await withFixture(async (home, env) => {
		const opencodeDir = join(home, ".config/opencode");
		mkdirSync(join(opencodeDir, "agent"), { recursive: true });
		mkdirSync(join(opencodeDir, "skills"), { recursive: true });
		mkdirSync(join(opencodeDir, "plugins"), { recursive: true });
		mkdirSync(join(opencodeDir, "plugin"), { recursive: true });
		mkdirSync(join(home, ".local/bin"), { recursive: true });
		mkdirSync(join(home, ".config/systemd/user"), { recursive: true });

		// Repo-owned legacy symlinks
		symlinkSync(
			join(repoRoot, "opencode/agent/orchestrator.md"),
			join(opencodeDir, "agent/orchestrator.md"),
		);
		symlinkSync(
			join(repoRoot, "opencode/plugins/review-git.ts"),
			join(opencodeDir, "plugins/review-git.ts"),
		);
		symlinkSync(
			join(repoRoot, "opencode/plugin/openspec-worktree"),
			join(opencodeDir, "plugin/openspec-worktree"),
		);
		symlinkSync(
			join(repoRoot, "environment-mcp/dist/cli.js"),
			join(home, ".local/bin/environment-mcp"),
		);

		// Unrelated user symlink that must be preserved
		const userAgentTarget = join(home, "custom-agent.md");
		writeFileSync(userAgentTarget, "# custom\n");
		symlinkSync(userAgentTarget, join(opencodeDir, "agent/custom-agent.md"));

		// Legacy managed systemd unit
		const unitPath = join(home, ".config/systemd/user/environment-mcp.service");
		writeFileSync(
			unitPath,
			"# Managed by agentic-coding installer\n[Service]\nExecStart=/bin/true\n",
		);

		// Existing opencode.json with legacy plugins, legacy bridge, and unrelated servers/plugins
		const serverPath = join(opencodeDir, "opencode.json");
		writeFileSync(
			serverPath,
			JSON.stringify(
				{
					plugins: [
						"unrelated-plugin",
						join(repoRoot, "opencode/plugin/developer-review"),
						join(repoRoot, "opencode/plugin/design-review"),
						{
							package: join(repoRoot, "environment-mcp/opencode-plugin"),
							options: { url: "http://127.0.0.1:38471" },
						},
					],
					mcp: {
						servers: {
							browse: { type: "local", command: ["browse", "mcp"] },
							"environment-mcp": {
								type: "local",
								command: [
									"/opt/homebrew/bin/bun",
									join(repoRoot, "environment-mcp/dist/cli.js"),
									"--connect",
									"--url",
									"http://127.0.0.1:38471/mcp",
									"--token-file",
									join(home, ".config/environment-mcp/client-token"),
								],
							},
						},
					},
					default_agent: "orchestrator",
				},
				null,
				2,
			),
		);

		// Existing cli.json with legacy TUI plugins and user settings
		const cliPath = join(opencodeDir, "cli.json");
		writeFileSync(
			cliPath,
			JSON.stringify(
				{
					theme: { name: "catppuccin" },
					keybinds: { "session.terminal": "<leader>shift+t" },
					plugins: [
						"custom-tui-plugin",
						join(repoRoot, "opencode/plugin/agent-tree"),
						join(repoRoot, "opencode/plugin/events"),
						join(repoRoot, "opencode/plugin/vim"),
						join(repoRoot, "opencode/plugin/developer-review"),
						{
							package: join(repoRoot, "environment-mcp/opencode-plugin"),
							options: { url: "http://127.0.0.1:38471" },
						},
					],
				},
				null,
				2,
			),
		);

		const result = await install({ skipBuild: true, home, env });
		expect(result.migrated).toBe(true);

		expect(existsSync(join(opencodeDir, "agent/orchestrator.md"))).toBe(false);
		expect(existsSync(join(opencodeDir, "plugins/review-git.ts"))).toBe(false);
		expect(existsSync(join(opencodeDir, "plugin/openspec-worktree"))).toBe(
			false,
		);
		expect(existsSync(join(home, ".local/bin/environment-mcp"))).toBe(false);
		expect(existsSync(unitPath)).toBe(false);
		expect(existsSync(`${unitPath}.bak`)).toBe(true);

		// Unrelated user symlink preserved
		expect(
			lstatSync(join(opencodeDir, "agent/custom-agent.md")).isSymbolicLink(),
		).toBe(true);

		// Configs backed up and updated cleanly
		expect(existsSync(`${serverPath}.bak`)).toBe(true);
		expect(existsSync(`${cliPath}.bak`)).toBe(true);
		const serverAfter = JSON.parse(readFileSync(serverPath, "utf8"));
		expect(serverAfter.plugins).toEqual([
			"unrelated-plugin",
			result.packageSpec,
		]);
		expect(serverAfter.mcp.servers.browse).toEqual({
			type: "local",
			command: ["browse", "mcp"],
		});
		expect(serverAfter.mcp.servers["environment-mcp"]).toBeUndefined();
		expect(serverAfter.default_agent).toBe("orchestrator");

		const cliAfter = JSON.parse(readFileSync(cliPath, "utf8"));
		expect(cliAfter.theme).toEqual({ name: "catppuccin" });
		expect(cliAfter.keybinds).toEqual({
			"session.terminal": "<leader>shift+t",
		});
		expect(cliAfter.plugins).toEqual(["custom-tui-plugin", result.packageSpec]);
	});
});

test("migration removes legacy environment-mcp bridge even when plugins already contains the unified entry", async () => {
	await withFixture(async (home, env) => {
		const opencodeDir = join(home, ".config/opencode");
		mkdirSync(opencodeDir, { recursive: true });
		const serverPath = join(opencodeDir, "opencode.json");
		writeFileSync(
			serverPath,
			JSON.stringify(
				{
					plugins: ["@agentic-coding/opencode@0.1.0"],
					mcp: {
						servers: {
							"environment-mcp": {
								type: "local",
								command: [
									"/opt/homebrew/bin/bun",
									join(repoRoot, "environment-mcp/dist/cli.js"),
									"--connect",
									"--url",
									"http://127.0.0.1:38471/mcp",
									"--token-file",
									join(home, ".config/environment-mcp/client-token"),
								],
							},
						},
					},
				},
				null,
				2,
			),
		);

		const result = await install({ skipBuild: true, home, env });
		expect(result.migrated).toBe(true);
		const after = JSON.parse(readFileSync(serverPath, "utf8"));
		expect(after.mcp.servers["environment-mcp"]).toBeUndefined();
		expect(existsSync(`${serverPath}.bak`)).toBe(true);
	});
});
