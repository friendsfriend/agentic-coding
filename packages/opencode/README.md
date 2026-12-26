# `@agentic-coding/opencode`

Single installable OpenCode V2 hybrid plugin package (server + TUI, with experimental GUI) bundling the repository's agents, skills, server tools, TUI surfaces, and a self-contained `environment-mcp` binary delivered via GitHub Releases.

End users running OpenCode do **not** need Bun installed and do **not** need an npm registry publish.

## What is bundled

| Surface                | Entry / export                                            | Contents                                                                                                                                                                                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server plugin          | `.` / `./server` (`dist/server.js`)                       | Embedded agents (`orchestrator`, `reviewer`), embedded skills (`opencode/skills/*`), `review_git`, `create_worktree`/`list_worktrees`/`remove_worktree`/`move_session`/`start_agent`, `developer_review`, `design_review`, `plugin_metrics`, and Environment MCP runtime + dynamic MCP bridge + completion/worktree server integration |
| TUI plugin             | `./tui` (`dist/tui.js`)                                   | `agent-tree`, `events`, `vim`, `environment`, and `developer-review` over shared `src/ui/` primitives                                                                                                                                                                                                                                  |
| Experimental GUI       | `./gui-experimental` (`gui/plugin.toml`)                  | Environment MCP Git/provider/telemetry views, worktree selector, Developer Review inline/sidebar/maximized diff UI, and Design Review preview/elements/feedback UI                                                                                                                                                                     |
| Environment MCP binary | GitHub Release asset (verified by SHA-256) or local build | Self-contained `environment-mcp-{darwin-arm64,darwin-x64,linux-arm64,linux-x64}` binary (no Bun required)                                                                                                                                                                                                                              |

## Package architecture

```
packages/opencode/
├── src/
│   ├── server.ts            # Unified server plugin entry
│   ├── tui.tsx              # Unified TUI plugin entry
│   ├── core/                # Asset embedding, lifecycle, platform & runtime bootstrap
│   ├── ui/                  # Shared TUI components (SidebarSection, SidebarDisclosure,
│   │                        #   SidebarAction, PanelShell, GitTree, NativeDiff,
│   │                        #   EditorChrome, SelectableList, OutputViewer, syntax/theme)
│   └── features/            # Feature modules: agent-tree, design-review, developer-review,
│                            #   environment, events, metrics, review-git, vim, worktree
├── gui/                     # Canonical experimental GUI source
├── scripts/                 # build, dev, install, pack, generate-assets
└── test/                    # Unified test suite (core/, ui/, features/)
```

## Install

### Directly from GitHub (recommended for end users)

Install the prebuilt plugin directly from GitHub with OpenCode's built-in plugin manager (a single entry loads server, TUI, and GUI parts together):

```sh
# Auto-updating latest release:
opencode plugin add 'github:friendsfriend/agentic-coding#plugin'

# Or pin to a specific release tag:
opencode plugin add 'github:friendsfriend/agentic-coding#opencode-v0.3.0'
```

When Environment MCP user configuration (`~/.config/environment-mcp/{config.json,environments.json}`) is present, the plugin downloads the matching `environment-mcp-<os>-<arch>` binary once from the pinned GitHub Release, verifies its SHA-256 checksum against `release-checksums.json`, and caches it under `$XDG_CACHE_HOME/agentic-coding/bin/`.

### Local build & install from this repository (no CI required)

