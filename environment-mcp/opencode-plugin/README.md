# OpenCode Environment plugin

## Automatic agent completion watches (OpenCode 2.4.3)

The adapter also creates an `environment.runtime.exited` watch before dispatch.
Successful runtime operation handles remain routed to their originating session
after the initial completion. Runtime events fetch authoritative
`env_operation.runtimeExits`; only unexpected exits queue notices. Planned stops
stay quiet and no application is restarted automatically. Session routing is
removed on session deletion. Per-resource deduplication survives reload. Runtime
routing is bounded to 128 operations per session; a full routing table refuses
further dispatch instead of forgetting an active runtime.

The package root (`server.ts`) is a native server plugin. It wraps the existing
`environment-mcp` namespace's `env_execute` and `env_launch` executors without
adding tools or changing their input schemas or permissions. The `/tui` export
remains the optional app-centric TUI described below.

Before dispatch, the adapter requires active standard MCP push subscriptions for
both event types. There are two subscriptions per loaded location adapter, not
per operation or session. It authenticates to the same loopback controller as the
capability proxy, persists each cursor in native plugin storage only after event
handling, and reconnects with that cursor. `truncated: true` triggers one
authoritative-state reconciliation. Other sessions' events never start model
turns: routing is established only from returned operation handles.

Earlier versions used no-op native automations and listened on the plugin event
bus. Live investigation found that OpenCode 2.4.3's automation `mcp.follow` stream
does not publish `experimental.mcp.event`; only its explicit subscription path
does. No-op automations therefore cannot bridge events to the adapter. This
version migrates and deletes those legacy adapter-created automations after
saving their replacement routing. No automation tool or polling is needed.

The adapter retrieves the authoritative receipt through the existing private
loopback capability connection, verifies its operation/scope identity, and queues
a synthetic notice in the originating session with `resume: true`. The notice
reports only bounded outcome fields; retrieve the receipt with `env_operation`.
One immediate read after admission closes the
fast-completion race; later results are event-driven, never polled. Pending routing
and delivered operation IDs are persisted in native plugin storage. On reload,
one reconciliation covers completions during adapter downtime. A disconnected
push stream must become active again before another dispatch; subscription and
tracking failures never silently fall back to polling.

Session deletion removes its routing record. Plugin unload closes both push
streams but retains cursors and routing for reload; it never cancels admitted
environment work. A receipt-read failure produces an explicit tracking-error
notice rather than a fabricated result. An admission followed by tracking failure
keeps the original handle and warns against re-dispatch.

Connection options are the same `url` and `tokenFile` used by the TUI; `server`
selects the MCP namespace and defaults to `environment-mcp`. These must refer to
the same authorized controller/client. Token values are neither returned nor
stored in routing records. The host must support synthetic-message identity deduplication
for the crash window between notice admission and storing its delivered marker.

Functional checks use fake host boundaries and cover two-session isolation,
fast completion, duplicates, reload recovery, session deletion, inactive watches
and receipt-identity refusal. They do not establish live host restart recovery,
synthetic-ID deduplication, or recovery if the process crashes before the returned
operation handle is persisted. An unknown admission must be inspected, never
automatically re-executed.

Live verification on 2026-12-03/04 confirmed automatic watch creation before a
Code Mode `env_execute` call and one successful event action. The existing offline
frontend target passed 958 tests across 70 files in 49.68 s (exit 0). The first
notice was rejected because its ID lacked the host-required `msg_` prefix. After
correcting that contract, hot-reload recovery retrieved the retained receipt and
the session inbox API confirmed the queued synthetic notice with `resume: true`
requested by the adapter. A fresh post-fix idle-session event-to-wake-up and live
two-session/reconnect verification remain outstanding; no additional operation
was dispatched merely to recover this result.

## App-centric TUI

The app-centric OpenCode 2.4.3 TUI for `environment-mcp`. It presents the
configured environments — applications, libraries, infrastructure, services,
receipts, logs and telemetry — rather than the agent's MCP tool list.

It uses the same authenticated loopback capability API as the standalone UI. It
does not construct an MCP server, listener, journal, runtime adapter or approval
gate, and it has no plugin-local action table.

