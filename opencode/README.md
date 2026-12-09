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

Add the orchestrator defaults and nested-verification limit to
`~/.config/opencode/opencode.json` (also tracked as a reference snippet in
`opencode/orchestrator.config.json`):

```json
{
  "default_agent": "orchestrator",
  "agents": {
    "build": { "disabled": true },
    "plan": { "disabled": true }
  },
  "experimental": {
    "subagent_depth": 3
  }
}
```

The optional nested route needs `subagent_depth: 3`: `orchestrator` delegates to
`openspec-workflow`, which delegates to `verify-workflow`, which spawns
`generalist-verifier` and any risk-selected specialists.

## Entry points

- Use the **orchestrator** primary agent (configured as `default_agent`). Model
  preferences are user-owned; no shipped agent pins a model.
- The primary agent owns work by default, regardless of size. For substantial
  work, use a short acceptance brief when helpful and ask the developer about
  consequential uncertainties. Choose OpenSpec for repository requirements or
  durable contracts, isolation for checkout safety, and delegation when useful
  or required. These choices are independent: direct OpenSpec and isolated work
  without OpenSpec are both valid. After required checks and review, choose whether to
  leave edits uncommitted (the default), commit only task-owned hunks locally,
  or commit and pursue publication. Existing user edits and staging are preserved;
  the agent refuses to commit if it cannot isolate the owned payload safely.
  Local commits bind the approved tree and exact parent to a guarded update of
  the intended branch.
- The explicitly selected `openspec-workflow` route supports up to two
  independent delegated workflows in parallel by default. Each workflow owns
  one isolated worktree and `feature/<change-id>`
  branch from exploration through verification, archive and local feature commit.
  The feature branch stays local unless you explicitly request publication and
  approve the exact outgoing payload.
- If OpenSpec is selected but not initialized, get approval before initializing
  it. Size or uncertainty alone does not trigger setup.
- The parent must load `opencode-git-delivery` before feature coordination or
  delivery, and the opted-in feature agent must load `openspec-workflow` before
  acting. If a required procedure cannot be loaded, stop that path and report
  any pending delivery. Checks and review do not grant delivery authority.
- `orchestrator` coordinates multiple changes with a local ledger under the
  repository's Git common dir. Its native single-select question (or explicit
  text fallback) lets you leave direct work uncommitted, commit locally, or
  commit and start a separate push approval. For an exact verified, archived
  feature commit, choose to leave it as is, squash locally when eligible, or
  open a PR/MR when the same-project destination and provider tooling are clear.
  Cancellation or an unclear answer does nothing.
- Local squash runs serially into the branch checked out at launch (no target
  on detached HEAD). It requires a clean target, verifies the exact combined
  tree in an isolated checkout before committing, and stops on conflicts or
  interrupted staging with unknown provenance. Target publication is separate.
- For review delivery, the parent discloses the exact source SHA, branch,
  remote, destination project and base before asking permission. An exact open
  request is reused without edits; conflicts or uncertain state stop delivery.
  If a feature push is needed, only its workflow can push after separate
  approval. Review delivery never merges remotely and reports local, push and
  request outcomes separately.
- Before any push, the responsible agent shows the branch, remote destination and
  exact outgoing commits against a verified remote baseline, explicitly flags
  pre-existing outgoing history, and asks for consent to that payload. If the
  payload changes or the destination is unclear, it stops and asks again after
  resolving the uncertainty. The update must enforce the approved old tip (or
  absence) and independently be proven fast-forward or a branch creation;
  a lease never authorizes rewriting history.
- Existing `/opsx-*` commands, `/openspec` and the legacy `openspec` agent
  (now `mode: subagent`) remain available.

## Agents

| Agent | Mode | Role |
| --- | --- | --- |
| `orchestrator` | primary | Owns work by default; selects specs, isolation, review and delivery independently |
| `openspec-workflow` | subagent | Owns one OpenSpec change in a worktree from exploration through archive and local feature commit |
| `openspec` | subagent | Legacy single-change OpenSpec orchestrator |
| `openspec-apply` | subagent | Implement the change tasks |
| `verify-workflow` | subagent | Independent review and accepted findings |
| `generalist-verifier` | subagent | Mandatory holistic correctness, requirements, integration and tests |
| `security-verifier` | subagent | Optional attack paths and trust boundaries |
| `reliability-verifier` | subagent | Optional state, concurrency, ownership and failures |
| `compatibility-verifier` | subagent | Optional supported contracts and existing data |
| `performance-verifier` | subagent | Optional cost amplification and resource bounds |
| `accessibility-verifier` | subagent | Optional static interaction/keyboard/focus/accessibility review |
| `openspec-verifier`, `code-quality-verifier`, `migration-verifier`, `concurrency-verifier` | subagent | Legacy standalone reviewers; not the automatic roster |
| `openspec-fixer` | subagent | Legacy standalone fixer; not used by the native workflow |
| `openspec-archive` | subagent | Sync specs and archive |

