# Agentic Coding

This repository contains two independent pieces:

- **[Environment MCP](environment-mcp/README.md)** — a standalone Bun environment
  server with repository inspection, build/test/run targets, owned-resource
  cleanup, telemetry, and an OpenCode bridge and UI.
- **[OpenCode configuration](opencode/README.md)** — development agents, optional OpenSpec workflow,
  skills, worktree/session tools, and standalone Agents, Events, and Vim TUI plugins.

The former `agentic-coding` and `agentic-coding-v2` applications, bundled agent
host, and Pi configuration are no longer included or installed.

## Install

Requires [Bun](https://bun.sh/) 1.4 or newer and Git. From this checkout:

```sh
./scripts/install.sh
# Optionally authorize additional existing repository directories on first setup:
./scripts/install.sh --repository /absolute/first --repository /absolute/second
```

Set `BUN` to select a different Bun executable. The installer uses frozen
lockfiles and the public npm registry for Environment MCP and the four local
TUI plugins. It builds the server and UI, links `environment-mcp` into
`~/.local/bin`, and links the OpenCode assets into `~/.config/opencode`.
Keep this checkout in place and keep Bun and `~/.local/bin` on `PATH`.

Fresh setup creates private Environment MCP configuration, state, and separate
agent and UI tokens. It configures the OpenCode 2.4.3 MCP bridge and TUI plugins
on loopback port `38471`. On Linux it writes a systemd user unit and enables and
starts it when a user manager is available. An active service is restarted only
when the unit changes or its installed content has not been recorded as activated. Without a supported user manager, service management is
skipped; see [Environment MCP setup](environment-mcp/README.md#install-build-and-run)
for manual startup.

Existing Environment MCP files and token contents are preserved; `--repository`
does not update an existing allowlist. Changed OpenCode files and compatible
units are backed up to sibling `.bak` files (or numbered backups if needed). JSONC comments and formatting are
not carried over to a rewritten file. The installer does not install OpenCode,
external runtime tools, or the `browse` server or extension; configure browser
automation separately. Existing `browse` settings are left unchanged.

[Events](opencode/plugin/events/README.md) now loads independently of Agents and
shows watches owned only by the open session. To migrate a manual setup that
loaded only agent-tree, add the Events package path to `cli.json` or rerun the
repository installer.

To link only OpenCode assets, without installing or building packages:

```sh
./scripts/stow.sh
```

Linking is repeatable and refuses to overwrite conflicting local files. It
removes broken links pointing into this checkout's OpenCode tree, but leaves
unrelated links and files alone. Dependencies and build output are not linked.
Old application binaries, Pi links, and user data from previous installations
are left untouched; remove those manually if no longer needed.

## Development

Run all remaining package checks (frozen installs, lint, type-check, and complete
test suites), plus disposable-home installer checks:

```sh
./scripts/test-workflow.sh
```

For Environment MCP alone:

```sh
cd environment-mcp
bun install --frozen-lockfile
bun run lint
bun run type-check
bun run test
```

The OpenCode plugin packages at `opencode/plugin/agent-tree`,
`opencode/plugin/events`, and `opencode/plugin/vim` each provide `lint`, `type-check`, and `test` scripts.
`scripts/test-stow.sh` checks asset linking without touching your real home.
`scripts/checkout-fingerprint.sh` reports a review-freshness fingerprint.

The deleted application test suites no longer automatically assert their former
workflow-engine, bundled-host, dashboard, browser, or Pi installation guarantees.
Those applications are unsupported here; any retained external installation must
be reviewed manually. Current checks cover only the remaining packages.
