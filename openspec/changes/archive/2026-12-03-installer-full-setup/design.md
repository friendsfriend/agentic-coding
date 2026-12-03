# Design: Installer Full Setup

## Context

See `proposal.md` and the `scripts` delta. The current installer is four
commands in `scripts/install.sh`: one frozen install, one build, a stow call,
and a CLI symlink. The remaining steps were performed by hand for this machine:
Environment MCP configuration, private tokens, a systemd user unit, an OpenCode
MCP bridge entry, and three TUI plugin entries. OpenCode 2.4.3 reads MCP servers
from its normal configuration and TUI plugins from `cli.json`; the two files
have different merge rules.

## Goals / Non-Goals

**Goals**

- One `scripts/install.sh` run performs the complete local setup and is safe to
  repeat.
- Existing configuration is preserved unless the installer specifically owns
  the rewritten OpenCode bridge/plugin entry or the recognizable service unit.
- The generated configuration is useful without manual editing: this checkout
  is authorized, package scripts become targets, and the shared service,
  bridge, and TUI plugin point at each other.

**Non-Goals**

- Migrating or updating an existing Environment MCP `config.json` when the
  checkout moves. Existing configuration wins and must be edited by hand.
- Supporting launchd, Windows services, remote HTTP deployment, or OAuth.
- Installing OpenCode, Bun, systemd, Docker, Neovim, or the external `browse`
  MCP server.
- Comment-preserving rewrites of JSONC files.

## Decisions

### Bash orchestration plus a Bun configuration helper

`scripts/install.sh` stays the entry point and owns package installs, build,
stow, and service commands. A helper at
`environment-mcp/scripts/install-config.ts` owns all structured file work:
Environment MCP configuration, token generation, OpenCode JSONC merges, and the
systemd unit.

Rationale: Bash is adequate for running commands but not for parsing and
merging JSONC. Bun already ships with the required runtime, provides
`Bun.JSONC.parse`, and the helper can be type-checked and tested with the
Environment MCP package. Using `jq` would add a dependency and still require a
JSONC parser.

### Bun runtime and package installs

The installer resolves Bun from `$BUN` when set, otherwise from
`command -v bun`, and canonicalizes the result. It requires Bun 1.4 or newer.
Every `bun install` passes `--frozen-lockfile` and
`--registry https://registry.npmjs.org/`, in addition to each package's pinned
`bunfig.toml`, so the public registry is enforced by both the command and the
repository configuration. The resolved Bun path is used in the service unit and
the OpenCode MCP command so both use the same runtime as the installer.

### Generated Environment MCP configuration

The helper treats `config.json`, `environments.json`, `clients.json`, and the
token files independently and creates each only when it is missing:

- `config.json` authorizes the canonical checkout path followed by every
  canonical, existing directory supplied with repeatable `--repository`,
  deduplicated in argument order.
- `environments.json` contains one `agentic-coding` application for the
  checkout. Its targets are read from `environment-mcp/package.json`: for each
  present script among `build`, `test`, `lint`, and `type-check`, create a
  `shell` target that runs `bun run --cwd environment-mcp <script>` from the
  checkout root, with bounded timeouts. `build` and `test` are the defaults.
- `clients.json` registers `opencode-agent` and `opencode-ui` for every
  authorized repository using `tokenFile` references.