### User-owned model preferences

All shipped agents omit `model:`. Set native V2 `agents.<name>.model` in your
`~/.config/opencode/opencode.json` (or JSONC), merging into existing settings.
For example, this optional preference applies to just these two agents:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "orchestrator": { "model": "github-copilot/gpt-6.2-sol#low" },
    "openspec-apply": { "model": "github-copilot/gpt-6.2-sol#low" }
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

There are no custom permission blocks; the agents inherit OpenCode's default
permissions.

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
The proposal, design, tasks and spec deltas live in that worktree. Pass the same
`directory` to apply, verify, fix and archive. Create a new worktree only for an
independent workstream.

## Skills

`skills/` contains the [Git delivery procedure](skills/opencode-git-delivery/SKILL.md),
the OpenSpec workflow and verifier skills. The workflow,
verification, apply and archive skills were adapted from
`agentic-coding-v2/skills` to remove v2-only `catalog`, `start_task`,
`feature_worktree`, `request_review`, `schedule_skill`, `topicId`, `requestId`,
`profile` and `workspace` concepts. The native verifier skills additionally enforce
the static-review boundary below.

### Material UI design and delivery

Explore and Apply explicitly load `ui-design-delivery` for material UI work.
Use official product guidance first and official Google Material 3 guidance as
the fallback for composition or adaptive interaction; existing components and
tokens still control appearance. Record the sources, pattern fit, adaptations,
relevant states and reasons for deviations in the change artifacts. Non-UI work
and trivial established-pattern changes skip this process.

For substantial UI work, Apply reports authorized exact-worktree rendered
evidence: Browse at wide and narrow sizes with a meaningful interaction for
web, or an actual host preview or capture for TUI. Report unavailable or
unexercised coverage instead of substituting a mockup or claiming acceptance.
This does not grant preview access or permit live services, and does not replace
independent static verification.

### Verification scope

Honor required local checks and repository-mandated reviews. High-risk work
defaults to independent review of the exact owned candidate. `verify-workflow`
always includes `generalist-verifier` over that candidate (also after repairs), and
chooses zero or more specialists for concrete risk questions. Generalist-only is
valid. No fixed panel, no specialist quota, and no automatic OpenSpec reviewer:
requirements, task truth and test adequacy remain with the generalist. Each
selected specialist gets a reason, question and exact paths. All launched reviews
must finish before consolidation or repair instructions; no streaming fixes.

Reviewers load the shared `static-review` contract plus their role skill. Findings
need a code-backed trigger, violated contract, impact and counterevidence check.
Severity is not confidence; an empty review is valid. Leaf PASS/FINDINGS/BLOCKED
results feed the coordinator's CLEAN/BLOCKED gate rather than self-certifying
runtime correctness. The full prompt rationale, source links and role selection
are in [Reviewer design and research](docs/reviewer-design.md).

When updating an existing symlink installation, rerun the agent/skill install
loops above so the new agents and `static-review`/role skills become available.
The older standalone reviewer definitions are retained for explicit callers.

Reviewers read assigned changes and only necessary nearby context. Candidate
defects may block; adjacent debt is advisory, and consequential scope changes
require developer agreement. Verification does not use environment-mcp,
browsers, running apps, service logs/telemetry or live infrastructure, even for
read-only investigation. Manual runtime validation, smoke tests, stress probes
and benchmarks are out of scope.

Local test suites and quality tools (lint, type-check, build, OpenSpec validation)
are the only execution exceptions, and must not require live infrastructure,
credentials or model calls. The coordinator assigns each check to one owner and
reuses results for the same checkout instead of every reviewer repeating them;
affected checks run again after fixes. Runtime-only requirements are reported as
evidence limits or returned to the caller if they prevent a CLEAN verdict.

This boundary is instruction-based; the agents still inherit default permissions,
so this is not a tool-level sandbox. No live verification pilot was run for this
policy change.

### Repair ownership

Verification returns accepted blockers without spawning a fixer. The primary
agent repairs its own work or resumes the original implementing child by saved
`sessionID`, preserving implementation context. Reuse the verification coordinator,
which continues its original generalist and affected specialist sessions with the
repair delta, finding ledger and current checks. Initial full-change review plus
incremental repair/regression review replaces fresh panels and automatic fresh
final reviews. Scope expansion is explicit; failed/unavailable reviewers may be
replaced with a recorded reason and preserved findings.
There are at most two repair rounds; automatic continuation does not authorize an
indefinite loop, and extensions must be explicitly bounded. Repeated root-cause
failures and exhausted rounds return for a developer decision. Missing/unavailable sessions are reported,
not silently replaced with a fresh fixer. The legacy `openspec-fixer` definition
remains available for explicit standalone use. This continuation path has not
been exercised in a live pilot.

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
