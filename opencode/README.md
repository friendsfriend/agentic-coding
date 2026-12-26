# OpenCode development workflow

For material plugin UI work, see [TUI design and evidence](tui-design.md) for
the owned-surface audit and workflow walkthrough.

## Shipped OpenCode plugin (`@agentic-coding/opencode`)

All server and TUI plugins are consolidated into [`packages/opencode/`](../packages/opencode/README.md):

- **Server surfaces** (`packages/opencode/src/server.ts`): embedded agents (`orchestrator`, `reviewer`), embedded skills (`opencode/skills/*`), `review_git`, worktree/session bridge (`create_worktree`, `list_worktrees`, `remove_worktree`, `move_session`, `start_agent`), `developer_review`, `design_review`, local usage metrics (`plugin_metrics`), and Environment MCP runtime/bridge integration.
- **TUI surfaces** (`packages/opencode/src/tui.tsx`): `agent-tree` (compact live agent tree in the session sidebar), `events` (read-only event watch snapshots), `vim` (Vim keybindings), `environment` (Environment MCP sidebar/page), and `developer-review` (opt-in local frozen-diff review surface), built over shared primitives in `packages/opencode/src/ui/`.
- **Experimental GUI** (`packages/opencode/gui/`): Environment MCP Git view and worktree selector, Developer Review diff UI, and Design Review GenUI preview/elements/feedback UI.

OpenCode agent and skill definitions live in `opencode/agent/` and `opencode/skills/`, including an optional isolated OpenSpec workflow adapted from `agentic-coding-v2`.

## Install

Install the unified [`@agentic-coding/opencode`](../packages/opencode/README.md) plugin from the repository root:

```sh
bun run plugin:install
```

This builds and stages the unified plugin, updates `~/.config/opencode/opencode.json` and `~/.config/opencode/cli.json`, and migrates away from legacy repo symlinks and split plugin paths.

To install only the standalone Environment MCP bridge (`mcp.servers["environment-mcp"]`) and symlink `agent/` and `skills/`, run `./scripts/install.sh` (or `./scripts/stow.sh` to link only `agent/` and `skills/` without installing dependencies or configuring the bridge). Existing `browse` settings are preserved, and browser automation remains a separate install.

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
  review, ask one single-select question with complete plans tailored to the
  checkout. Account for PR/MR review, local developer review and no human review;
  explain unavailable paths. Local review must accept the exact candidate before
  any Git mutation. A PR/MR plan stops at the request, without integration.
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
- Use the question tool for the delivery plan. A canceled, absent or
  ambiguous answer authorizes nothing.
- Local squash runs serially into the branch checked out at launch (no target
  on detached HEAD). It requires a clean target, verifies the exact combined
  tree in an isolated checkout before committing, and stops on conflicts or
  interrupted staging with unknown provenance. Target publication needs explicit consent.
- For a PR/MR, disclose the source SHA, branch, remote, destination project and
  base before asking permission. Reuse an exact existing request without edits;
  stop on conflicts or uncertainty. A feature push belongs to its workflow.
- Before any push, the responsible agent shows the branch, remote destination and
  exact outgoing commits against a verified remote baseline, explicitly flags
  pre-existing outgoing history, and obtains consent to that payload in the plan
  if known, or as a targeted follow-up if it cannot be disclosed yet. If the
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

In OpenCode V2, a Markdown agent's `model:` overrides the same agent's global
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
the parent's directory. The worktree feature in `packages/opencode/src/features/worktree/` exposes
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
