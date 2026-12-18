# OpenCode development workflow

For material plugin UI work, see [TUI design and evidence](tui-design.md) for
the owned-surface audit and workflow walkthrough.

## Agent tree TUI plugin

[`plugin/agent-tree/`](plugin/agent-tree/README.md) provides a compact, live agent
tree in the native session sidebar, with nested names and right-aligned statuses.
It is a standalone TUI-only package; see its README for loading and checks.

[`plugin/events/`](plugin/events/README.md) independently shows read-only event
watch snapshots for the currently open session. If you previously loaded only
agent-tree, add the Events package path to retain the section.

OpenCode agent, skill and server-plugin definitions, including an optional
isolated OpenSpec workflow adapted from `agentic-coding-v2`.

## Install

From the repository root, run `./scripts/install.sh` for the
[full local setup](../README.md#install). It links these workflow assets and
merges the Environment MCP bridge under `mcp.servers` in the OpenCode JSON/JSONC
config and the four local plugins under `plugins` in `~/.config/opencode/cli.json`
(OpenCode 2.4.3). The bridge uses a private agent token on loopback port `38471`;
the Environment MCP TUI uses its own token. Existing `browse` settings are
preserved, and browser automation remains a separate install.

To link only the OpenCode assets, run `./scripts/stow.sh` from the repository
root. This does not install dependencies, configure the bridge or load the TUI
plugins.

The globally linked [Kotlin and Java development skill](skills/kotlin-and-java-development/SKILL.md)
describes when to use native IntelliJ inspections. The
[IntelliJ MCP server plugin](plugins/intellij-mcp.ts) exposes connect and
disconnect tools in OpenCode V2 (verified with 2.5.1). Connect from the root of
the Git checkout or worktree and approve starting IDEA in OpenCode only for a
project you trust. It requires Python 3.9+ and IntelliJ IDEA
with headless MCP support installed in `/Applications`. It starts its own IDEA
process with temporary state and registers the native `lint_files` tool for that
OpenCode location. Disconnect stops the owned process and removes the MCP server.
No per-project MCP configuration is needed.

OpenCode connects through an authenticated loopback proxy that exposes only
`lint_files` for the selected checkout. IDEA's separate native loopback listener
is unauthenticated and reachable by other local processes while IDEA is running.

On OpenCode 2.4.5, stow also links the automatically loaded
[`agent-prompts` server plugin](plugins/agent-prompts.ts). By default all agents
shipped in `agent/` keep OpenCode's current built-in prompt for the selected
model and add their agent instructions separately. Built-in agents and other
agent IDs are unaffected. If the plugin cannot load, the original Markdown
prompts still apply as replacements. For an existing installation, rerun
`./scripts/stow.sh` to link the plugin and use `/reload` if needed.

Add the orchestrator default to
`~/.config/opencode/opencode.json` (also tracked as a reference snippet in
`opencode/orchestrator.config.json`):

```json
{
  "default_agent": "orchestrator"
}
```

`orchestrator` is the default selection. OpenCode's built-in `build` and `plan`
remain available as alternatives. If you copied an older snippet, remove its
`disabled: true` setting from both agent entries, preserving any other settings.

The shipped workflow doesn't need nested subagents. Remove the old
`experimental.subagent_depth: 3` only if no other workflow needs it.

## Entry points

- Use the **orchestrator** primary agent (configured as `default_agent`). Model
  preferences are user-owned; no shipped agent pins a model.
- The primary agent owns work by default, regardless of size. For substantial
  work, use a short acceptance brief when helpful and ask the developer about
  consequential uncertainties. Choose OpenSpec for repository requirements or
  durable contracts, isolation for checkout safety, and delegation when useful
  or required. These choices are independent: direct OpenSpec and isolated work
  without OpenSpec are both valid. After required checks and any independent
  review, ask which review path to use: open a PR/MR, run `developer_review`, or
  skip human review. Then offer the applicable Git actions via the question
  tool: commit, push, create or update a PR/MR, merge locally, or leave the work
  unchanged. Review selection and Git actions are separate choices; the agent
  uses judgment about safety and preserves existing edits and staging.
- `REVIEW.md` defines repository-specific review criteria. Reviewers read it from
  the comparison base, and `review_git show` exposes base file contents so a
  change cannot weaken its own review rules.
- The orchestrator can run the explicitly selected `openspec-workflow` skill
  itself or assign it to native `general`. One writer owns the isolated feature
  worktree. The orchestrator dispatches independent review and handles user
  decisions; the owner archives and leaves changes uncommitted by default.
- If OpenSpec is selected but not initialized, get approval before initializing
  it. Size or uncertainty alone does not trigger setup.
- The parent must load `opencode-git-delivery` before delivery or assigning
  delivery; the feature owner must load `openspec-workflow` before acting and
  `opencode-git-delivery` for its branch. If a required procedure cannot be
  loaded, stop and report pending state. Checks and review do not grant delivery
  authority; perform only the actions the developer selected.
- Use the question tool for review and Git action choices. A canceled, absent or
  ambiguous answer authorizes nothing.
- Local squash runs serially into the branch checked out at launch (no target
  on detached HEAD). It requires a clean target, verifies the exact combined
  tree in an isolated checkout before committing, and stops on conflicts or
  interrupted staging with unknown provenance. Target publication is separate.
- For a PR/MR, disclose the source SHA, branch, remote, destination project and
  base before asking permission. Reuse an exact existing request without edits;
  stop on conflicts or uncertainty. A feature push belongs to its workflow and
  needs separate approval.
- Before any push, the responsible agent shows the branch, remote destination and
  exact outgoing commits against a verified remote baseline, explicitly flags
  pre-existing outgoing history, and asks for consent to that payload. If the
  payload changes or the destination is unclear, it stops and asks again after
  resolving the uncertainty. Push only a proven fast-forward or new branch; if
  the remote moved, stop and re-ask. Never force or rewrite history.
- OpenSpec operation skills remain available; commands supplied by OpenSpec
  itself are not changed by this repo.

## Agents

| Agent | Mode | Role |
| --- | --- | --- |
| `orchestrator` | primary | Owns work by default; selects specs, isolation, review and delivery independently |
| `reviewer` | subagent | Independently reviews a whole candidate or answers a focused static question |
| `general` (native) | subagent | Owns assigned work and loads task skills; sends decisions and review handoffs to the primary |
| `explore` (native) | subagent | Optional codebase investigation |
| `build`, `plan` (native) | primary | Selectable native alternatives; not part of the orchestrator's workflow |

### Migrating older agent names

Switch named `*-verifier` calls to `reviewer` with a review question and an
optional lens. `verify-workflow`, `openspec-workflow` and OpenSpec phase
operations are skills, not agent IDs. Replace `openspec`, `openspec-apply` and
`openspec-archive` calls with direct skill use or a bounded `general` assignment;
resume the original implementer instead of launching `openspec-fixer`.
The old generalist and code-quality lenses are covered by whole-candidate
review; use `reliability-verifier` for concurrency, `compatibility-verifier`
for migrations, and `openspec-verify-change` for OpenSpec artifact review.

Before switching an installation, finish active sessions on their original
agents, especially any pending delivery. Rerun `./scripts/stow.sh` to link the
new agent and remove stale repo-owned symlinks. Move any wanted model preferences
to `reviewer` or `general` yourself, and remove retired agent entries from
your OpenCode config: leftover config-only entries can recreate those IDs with
no repo instructions. Stow does not edit user configuration.

### User-owned model preferences

All shipped agents omit `model:`. Set native V2 `agents.<name>.model` in your
`~/.config/opencode/opencode.json` (or JSONC), merging into existing settings.
For example, this optional preference applies to just these two agents:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "orchestrator": { "model": "github-copilot/gpt-6.2-sol#low" },
    "general": { "model": "github-copilot/gpt-6.2-sol#low" }
  }
}
```

The model string is `provider/model#variant` (the variant suffix is optional).
Add an entry for each agent you want to configure, including built-ins such as
`explore` or `general`. The installer and stow script do not enforce model
choices; reinstalling preserves your JSON preferences. Skills provide instructions,
not model selection. Workflows delegate by agent name without model overrides;
the worktree bridge honors the selected agent's resolved model, falling back to
the parent session model when unset. No workflow should change a user's selected
session model or override a child's configured preference.