Prerequisites for building from source: Git and [Bun](https://bun.sh/) 1.4+.

```sh
bun run plugin:install
```

`plugin:install` builds the plugin bundles and the self-contained `environment-mcp` binary for your host platform, stages the package into OpenCode's local plugin cache (`$XDG_CACHE_HOME/opencode/npm/@agentic-coding/opencode@<version>/`), updates `opencode.json` and `cli.json`, and performs a one-time migration from legacy repository symlinks and plugin entries.

To restage without rebuilding:

```sh
bun run plugin:install -- --skip-build
```

#### What the one-time migration does

Tracked by `$XDG_STATE_HOME/agentic-coding/migration-v1.json` (runs once; subsequent installs update the staged package idempotently):

- Backs up modified config files (`*.bak`, `*.bak.1`, …) before writing.
- Replaces legacy repo-local plugin paths in `opencode.json` / `cli.json` with `@agentic-coding/opencode@<version>` while preserving unrelated plugins, models, providers, secrets, and user settings.
- Removes the legacy managed static `mcp.servers["environment-mcp"]` stdio bridge (now registered dynamically by the server plugin).
- Removes legacy repo-owned symlinks under `~/.config/opencode/{agent,skills,plugins,plugin}` and `~/.local/bin/environment-mcp` while preserving unrelated user symlinks.
- Removes a legacy installer-managed `environment-mcp.service` systemd user unit if present (leaving a `.bak` backup).
- Never creates or modifies Environment MCP application config (`config.json`, `environments.json`, `.env`).

## Recommended `cli.json`

`cli.json` settings and keybindings remain **user-owned**. This package never wraps or duplicates OpenCode host commands (such as `session.terminal` or `terminal.toggle`); bind host commands directly in `cli.json` alongside plugin-owned commands.

Recommended `~/.config/opencode/cli.json`:

```json
{
	"theme": {
		"name": "catppuccin"
	},
	"diffs": {
		"wrap": "word",
		"fullscreen": true,
		"source": "turn",
		"view": "auto"
	},
	"session": {
		"sidebar": "auto",
		"scrollbar": true,
		"thinking": "hide",
		"image_preview": true,
		"verbosity": "medium"
	},
	"animations": true,
	"tabs": {
		"layout": "vertical",
		"mode": "on",
		"scope": "cwd",
		"indicators": "status"
	},
	"keybinds": {
		"session.terminal": "<leader>shift+t"
	}
}
```

### Plugin-owned command IDs

You can rebind any plugin command in `cli.json` under `keybinds`:

| Command ID                   | Surface                               | Default keybind   |
| ---------------------------- | ------------------------------------- | ----------------- |
| `environment.open`           | Environment MCP TUI                   | `<leader>v`       |
| `environment.gitSession`     | Environment MCP Git session           | `<leader>shift+g` |
| `environment.issuesSession`  | Environment MCP Issues session        | —                 |
| `environment.changesSession` | Environment MCP Changes session       | —                 |
| `agent-tree.focus`           | Agent tree sidebar                    | `ctrl+a`          |
| `agent-tree.expand`          | Agent tree expand/collapse            | —                 |
| `events.refresh`             | Events panel refresh                  | —                 |
| `vim.open`                   | External editor (`$VISUAL`/`$EDITOR`) | —                 |
| `developer-review.open`      | Developer review panel                | —                 |
| `developer-review.refresh`   | Developer review refresh              | —                 |

Host built-in terminal commands (do not duplicate in plugins): `session.terminal` ("New terminal", unbound by default — recommended `"<leader>shift+t"` above), `terminal.toggle` (`<leader>t`), `terminal.select` (`<leader>down`), `terminal.close` (`<leader>up`).

## Environment MCP ownership & configuration

Application configuration is **user-owned** outside the repository under `~/.config/environment-mcp/` (or `$XDG_CONFIG_HOME/environment-mcp/`):

- `config.json` — authorized repositories (`{ "repositories": ["/abs/path/to/repo"] }`)
- `environments.json` — projects, targets, and defaults
- `.env` / `provider.env` — optional provider secrets

The plugin **never creates or modifies** those files. If they are missing, invalid, or authorize zero repositories, the plugin logs a diagnostic warning and skips Environment MCP server/bridge registration while keeping embedded agents, skills, other server tools, and TUI surfaces working.

When valid user config is present, the plugin manages only runtime plumbing:

- Ensures a private `0600` bearer token file (`opencode-plugin-token`) and updates only its own `opencode-plugin` entry in `clients.json` (preserving unrelated clients and top-level fields; refusing malformed `clients.json` or non-private token files without overwriting).
- Reuses an already-running `environment-mcp` server on the configured loopback port if any configured client token is accepted; reports `auth-mismatch` or `port-conflict` without spawning a second server.
- Spawns the compiled `environment-mcp` binary detached into the private state directory when no server is running, and registers the dynamic local MCP bridge via OpenCode's MCP API.

## Plugin options

Pass options by using the object form in `opencode.json`:

```json
{
	"plugins": [
		{
			"package": "github:friendsfriend/agentic-coding#plugin",
			"options": {
				"environmentMcp": true,
				"developerReview": true,
				"designReview": true,
				"metrics": true
			}
		}
	]
}
```

| Option            | Default                                                                            | Description                                                                  |
| ----------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `environmentMcp`  | `true`                                                                             | Set to `false` to disable Environment MCP runtime, bridge, and TUI surface   |
| `developerReview` | `true`                                                                             | Set to `false` to disable the `developer_review` tool and TUI surface        |
| `designReview`    | `true`                                                                             | Set to `false` to disable the `design_review` tool and GUI surface           |
| `metrics`         | `true`                                                                             | Set to `false` to disable local usage tracking and the `plugin_metrics` tool |
| `metricsDir`      | `$XDG_STATE_HOME/agentic-coding/metrics` (`~/.local/state/agentic-coding/metrics`) | Override the local usage metrics directory                                   |
| `configDir`       | `~/.config/environment-mcp`                                                        | Override Environment MCP configuration directory                             |
| `stateDir`        | `~/.local/state/environment-mcp`                                                   | Override Environment MCP runtime state directory                             |
| `port`            | `38471`                                                                            | Loopback port for the Environment MCP server                                 |
| `url`             | `http://127.0.0.1:<port>`                                                          | Loopback base URL                                                            |
| `server`          | `environment-mcp`                                                                  | MCP namespace name                                                           |
| `tokenFile`       | —                                                                                  | Explicit private bearer token file override                                  |
| `binary`          | —                                                                                  | Explicit `environment-mcp` executable path (or set `ENVIRONMENT_MCP_BINARY`) |

## Local usage metrics

The server plugin appends local, privacy-conscious usage records for calls to MCP tools, plugin tools, and skill activations. Records are stored as JSONL at `$XDG_STATE_HOME/agentic-coding/metrics/usage.jsonl` (default `~/.local/state/agentic-coding/metrics/usage.jsonl`; override with `metricsDir`). The directory is created `0700` and the file `0600`.

- Recorded fields: timestamp, kind (`mcp`, `plugin`, or `skill`), tool or skill name, MCP namespace when applicable, completion/error status, duration in milliseconds, agent name, opaque session ID, and the Code Mode flag for tool calls.
- Never recorded: prompts, tool arguments, tool results/outputs, skill instruction text, or credentials.
- Skills are recorded from `session.skill.activated` events. `execute.before`/`execute.after` hooks record successful and failed tool calls; write failures never affect tool execution.
- Set `metrics: false` to disable tracking, the hooks, and the `plugin_metrics` tool.

Ask the agent to use the `plugin_metrics` tool for ranked summaries. It accepts `days` (0 or omitted for all time), `limit` (default 10, max 100 rows per ranking), and `format: "text"` or `"json"`. Reports group MCP tools, plugin tools, and skills with call counts, error counts, average duration, distinct sessions, last-used timestamps, totals, and skipped malformed-line counts. The append-only JSONL is also directly usable for long-term analysis with `jq`, scripts, or spreadsheets.

## Local development, packaging, and GitHub releases

Dependency installs force `https://registry.npmjs.org/` via `.npmrc` and `bunfig.toml`.

```sh
# Build bundles + host platform binary
bun run plugin:build

# Fast local dev loop: rebuild bundles (reusing existing binary) and restage into OpenCode cache
bun run plugin:dev
bun run plugin:dev -- --watch

# Install & run one-time migration on this machine
bun run plugin:install

# Stage release binaries, SHA256SUMS.txt, and prebuilt plugin tree in pack/
bun run plugin:pack
bun run plugin:pack -- --all-targets

# Run package checks
bun run plugin:type-check
bun run plugin:lint
bun run plugin:test
```

To publish a release directly on GitHub (no npm account or `NPM_TOKEN` needed), run the **Release OpenCode Plugin** GitHub Actions workflow (`.github/workflows/release-opencode-plugin.yml`). It builds all 4 platform binaries, verifies the package, updates the `plugin` branch and `opencode-v<version>` tag with the prebuilt plugin tree, and uploads the binaries and `SHA256SUMS.txt` to the GitHub Release.
