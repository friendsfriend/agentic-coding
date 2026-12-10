---

name: openspec-apply-change
description: Implement or repair tasks from a selected OpenSpec change.
---

Implement tasks from an OpenSpec change.

**Resumed repair assignment**: If the caller supplies accepted verification
findings in this implementation session, fix those findings even if all task
boxes are already checked or OpenSpec reports `all_done`. Reuse existing context;
inspect the current diff and relevant files for intervening changes, then read
only additional context needed for the repair. Do not restart exploration or
implement unrelated improvements. Keep tasks/artifacts truthful, run focused tests
and required local quality checks, and report each finding addressed or blocked
with changed files and exact check outcomes. Return to the caller for independent
re-review; do not archive or declare the change independently verified.

For resumed material UI work, explicitly load `ui-design-delivery` without
expanding accepted repair scope or overriding preview restrictions.

**Input**: Optionally specify a change name. If omitted, check if it can be inferred from conversation context. If vague or ambiguous you MUST prompt for available changes.

**Steps**

1. **Select the change**

   If a name is provided, use it. Otherwise:
   - Infer from conversation context if the user mentioned a change
   - Auto-select if only one active change exists
   - If ambiguous, run `openspec list --json` for the available changes and list them in your answer so the developer selects one

   Always announce: "Using change: <name>" and that another change can be named to override it.

2. **Check status to understand the schema**
   ```bash
   openspec status --change "<name>" --json
   ```
   Parse the JSON to understand:
   - `schemaName`: The workflow being used (e.g., "spec-driven")
   - Which artifact contains the tasks (typically "tasks" for spec-driven, check status for others)

3. **Get apply instructions**

   ```bash
   openspec instructions apply --change "<name>" --json
   ```

   This returns:
   - Context file paths (varies by schema - could be proposal/specs/design/tasks or spec/tests/implementation/docs)
   - Progress (total, complete, remaining)
   - Task list with status
   - Dynamic instruction based on current state

   **Handle states:**
   - If `state: "blocked"` (missing artifacts): report the missing artifacts and stop
   - If `state: "all_done"`: congratulate, suggest archive
   - Otherwise: proceed to implementation

4. **Read context files**

   Read the files listed in `contextFiles` from the apply instructions output.
   The files depend on the schema being used:
   - **spec-driven**: proposal, specs, design, tasks
   - Other schemas: follow the contextFiles from CLI output

   For material UI work, explicitly load `ui-design-delivery` and follow the
   approved design rationale and rendered evidence guidance. This also applies
   to direct Apply and resumed material UI work; on repair, stay within the
   accepted findings and preserve any preview restrictions. Skip non-UI and
   trivial established-pattern work.
   For material OpenCode plugin TUI work, follow the skill's terminal handoff
   and report fixture results separately from actual-host evidence or its gap.

5. **Show current progress**

   Display:
   - Schema being used
   - Progress: "N/M tasks complete"
   - Remaining tasks overview
   - Dynamic instruction from CLI

6. **Implement tasks (loop until done or blocked)**

   For each pending task:
   - Show which task is being worked on
   - Make the code changes required
   - Keep changes minimal and focused
   - Mark task complete in the tasks file: `- [ ]` → `- [x]`
   - Continue to next task

   **Stop and report if:**
   - The task is unclear and the approved artifacts do not resolve it
   - Implementation reveals a design issue that changes the approved intent
   - An error or blocker prevents safe completion
   - The task is interrupted

7. **On completion or pause, show status**

   Display:
   - Tasks completed this session
   - Overall progress: "N/M tasks complete"
   - If all done: suggest archive
   - If paused: explain why and wait for guidance

**Output During Implementation**

```
## Implementing: <change-name> (schema: <schema-name>)

Working on task 3/7: <task description>
[...implementation happening...]
✓ Task complete

Working on task 4/7: <task description>
[...implementation happening...]
✓ Task complete
```

**Output On Completion**

```
## Implementation Complete

**Change:** <change-name>
**Schema:** <schema-name>
**Progress:** 7/7 tasks complete ✓

### Completed This Session
- [x] Task 1
- [x] Task 2
...

All tasks complete! Ready to archive this change.
```

**Output On Pause (Issue Encountered)**

```
## Implementation Paused

**Change:** <change-name>
**Schema:** <schema-name>
**Progress:** 4/7 tasks complete

### Issue Encountered
<description of the issue>

**Options:**
1. <option 1>
2. <option 2>
3. Other approach

What would you like to do?
```

**Guardrails**
- Keep going through tasks until done or blocked
- Always read context files before starting (from the apply instructions output)
- If the task is ambiguous, stop and report it before implementing
- If implementation reveals a design issue, stop and report it
- Keep code changes minimal and scoped to each task
- Update task checkbox immediately after completing each task
- Stop on errors, blockers, or unclear requirements - don't guess
- Use contextFiles from CLI output, don't assume specific file names
- Before reporting completion, run the repository's `verify` skill when present,
  or the closest end-to-end check, and report the command and what it exercised.
  If a check still fails after three attempts, stop and report the attempts.

**Fluid Workflow Integration**

This skill supports the "actions on a change" model:

- **Can be invoked anytime**: Before all artifacts are done (if tasks exist), after partial implementation, interleaved with other actions
- **Allows artifact updates**: If implementation reveals design issues, suggest updating artifacts - not phase-locked, work fluidly

**Workspace and environment context**

Use `env_workspaces` to associate the assigned directory with its canonical
repository family. Pass the configured app repository and the explicit
`worktree` to `env_execute`/`env_launch`; never register the session directory as
authority or assume a workspace grants execution. Git browsing must remain
available when no configured app matches. Keep static checks distinct from any
authorized runtime preview evidence, and never remove the implementation
worktree from this role.