The **Environment push** section reports the direct subscription and replay
state, separately from application health and generic **Events** automations.
**Environment workloads** in the native session sidebar reports verified
running controller-owned workloads for the configured apps in the open
session's Git repository family, grouped by the worktree that launched them.
The session's directory identifies the app context, not which worktree groups
are visible. Session and agent identity do not filter observations within the
client's authorized scopes. Shared/borrowed services are excluded; unavailable,
stale and unconfigured observations have separate labels. The existing sidebar
disclosure and refresh controls apply to all groups.
The sidebar's **Notifications** section shows live outcomes and retained errors
for that worktree. Live notices expire after ten seconds and are not replayed.
Use a row's **Acknowledge** action or its command palette entry to dismiss an
error owned by your authenticated client. Another client's errors are read-only; receipt details may expire
before acknowledgment. This feed does not replace generic **Events** or the
agent's completion and crash notices.
See [async operations](../docs/async-operations.md#opencode-environment-push-and-workloads)
for the status semantics, public contracts, and planned-stop verification.

## Install

From the repository root, run [`./scripts/install.sh`](../../README.md#install)
to install dependencies and merge this plugin into `~/.config/opencode/cli.json`.
OpenCode 2.4.3 reads it from `plugins` as a local package with options:

```json
{
  "plugins": [{
    "package": "/absolute/checkout/environment-mcp/opencode-plugin",
    "options": {
      "url": "http://127.0.0.1:38471",
      "tokenFile": "/absolute/home/.config/environment-mcp/client-token"
    }
  }]
}
```

For a manual setup, merge this entry into your existing plugin list and use the
UI token file for your shared server. There is no separate plugin build step.

The optional configuration-editing skill can be linked into the same config:

```sh
ln -sfn "$PWD/opencode-plugin/skills/environment-config-editing" \
  ~/.config/opencode/skills/environment-config-editing
```

Open it with any of:

- the clickable **Environment** chip in the home footer
- `/environment`
- `<leader>v` (the default leader is `ctrl+x`, so `ctrl+x v`)
- `<leader>G` (leader then Shift+G; bind string `<leader>shift+g`) opens **Git
  for the agent's current working directory**, including repositories outside
  the environment allowlist
- `/git` opens the same Git view
- `/issues` and `/changes` open the current directory's provider issues or
  change requests
- the command palette (`ctrl+p`) entries **Environment**, **Git actions for
  current directory**, **Issues for current directory** and **Changes for
  current directory**

Full runtime descriptors, profiles and bulk configuration edits are covered by
the optional `environment-config-editing` skill.

## Screens

- **Applications / Libraries / Infrastructure** — create apps with build/test/run
  defaults; edit targets with command, timeout, environment, secret references,
  ready text, endpoints and prerequisites; the configured environment
  inventory, glyph target summaries (`⚒` build, `✓` test, `▶` run), git branch
  and modified/added/deleted counts with ahead/behind, and current run status
  with owned-resource count. An authenticated SSE stream invalidates
  status/history/git while the panel is open; 15s/30s reconciliation polling is
  the fallback.
- **Application detail** — kind, repository, git state, current status, defaults,
  targets, owned resources, recent receipts, and the action keys. `c` opens the
  changed-files list; `E` edits the application and `X` deletes it.
- **App/target CRUD** — `n` on the applications table opens the new-application
  form. In the target picker, `n` creates a shell target, `d` duplicates the
  selected target, `e` edits profile/action/shell settings, and `x` deletes it.
  Forms preview the exact intent digest; `y` confirms, `Tab` moves fields, and
  `Esc` cancels. Profiles are optional target labels, not separate records.
- **Changes / Diff** — bounded changed paths with status glyphs, stage/worktree
  flags, rename origins and a staged count; `s` toggles staging for the selected
  path, `a` stages all, `u` unstages all, and `Enter` opens a bounded unified
  diff. In the diff, `s` cycles all/staged/worktree sides. Binary, symlink,
  directory and invalid paths are refused with a clear note. Session Git opens
  the same changes/diff views.
- **Git** — `g` opens three stacked panels: the changed-file tree, branches and
  commit log. `Tab`/`Shift+Tab` cycles focus; the focused panel takes the
  remaining height, while the other two collapse to a two-line summary (title
  plus the selected item or state). Panels have no border; the focused panel is
  marked by an accent title strip. Enter on a file opens its diff, Enter on a
  directory collapses or expands it, Enter on a branch switches to it, and
  Enter on a commit opens its file tree; Enter there opens the selected file's
  diff and Esc returns to the tree, then to the panels. The commit file tree
  has its own `/` filter and a raised panel background. Each
  panel has its own `/` filter; `/` replaces the focused panel's header with
  the filter input, `Enter` moves focus back to the filtered list and `Esc`
  clears the filter and restores the normal header. With an active query the
  header keeps the filter text until it is cleared.
  The changed-file panel has Changes and Workspaces tabs; `t` switches them.
  Workspaces lists the primary checkout and every linked/unregistered worktree
  in the repository family with current/browsed/configured/Git-only badges.
  Moving the highlight only previews; selecting one commits Git browsing and a
  single execution instance for the authorized app's controls, owned resources,
  stats, logs and telemetry without moving the agent session. Reopening the same
  app keeps that committed instance while clearing the workspace list. Explicit
  clear returns controls and observations together to the unqualified legacy
  app scope; it never filters observations to a different highlighted instance. The Branches panel has Local,
  Remote and Tags tabs, and the Log panel has Log and Reflog tabs; `[` and `]`
  cycle the active panel's tabs.
  The Local tab lists only local branches. Enter on a remote branch creates a
  local tracking branch and checks it out. The Tags tab lists tags; `t` creates
  a tag, `P` pushes the selected tag and `d` deletes it. `l` focuses the Tags
  tab.
  Filters are independent, so change, branch and commit filters can stay active
  together. The header keeps the current branch and change/branch/worktree
  counts. Keybindings and the footer follow the focused panel:
  Changes uses `Space` to mark, `c` to commit, `a` to amend, `s` to stash and
  `S` to list stashes. Branches uses `Enter` to check out, `f` fetch, `p` pull
  fast-forward-only, `P` push (choosing a remote when several exist), `x`
  abort an in-progress rebase, `t` create a
  tag (message optional for an annotated tag), `l` open Tags, `n` create a
  branch, `e` rename, `m` merge, `b` rebase, `o` remotes, `d` delete, `c`
  cherry-pick, `v` compare with the current branch and `w` worktrees. Log uses
  `Enter` to open a commit
  and `L` for full commit history. `[`/`]` cycle the focused panel's tabs.
  `Tab`/`Shift+Tab`, `/`, `r` and `Esc` are shared. A push that needs an SSH
  key passphrase opens a masked one-time prompt; the secret is never stored or
  shown.
  The change tree starts with a `/` root row that shows the
  `~modified +added -deleted` summary, and marks every changed file with one
  `Space`; in a linked worktree the root reads `/ (worktree)`. Directory and
  root rows show only the file-count summary (`~modified +added -deleted`); file rows show added/deleted line counts
  (`+N -M`), falling back to the file-count summary when line stats are
  unavailable. Summary tokens are colored by kind: `~` yellow, `+` green and
  `-` red. The Changes header does not repeat those counts. Staged paths add a
  `staged` badge.
- **Cherry-pick / compare** — `c` in the branch panel opens a two-pane picker:
  the current branch log on top and the selected branch log below, each 50% of
  the height. `v` opens the same layout read-only: commits unique to the
  current branch are green with `only current`, commits unique to the selected
  branch are yellow with `only selected`, patch-equivalent/common commits are
  muted with `present`, and merges are marked. The compare footer has only
  pane switching, commit details and back.
  `Tab`
  switches pane; `Space` marks source commits that are missing from the current
  branch using patch equivalence (already-present and merge commits are not
  markable), `Enter` shows the commit message and file tree in that pane
  (`Enter` on a file shows its diff, `Esc` back), and `c` applies the marked
  commits oldest-first without `-x`. A conflict opens a two-option view:
  The conflict decision opens in a modal dialog: `Fix with agent` creates a new
  OpenCode session in the repository with the operation, branches, status and
  bounded conflict diff, then finishes the cherry-pick/rebase including tests
  (never pushes); `Abort` discards the operation. Dismissing the dialog falls
  back to the inline actions. `Esc` asks before aborting, and closing the panel
  before handoff aborts. After handoff the new session is focused with the
  environment panel reopened on the right and the agent owns the operation; `r`
  refreshes the conflict state. Rebase conflicts use the same view.
  Only a rejected push's force-push offer, rebase, tag delete and stash drop
  open the digest confirmation modal. Commits, ordinary push, merge,
  branch/remote changes, tag create/push and stash pop/apply run directly after
  any input prompt. Commit messages are collected in a modal prompt first.
  An ordinary push never forces. If the remote rejects it, the panel offers a
  force push with lease; force push requires an upstream and local
  remote-tracking ref and binds that SHA into the confirmation digest, and
  merge/rebase require a clean worktree. `<leader>G` opens the same view
  directly for the agent cwd, hiding the environment tabs; `Esc` closes it.
  The cwd is `process.cwd()` unless the plugin receives a `directory` or `cwd`
  option.
- **CI monitoring** — a successful branch push from the Git UI starts a silent
  provider watch for that branch. The monitor polls the latest pipeline, stops
  on success/cancel/skip, and on failure starts an OpenCode session with the
  pipeline, failed jobs and bounded logs, then focuses it. Monitors are
  in-memory for the plugin lifetime and only cover pushes made from the Git UI.
- **Providers** — provider descriptions, timeline notes and commit messages
  normalize GitLab/GitHub HTML fragments to Markdown before rendering. Change
  and issue lists use two-line rows (title/state plus
  branches/author or author/labels), and every scrollable list shows a vertical
  scrollbar on the right when its content overflows. `c` and `i` on the applications table resolve the selected
  app's git remote to its configured provider and open change requests or issues
  directly; `Esc` returns to the application list. `p` opens the configured
  GitHub/GitLab providers with token availability, `/` filtering and `Enter`
  to search repositories. Open a repository to browse changes, issues and
  pipelines (`c`, `i`, `l`), cycle change/issue state with `s`, and open
  pipeline jobs with `Enter`. Change and issue `Enter` opens detail with the
  body rendered as Markdown; change detail `d` opens bounded changed files,
  file `Enter` opens the native OpenTUI diff viewer with line numbers and
  add/remove styling, `h` opens a discussion timeline with a continuous rail,
  typed event glyphs and Markdown note bodies, and `v` opens version history
  with commit glyphs and the same rail. Issue detail `h` opens its comment
  timeline; job `Enter` opens a bounded redacted log. Provider writes are
  preview-confirmed: change/issue `c` comments, change `a` approves the exact
  displayed head, `u` withdraws approval, `M` opens the GitHub merge-method
  picker (merge/squash/rebase) or merges directly on GitLab, `B` requests a
  GitLab rebase, `l` adds labels, `A` sets assignees, issue `o` toggles open/closed,
  discussion `c` replies and `x` resolves/unresolves (GitLab discussions or
  GitHub review threads through GraphQL), pipeline `t`/`x`
  retries or cancels, job `t` retries it, `y` confirms the exact digest, and `w`
  lists durable write receipts. `/issues` and `/changes` open the current
  directory's provider lists directly. All read views support `/`
  filtering where applicable and use the same raised environment-style header.
  Tokens are never shown.
- **Commit history** — the Log panel has Log and Reflog tabs. Log lists the
  current branch's last 50 commits; Reflog lists the current HEAD reflog with
  `HEAD@{n}` selectors. `Enter` opens the selected commit's full message,
  parents, file stats and a per-file native diff. `L` opens the full commit
  history view.
- **Tags** — `l` lists lightweight and annotated tags with subject/date; `t`
  creates a tag (message optional), `P` pushes it to a chosen remote, `d`
  deletes the selected tag. Delete uses the digest confirmation; create and
  push run directly.
- **Stashes** — `S` lists stashes with index, branch, message and date; `p`
  pops, `a` applies, and `d` drops the selected stash; drop uses the digest
  confirmation.
- **Remotes** — sanitized fetch/push URLs; `a` adds a remote (credential-bearing
  HTTP URLs are refused), `e` updates the selected remote URL, and `x` removes
  the selected remote; both run directly.
- **Worktrees** — current/locked/prunable linked worktrees; `a` opens the
  worktree form with editable path and branch fields (`Tab` switches), an
  existing/new branch badge, and creates a new branch when the name is not
  local. `u` runs targets from the selected worktree (shell/process, Docker
  builds, Compose, container-run and Helm). Compose projects, container names
  and Helm releases get a per-worktree suffix; configured build image names are
  never retagged. Targets with image/service bindings require the configured
  `env_launch` path, available with `l` in the target picker. Compose files and
  Helm charts must be repository-local. Network-only targets refuse. Stop, logs,
  telemetry and container stats carry the exact workspace instance; omit the
  selector only while it is unambiguous. `x` removes the selected clean
  non-current worktree. The active worktree carries an `execution` badge and
  detail/history show its path.
- **Container stats** — `m` from application detail reads CPU, memory, network
  and PID stats for containers owned by the scope or registered shared services.
  While the view is open it samples every two seconds, keeps a bounded 60-sample
  history and shows CPU/memory sparklines plus CPU, memory and network deltas.
  Other host containers are never listed.
- **Kubernetes** — `K` from the applications table lists authorized clusters;
  `Enter` opens a selectable namespace list (default selected) with `/` for a
  custom namespace, then returns deployments, statefulsets, pods and services as
  selectable two-line resources. `Enter` describes the selected
  resource, `e` opens namespace events with `/` filtering, and `l` reads tail
  logs for the selected pod. Multi-container pods open a container picker
  first; pod logs `p` switches to the previous container instance. System
  namespaces are refused; no exec or attach is exposed.
- **Target picker** — the exact configured target/profile for build, test or run.
- **Operation** — the running or settled execution receipt, subject,
  digest/revision, live build steps and per-step logs.
- **History** — operation receipts with safe app/target/action attribution.
- **Services** — configured service bindings and controller-wide shared state.
- **Logs / Telemetry** — owned logs and captured OTLP logs/traces for the
  selected application.

## Actions

| Key | Action |
| --- | --- |
| `b` | Prepare a build review |
| `s` | Prepare a start/run review |
| `t` | Prepare a test review |
| `S` | Stop owned resources for the selected app |
| `l` | Read owned logs |
| `L` | Open operation history |
| `e` | Read telemetry |
| `r` | Refresh the current surface |
| `Esc` | Back / close |
| `?` | Full keybind help |

Build, test and run execute directly:

1. The plugin calls `env_execute` with the exact app/target and a fresh request id.
2. The operation is admitted and dispatched in one step.
3. The operation handle is retained for immediate receipt inspection; `r`
   refreshes the UI. Agent completion handling uses a pre-established host watch
   for `environment.operation.settled`, then `env_operation` for the result.
   No blocking wait action is exposed.

Stop is owned-only and does not touch borrowed/shared services. There is no
approval surface.

## Filtering

While the application filter is focused, `↑/↓` moves the filtered result
selection. `Enter` returns focus to the list without opening anything; the
normal arrows/`j/k` then navigate and `Enter` opens the selected application.
`Esc` clears the filter.

## Configuration

Defaults:

| Setting | Default |
| --- | --- |
| URL | `http://127.0.0.1:38471` |
| Token file | `~/.config/environment-mcp/client-token` |

Override with `ENVIRONMENT_MCP_URL` / `ENVIRONMENT_MCP_TOKEN_FILE`, or pass
`url` / `tokenFile` plugin options through an explicit `cli.json` entry:

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": [
    {
      "package": "/absolute/path/to/environment-mcp/opencode-plugin",
      "options": {
        "url": "http://127.0.0.1:38471",
        "tokenFile": "/home/you/.config/environment-mcp/client-token"
      }
    }
  ]
}
```

Use an absolute token path; option paths are read as written.

## Current backend limits

The environment-mcp capability registry exposes the execution inventory, direct
execution/wait, owned stop, logs, telemetry, services, scoped container stats,
git reads and guarded git writes, provider reads and guarded writes, app/target
configuration writes, and read-only Kubernetes inspection including events,
describe and pod logs. It does not yet expose pod attach or exec.

The table and detail only read metadata. `env_list` still carries executable
descriptors for the agent; this UI never renders them.

## Checks

```sh
bun install
bun run type-check
bun test
```

From the server package, `bun run lint`, `bun run type-check` and `bun run test`
also cover the plugin sources and tests. The focused equivalents are
`bun run --cwd opencode-plugin type-check` and
`bun run --cwd opencode-plugin test`.