On OpenCode 2.4.3, a Markdown agent's `model:` overrides the same agent's global
JSON preference. Remove pins from other installed Markdown agents too if you
want JSON to own their preference. Project configuration can also override global
settings. Use `opencode debug agents` from the target directory to inspect resolved
agent models without making a model call; config changes reload live. This
precedence was checked with a disposable-home fixture, with and without a
Markdown pin. It does not establish provider availability or model-call success.

`reviewer` allows file inspection, skill loading and read-only Git status, log
and diff through `review_git`, not shell, edits, live
tools or delegation. User or session permission overrides can change the
effective boundary; don't override it with broader grants. `orchestrator`
inherits OpenCode's default permissions.

## Worktree and session bridge

OpenCode's built-in `subagent` tool creates child sessions, but children inherit
the parent's directory. The server plugin in `plugin/openspec-worktree/` exposes
the native worktree/session APIs as tools:

- `create_worktree({ name?, branch?, from?, directory? })` → `{ directory }`
- `list_worktrees()` → saved worktrees for the current project
- `remove_worktree({ directory, force? })`
- `move_session({ sessionID?, directory })` → move the orchestrator into a worktree
- `start_agent({ agent, description, prompt, directory? | worktree? })`

`start_agent` creates a child session, moves it to the requested directory, and
prompts it. The child remains a child of the caller, so its completion is
delivered to the orchestrator. It returns immediately; do not poll.