- `agent-token` and `client-token` are created from 32 random bytes encoded as
  base64url (43 characters, matching the server's accepted format). The
  configuration directory is mode 0700 and files are mode 0600. Existing token
  contents are never replaced; an existing default token file has its mode
  tightened to 0600.
- The checkout plus additional repositories must not exceed the server's
  64-repository limit; the helper refuses an oversized fresh configuration
  before writing anything.
- The state directory is created with mode 0700.

When `clients.json` already exists, it wins. The helper reads the
`opencode-agent` and `opencode-ui` bindings and resolves their `tokenFile`
paths. Missing token files under the configuration directory are created with
0600; `tokenEnv` bindings are not turned into files. If a binding has no usable
token file, the corresponding existing OpenCode entry is left untouched and the
installer prints a manual-attention warning instead of pointing it at an
unregistered generated credential. Default token files are not minted for an
existing client configuration unless an existing binding references them.

All generated JSON is written atomically through a sibling temporary file and
rename, so a failure cannot leave a truncated configuration.

### OpenCode MCP bridge merge

Candidate files are `opencode.json` and `opencode.jsonc`. The helper selects
the file that already declares `mcp.servers["environment-mcp"]`; if both or
neither do, it selects `opencode.jsonc` because it has the highest precedence.
The selected file is parsed with `Bun.JSONC.parse`; an unparsable file aborts
the installer before any write.

Only the `type`, `command`, `cwd`, and `pool` fields of the
`environment-mcp` entry are managed. Existing `cwd`, `pool`, `environment`, and
unknown fields are preserved. The command is:

```text
<absolute bun> <checkout>/environment-mcp/dist/cli.js --connect \
  --url http://127.0.0.1:38471/mcp \
  --token-file <agent client token file>
```

For fresh client configuration the token file is
`<config dir>/agent-token`. For an existing `clients.json`, the helper uses the
`opencode-agent` binding's `tokenFile`. If that binding only has `tokenEnv`, the
existing bridge entry is preserved and a manual-attention warning is printed;
a missing bridge entry is not invented with a credential the server does not
know.

Unrelated servers, including `browse`, and all unrelated top-level settings are
left untouched. The file is serialized deterministically with two-space
indentation and a trailing newline.

### OpenCode TUI plugin merge

`~/.config/opencode/cli.json` is parsed as JSONC. The helper ensures a
`plugins` array and identifies existing entries by string value or by an
object's `package` field:

- Append the absolute `opencode/plugin/agent-tree` and `opencode/plugin/vim`
  path strings when absent.
- Find the Environment MCP TUI entry by its absolute package path. If it is an
  object, merge only `options.url` (`http://127.0.0.1:38471`) and
  `options.tokenFile` (the `opencode-ui` client's token file), preserving other
  options. If it is a string, replace it with an object carrying the required
  options. If absent, append the object. For an existing `clients.json`, the
  token file comes from the `opencode-ui` binding; a `tokenEnv`-only binding
  leaves the existing entry untouched and produces a manual-attention warning.
- Preserve every unrelated plugin entry, including relative entries such as
  `./herdr-opencode`.

### systemd user unit

The unit lives at `~/.config/systemd/user/environment-mcp.service`. It runs:

```text
<absolute bun> <checkout>/environment-mcp/dist/cli.js --serve \
  --config-dir ~/.config/environment-mcp \
  --state-dir ~/.local/state/environment-mcp \
  --clients ~/.config/environment-mcp/clients.json \
  --port 38471
```

with `WorkingDirectory=<checkout>`, a `PATH` containing the Bun directory, and
`Restart=on-failure`. A first line marker identifies units written by this
installer. An active service is restarted when the unit content changes or when
the installed content has not been recorded as activated; otherwise the
installer leaves the process alone and only ensures it is enabled and running.

An existing unit is replaced only when it carries the marker or its
`ExecStart` actually launches Bun with the checkout's
`environment-mcp/dist/cli.js --serve` command. A substring elsewhere in an
unrelated command does not qualify. Adopted `Environment=` and
`EnvironmentFile=` declarations are copied into the rewritten unit so
environment-sourced client credentials keep working. Before writing, the helper
scans the standard systemd user drop-in directories; any drop-in that assigns
`ExecStart` makes the effective command uncertain, so the installer refuses to
create or replace the unit and asks for manual review. It also refuses when a
`.service` symlink in those unit directories has an immediate target inside a
recognized load root whose unit name is `environment-mcp.service`, even when
that target fragment is in another load root or is itself a link to a file
outside them, because systemd takes the alias's unit name from the first
in-load-root target and alias-specific drop-ins can override the effective
command. A symlink whose immediate target lies outside the load roots is a
linked unit, not an alias, and does not block installation. Otherwise the
installer fails before writing. A recognized unit is copied to a collision-safe
sibling backup first. After writing a changed unit, the installer runs
`systemctl --user daemon-reload` and `systemctl --user enable
environment-mcp.service`, then restarts the unit when it is active so the
running process uses the new checkout and Bun paths. After a successful
activate/start, it records a hash of the installed unit in the state directory.
On a later run, a matching hash permits the non-restarting path; a missing or
different hash means the installed unit was never successfully activated, so an
active service is restarted. An unchanged, recorded unit is enabled if needed
and started only when inactive. On non-Linux systems or when no user systemd
manager is available,
service management is skipped with an explicit message and the remaining setup
succeeds.

### Backups and idempotency

Every managed file is compared against the desired serialized content before
writing. Unchanged files are not rewritten and no backup is created. A changed
OpenCode file or service unit is copied to `<path>.bak` immediately before the
atomic write. If that path already holds different content, the helper uses the
lowest free `<path>.bak.N` instead, so an earlier user backup is never
destroyed. Environment MCP configuration, environments, clients, and token
files are never rewritten, so they never need backups. A second installer run
with the same checkout, Bun, and arguments therefore produces no writes beyond
idempotent service enablement. The activated-unit hash is stored separately in
the state directory and is not a configuration backup.

### Verification strategy

Installer configuration behavior is tested directly by spawning the helper
with a disposable `HOME`, temporary repository directories, and a fake Bun
path. The tests cover fresh generation, repeatable repositories and the
repository limit, target derivation, private tokens and bindings, existing
client credentials, MCP and plugin merges with unrelated settings preserved,
service unit creation/adoption/refusal, environment preservation, drop-in
command overrides, alias refusal, collision-safe backups, and unchanged
reruns. Package installs, builds, and systemd calls stay out of the unit test:
full-install smoke runs use a disposable `HOME` and a fake `systemctl` to
confirm orchestration, including restart recovery when the unit was written but
never recorded as activated. Existing suite gates continue to run the helper's
type-check and lint through the Environment MCP package.

## Risks / Trade-offs

- **Rewriting JSONC files drops comments and formatting.** → Back up the file
  before rewriting and document the behavior. The current OpenCode files have
  no comments of substance.
- **A manually customized but recognizable service unit is rewritten.** →
  Matching requires an actual Bun launch of the Environment MCP serve command;
  service environment declarations are preserved; the previous content is
  always copied to a collision-safe backup; unrelated units, units with
  `ExecStart` drop-ins, and units with aliases are refused.
- **An existing `clients.json` may use credentials the installer cannot map to
  a token file.** → Preserve the existing OpenCode entries and print a
  manual-attention warning rather than pointing them at a credential the
  server does not know. Adopted service environment files remain in the
  rewritten unit.
- **A moved checkout leaves an existing Environment MCP config stale.** → The
  installer preserves existing configuration by contract. It prints a warning
  when the current checkout is not authorized by an existing `config.json`, so
  the user can update it deliberately.
- **Systemd user sessions differ across Linux environments.** → Missing
  systemd support produces a clear skip message rather than a partially
  configured service. The generated unit can be started manually later.
- **Installing with a different Bun path changes the bridge and unit.** → This
  is intentional so both use the runtime that performed the install; the prior
  content is backed up.
- **Token files and configs are only as private as the user's home.** → The
  helper enforces 0700 directories and 0600 files, matching the server's
  private-token checks.

## Migration Plan

1. Run `scripts/install.sh` from the checkout. Existing Environment MCP
   configuration and tokens are kept; an existing recognizable service unit
   and OpenCode bridge/plugin entries are updated in place after backups.
2. Start, enable, and restart are handled after the unit is written: a changed
   unit is reloaded and restarted when active; an unchanged unit is only
   started when inactive.
3. Roll back by restoring the `.bak` files, then running
   `systemctl --user disable --now environment-mcp.service` and
   `systemctl --user daemon-reload`. Generated Environment MCP files can be
   removed manually if they were not present before installation.
4. Files written by this change are confined to this checkout and the user's
   configuration/state directories; there is no database or network migration.
