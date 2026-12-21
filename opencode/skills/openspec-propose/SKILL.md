---
name: openspec-propose
description: Create the implementation-ready artifacts for an explicitly selected OpenSpec proposal.
---

Create a change and generate its implementation-ready artifacts in dependency
order.

## Input and Setup

- Resolve the intended change from the request and context (a kebab-case change
  name or description). Derive a concise kebab-case name when needed. Ask before
  proceeding only if the intended outcome is materially unclear.
- Do not overwrite an existing change (ask whether to continue it or choose a
  new name) and do not initialize OpenSpec implicitly.
- Scaffold the change directory:
  ```bash
  openspec new change "<name>"
  ```

## Generate Artifacts

1. **Inspect the artifact graph**:
   ```bash
   openspec status --change "<name>" --json
   ```
   Read `applyRequires` and `artifacts` (statuses and dependencies).

2. **Create `ready` artifacts in dependency order**:
   For each artifact whose dependencies are satisfied:
   - Fetch schema instructions:
     ```bash
     openspec instructions <artifact-id> --change "<name>" --json
     ```
   - Read completed dependency files listed in `dependencies` before writing.
   - Follow `instruction` and use `template` as the structure for `outputPath`.
   - Apply `context` and `rules` as constraints—never copy `<context>`,
     `<rules>`, or `<project_context>` blocks into the output file.
   - For material UI work (including OpenCode plugin TUI), load
     `ui-design-delivery` and carry its required design handoff into the
     artifacts. Skip for non-UI or trivial established patterns.
   - Verify the artifact file exists after writing, then re-run
     `openspec status --change "<name>" --json` until every artifact in
     `applyRequires` has `status: "done"`.
   - If an artifact depends on a consequential decision not settled by context,
     clarify before guessing; otherwise make reasonable, grounded choices.

3. **Confirm readiness**:
   Run `openspec status --change "<name>"` to verify all implementation
   prerequisites are complete.

Report the change location, created artifacts, readiness, and any blockers. Keep
updates concise without routine phase narration.
