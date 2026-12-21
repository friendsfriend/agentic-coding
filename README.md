# Agentic Coding

This repository contains [OpenCode agents, skills, and plugins](opencode/README.md)
and [Environment MCP](environment-mcp/README.md), a standalone server for
working with local development environments.

## Install

Install Git, [Bun](https://bun.sh/) 1.4+, and OpenCode V2 (2.5+). From this checkout:

```sh
./scripts/install.sh
```

Add `--repository /path/to/repo` for each additional repository to authorize on
first install. Keep the checkout in place: the installer symlinks assets from it.
On Linux with a systemd user manager, the installer manages `environment-mcp.service`;
on macOS or systems without systemd, it prints the manual `environment-mcp --serve`
command to run instead. For OpenCode assets only, run `./scripts/stow.sh`. See
[manual server startup](environment-mcp/README.md#install-build-and-run) for details.

## Configure and use

| File | What to configure |
| --- | --- |
| `~/.config/opencode/opencode.json` or `.jsonc` | Default agent, models, and MCP connections. Merge the [reference config](opencode/orchestrator.config.json) to make `orchestrator` the default. |
| `~/.config/opencode/cli.json` | Terminal preferences and TUI plugins. The full installer adds the shipped plugins. |
| `~/.config/environment-mcp/config.json` | Repositories Environment MCP is allowed to access. |
| `~/.config/environment-mcp/environments.json` | Projects, targets, and defaults. A fresh install has no targets; configure them before running anything. |

Open OpenCode in your project and select `orchestrator` for normal work.
Native Build and Plan remain available. See the
[OpenCode setup guide](opencode/README.md) and
[Environment MCP configuration guide](environment-mcp/README.md#configuration-v2-structure-reused)
for details.
