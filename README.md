# Agentic Coding

This repository contains two independent pieces:

- **[Environment MCP](environment-mcp/README.md)** — a standalone Bun environment
  server with repository inspection, build/test/run targets, owned-resource
  cleanup, telemetry, and an OpenCode bridge and UI.
- **[OpenCode configuration](opencode/README.md)** — OpenSpec agents, commands,
  skills, worktree/session tools, and standalone agent-tree and Vim TUI plugins.

The former `agentic-coding` and `agentic-coding-v2` applications, bundled agent
host, and Pi configuration are no longer included or installed.

## Install

Requires [Bun](https://bun.sh/) 1.4 or newer and Git. Package installs resolve
from the public npm registry, pinned in each package's `bunfig.toml`. From this
checkout:

```sh
./scripts/install.sh
```

The installer installs Environment MCP dependencies using its frozen lockfile,
builds the server and UI, links `environment-mcp` into `~/.local/bin`, and
symlinks OpenCode assets into `~/.config/opencode`. Add `~/.local/bin` to
`PATH` and keep this checkout in place. Bun must remain on `PATH`.

Installation does not start a server, install OpenCode or external runtime tools,
configure credentials, or change existing environment configuration. See the
[Environment MCP setup](environment-mcp/README.md#install-build-and-run) for
configuration, shared HTTP mode, and the OpenCode bridge. See the
[OpenCode README](opencode/README.md) for workflow entry points, plugin loading,
and nested-verification configuration.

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

The OpenCode plugin packages at `opencode/plugin/agent-tree` and
`opencode/plugin/vim` each provide `lint`, `type-check`, and `test` scripts.
`scripts/test-stow.sh` checks asset linking without touching your real home.
`scripts/checkout-fingerprint.sh` reports a review-freshness fingerprint.

The deleted application test suites no longer automatically assert their former
workflow-engine, bundled-host, dashboard, browser, or Pi installation guarantees.
Those applications are unsupported here; any retained external installation must
be reviewed manually. Current checks cover only the remaining packages.