In the opted-in delegated route, use **one worktree with a dedicated
`feature/<change-id>` branch per OpenSpec change**. After exploration and before
writing proposal artifacts, choose the
change id, call `create_worktree`, then run
`git -C "<returned directory>" switch -c "feature/<change-id>"` through the shell.
Verify the branch with `git -C "<returned directory>" branch --show-current`
before calling `move_session`. Native worktree creation may leave HEAD detached;
the tool's `branch` option selects a starting ref, not a new branch name.
Stop if branch setup or verification fails. Reuse an existing matching worktree
when resuming; never reset an existing branch or silently switch existing work.
The artifacts live in that worktree. Use that same `directory` for the assigned
worker and reviewer. Resume their sessions for continuation rather than opening
another worktree.

## Skills

`skills/` contains the [Git delivery procedure](skills/opencode-git-delivery/SKILL.md),
the OpenSpec workflow and verifier skills. The workflow,
verification, apply and archive skills were adapted from
`agentic-coding-v2/skills` to remove v2-only `catalog`, `start_task`,
`feature_worktree`, `request_review`, `schedule_skill`, `topicId`, `requestId`,
`profile` and `workspace` concepts. The native verifier skills additionally enforce
the static-review boundary below.

### Material UI design and delivery

For material UI work, load `ui-design-delivery`. Use existing product patterns
and relevant official guidance; record material decisions in the brief or
design artifacts. Skip it for non-UI and trivial established-pattern work.

For substantial UI work, Apply reports authorized exact-worktree rendered
evidence: Browse at wide and narrow sizes with a meaningful interaction for
web, or an actual host preview or capture for TUI. Report unavailable or
unexercised coverage instead of substituting a mockup or claiming acceptance.
This does not grant preview access or permit live services, and does not replace
independent static verification.

### Verification scope

The primary reviews finished work and can ask `reviewer` a focused question.
For required or requested formal independent review, use the `verify-workflow`
skill and dispatch `reviewer` directly over the whole candidate. Supply the
base, owned scope, criteria and check results. The reviewer can inspect the local
diff directly; supply a scoped patch if Git cannot isolate the exact candidate.
It uses `static-review` and may load relevant lenses. Add another reviewer only
for a distinct question, not because there is another lens. The primary owns
the gate verdict based on completed independent evidence. Adjacent debt is
advisory; only the developer can approve a consequential scope change.

### Repair ownership

The original implementer repairs accepted blockers. Resume the original reviewer
with the repair delta and refreshed checks. After two repair rounds, return any
remaining blockers to the developer unless they approve a bounded extension.

## Historical runtime checks

These checks predate the user-owned model preferences above and are not validation
of the current model configuration:

- `create_worktree`, `list_worktrees` and `remove_worktree` were exercised live
  against the native OpenCode worktree API.
- `start_agent` created a child session with `explore`, inherited the parent
  model, completed, and returned the expected answer.
- A child started with an existing worktree directory read a unique marker file
  placed only in that worktree, proving the session move.
- A nested probe spawned `explore` from a subagent at depth 2, confirming
  `experimental.subagent_depth: 2`.
- The `openspec` primary agent appeared in the agent picker and replied with the
  working `opencode-go/deepseek-v4.1-flash` model.
- `/openspec` appears in slash completion.
- `openspec-verifier` ran as a child with the working model.

A full disposable pilot also completed end-to-end:

- the orchestrator created the worktree and moved itself into it before writing
  proposal artifacts;
- it wrote `proposal.md`, `design.md`, `specs/pilot-marker/spec.md` and
  `tasks.md`, and strict validation passed;
- `openspec-apply` created `PILOT.md` with the exact expected bytes and ticked
  all five tasks;
- `verify-workflow` spawned an independent `openspec-verifier`, which returned
  CLEAN with strict validation, byte-content, task-truth and diff evidence;
- `openspec-archive` synced the delta spec and archived the change; `openspec
  validate --all --strict` passed.

The pilot worktree and temporary repository were removed afterward. Nothing was
committed or pushed.

## Limits

- Model/provider availability and budgets are user-managed. No model calls were
  made to validate the user-owned model configuration.
- No custom `research` agent.
- No `catalog`, `request_review`, schedules, topic IDs, request IDs, profiles or
  workspace selector.
- No permission blocks were added. OpenCode defaults still ask for
  external-directory access and `.env` reads; changing that is a separate
  permission edit.
- Native Git delivery is agent policy, not executable enforcement and not a
  change to the dashboard delivery engine. Deployment requires separate explicit
  authorization.
