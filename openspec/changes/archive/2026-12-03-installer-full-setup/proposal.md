# Proposal: Installer Full Setup

## Why

`scripts/install.sh` only installs one package, builds the server, links a
binary, and stows OpenCode assets. A new machine still requires hand-written
Environment MCP configuration, tokens, a shared service unit, an OpenCode MCP
entry, and TUI plugin entries before the checkout is usable. The installer
should complete that local setup itself while preserving any existing user
configuration.

## What Changes

- Extend `scripts/install.sh` to install frozen dependencies for Environment
  MCP and every locally loaded OpenCode plugin from the public npm registry,
  build Environment MCP, link its CLI, and link OpenCode assets.
- Generate a fresh Environment MCP configuration for this checkout when none
  exists: authorized repositories (with repeatable `--repository` additions),
  an application with `build`/`test`/`lint`/`type-check` targets derived from
  the package scripts, private client tokens, and client bindings.
- Install and start a systemd user service for the shared Environment MCP
  server on loopback port `38471`, reusing a compatible existing unit and
  refusing an unrelated one.
- Merge the OpenCode stdio bridge entry and the agent-tree, vim, and
  Environment MCP TUI plugin entries into the existing OpenCode configuration
  files without replacing unrelated settings.
- Back up configuration files before rewriting them, keep repeated runs
  idempotent, and never replace an existing Environment MCP configuration or
  token.
- Leave browser automation external: the installer does not install or
  configure the `browse` MCP server.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `scripts`: the installation flow now performs the full local Environment MCP
  and OpenCode setup instead of only building and linking assets.

## Impact

- `scripts/install.sh` becomes the supported full local installer.
- New installer configuration helper and tests under `environment-mcp/`.
- `environment-mcp/README.md`, `opencode/README.md`, and the root `README.md`
  install instructions change.
- User files created or merged under `~/.config/environment-mcp`,
  `~/.config/opencode`, `~/.config/systemd/user`, and
  `~/.local/state/environment-mcp`.
- No new runtime dependency: configuration merging uses Bun's built-in JSONC
  parser; systemd is addressed through the existing user manager.
