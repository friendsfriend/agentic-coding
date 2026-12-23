# Agentic Coding

This repository contains [OpenCode agents, skills, and plugins](opencode/README.md)
and [Environment MCP](environment-mcp/README.md), a standalone server for
working with local development environments.

## Install

### Recommended: unified OpenCode plugin (`@agentic-coding/opencode`)

[`@agentic-coding/opencode`](packages/opencode/README.md) bundles the
repository's agents, skills, server tools, TUI surfaces, and a self-contained
`environment-mcp` binary (no Bun runtime required for end users).

From GitHub (recommended — no Bun or npm publishing required):

```sh
opencode plugin add 'github:friendsfriend/agentic-coding#plugin'
```

To build and install locally from this checkout (requires Git and
[Bun](https://bun.sh/) 1.4+, no CI required):

```sh
bun run plugin:install
```

This builds the server/TUI bundles and host `environment-mcp` binary, stages
the package into OpenCode's plugin cache, updates `opencode.json` and
`cli.json`, and runs a one-time migration from legacy repo symlinks and plugin
paths. See the [plugin package guide](packages/opencode/README.md) for local
development (`bun run plugin:dev`), GitHub release staging (`bun run plugin:pack`),
and recommended `cli.json` settings and keybindings.

> Legacy symlink installer: `./scripts/install.sh` and `./scripts/stow.sh`
> remain in the repository for reference, but `@agentic-coding/opencode` is the
> supported installation path.

## Configure and use

| File | What to configure |
| --- | --- |
| `~/.config/opencode/opencode.json` or `.jsonc` | Default agent, models, plugins (`@agentic-coding/opencode`), and MCP connections. Merge the [reference config](opencode/orchestrator.config.json) to make `orchestrator` the default. |
| `~/.config/opencode/cli.json` | User-owned terminal preferences, keybindings (e.g. `session.terminal` and plugin commands), and TUI plugins (`@agentic-coding/opencode`). See the [recommended `cli.json`](packages/opencode/README.md#recommended-clijson). |
| `~/.config/environment-mcp/config.json` | User-owned list of repositories Environment MCP is allowed to access (never created or modified by the plugin). |
| `~/.config/environment-mcp/environments.json` | User-owned projects, targets, and defaults (never created or modified by the plugin). |

Open OpenCode in your project and select `orchestrator` for normal work.
Native Build and Plan remain available. See the
[OpenCode setup guide](opencode/README.md) and
[Environment MCP configuration guide](environment-mcp/README.md#configuration-v2-structure-reused)
for details.
