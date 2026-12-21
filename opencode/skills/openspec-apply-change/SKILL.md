---
name: openspec-apply-change
description: Implement or repair tasks from a selected OpenSpec change.
---

Implement tasks from a selected OpenSpec change, or repair accepted verification
findings for that change.

## Resumed Repair Assignment

If the caller supplies accepted verification findings in this implementation
session, fix those findings even if all task boxes are already checked or
OpenSpec reports `all_done`. Reuse existing context; inspect the current diff
and relevant files for intervening changes, then read only additional context
needed for the repair. Do not restart exploration or implement unrelated
improvements. Keep tasks and artifacts truthful, run focused tests and required
local quality checks, and report each finding addressed or blocked with changed
files and exact check outcomes. Return to the caller for independent re-review;
do not archive or declare the change independently verified.

For resumed material UI work, load `ui-design-delivery` without expanding
accepted repair scope or overriding preview restrictions.

## Steps

1. **Select the change**

   Use the provided change name. Otherwise infer it from conversation context or
   auto-select if only one active change exists. If ambiguous, inspect
   `openspec list --json` and ask the caller (or the user in direct use) to
   select one—when running under `openspec-workflow` or delegated work, return
   ambiguity to the orchestrator rather than prompting the user directly.

2. **Check status and fetch apply instructions**

   ```bash
   openspec status --change "<name>" --json
   openspec instructions apply --change "<name>" --json
   ```

   Use `schemaName`, `contextFiles`, progress, task list, and `state`:
   - `state: "blocked"` (missing artifacts): report the missing artifacts and
     stop.
   - `state: "all_done"` (unless handling a resumed repair assignment): report
     that all tasks are complete. Under `openspec-workflow` or delegated work,
     do **not** suggest archiving—return to the caller for independent review.
     In direct use, do not archive automatically; mention verification/review or
     archive only as optional next steps.
   - Otherwise: proceed to implementation.

3. **Read context files**

   Read the files listed in `contextFiles` from the CLI output (do not assume
   fixed filenames across schemas).

   For material UI work (including OpenCode plugin TUI), load
   `ui-design-delivery` and follow its approved design rationale, handoff, and
   rendered-evidence guidance. Skip for non-UI or trivial established patterns.

4. **Implement pending tasks**

   Work through pending tasks in order:
   - Make minimal, focused changes scoped to each task.
   - Mark each completed task in the tasks file immediately (`- [ ]` → `- [x]`).
   - This skill supports fluid workflow integration: if implementation reveals a
     design issue or artifact mismatch, stop and report it (or propose artifact
     updates in direct use) rather than silently diverging from approved intent.

   **Stop and report if:**
   - A task is ambiguous and approved artifacts do not resolve it.
   - Implementation reveals a design issue that changes approved intent.
   - An error or blocker prevents safe completion.

   When running under `openspec-workflow` or delegated work, return blockers and
   consequential questions to the orchestrator; do not prompt the user directly.

5. **Verify and report**

   Before reporting completion, run a repository-defined `verify` skill if
   present (distinct from `verify-workflow`), or the closest end-to-end check
   available, and report the command, output, and what it exercised. If a check
   still fails after three repair attempts, stop and escalate with the attempts.

   Report completed tasks, overall progress, changed files, check results, and
   any blockers concisely—no routine phase narration or rigid progress templates
   are required. Under `openspec-workflow` or delegated work, return the owned
   candidate and evidence for independent review; do not archive or suggest
   archiving before review.

## Workspace and Environment Context

Environment discovery is **not** a prerequisite for local OpenSpec, Git, or
static verification work. Only when authorized environment execution or runtime
preview is needed:
- Use `env_workspaces` to associate the assigned directory with its canonical
  repository family.
- Pass the configured app repository and the explicit linked worktree path as
  `worktree` to `env_execute`/`env_launch`.
- Never register the session directory as authority or assume a discovered
  workspace grants execution.
- Keep static checks distinct from authorized runtime preview evidence, and
  never remove the implementation worktree from this role.
