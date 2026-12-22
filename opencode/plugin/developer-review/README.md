# Developer review for OpenCode V2

This opt-in package pairs a server tool (`developer_review`) with a TUI block
above the session composer. It targets the pinned OpenCode V2 **2.4.3** SDK.
It is not enabled by the repository installer.

## Install or remove

Run `bun install --frozen-lockfile` in this directory and in
`../../tui-components` in the same checkout. Add this plugin's absolute directory
path to the existing `plugins` array in both the server's `opencode.json(c)`
(choose a project or global configuration) and the TUI's global `cli.json`.
Configure the server where the reviewed session actually runs, and the CLI
where the TUI runs. Preserve other plugin entries. Example entry for both:

```json
{
  "plugins": ["/absolute/path/to/agentic-coding/opencode/plugin/developer-review"]
}
```

To remove, cancel any pending tool and remove the path from both arrays.
The host loads the TypeScript entrypoints directly; there is no package build.

## Review a checkout

- **Direct:** call with `{"mode":"direct","summary":"Describe what to review"}`.
  The base is the session worktree's HEAD at capture. Dirty checkouts are
  supported and the review is labeled **Uncommitted checkout changes**.
- **Feature:** include `"mode":"feature"` and `"branchOff"` set to the exact
  full original branch-off commit SHA. An abbreviated ID, a moving ref, or a
  commit outside HEAD's ancestry is refused. The plugin cannot infer or certify
  that an otherwise valid ancestor was the original branch-off point.

Both modes review the resulting checkout: the working copy wins over staged
content at the same path, and non-ignored untracked files are included. The
scope does not attribute changes to the agent. Later edits do not change the
pending diff. Use a new review for those edits.

The implementation summary, changes tree and general feedback appear directly
above the prompt. Scroll the review or choose **Focus developer review** from
the command palette. Tab and Shift+Tab move between review controls; Escape
returns focus to the previous control. In the tree, use Up/Down to move,
Left/Right to collapse/expand, and Enter to open a file (or click the row).
A ◆ marks a file with priority hunks. The file dialog shows every captured
unified diff block and displays the captured metadata for mode-only changes.
In the dialog, Tab switches between the diff and line selector. Use Up/Down
or Page Up/Page Down to scroll the diff. In the line
selector use Up/Down and Enter to comment on a frozen
addition, deletion or context line. Diff mouse gestures do not select comment
targets. In general feedback, Enter moves focus to Finish without submitting.

**Finish** asks for confirmation and sends the current general draft with the
saved line comments. It returns `accepted` only when there is no developer
feedback; otherwise it returns `failed` with findings. A rejected draft leaves
the review open with the draft intact. Cancelling the tool is not acceptance.
If the pending entry does not appear, use **Refresh developer review**.

Optional agent `annotations` are `{ "anchor": { "path": "src/file.ts",
"newLine": 12 }, "text": "Check this assumption" }` objects. For additions use
`newLine`, for deletions use `oldLine`, and for context use both captured line
numbers. The unified diff highlights the containing hunk only. Its annotation
is shown beside that hunk; scroll the annotation horizontally for long text.
Agent cues are not developer comments.

The workflow trusts authorized OpenCode clients. Finish is not an agent tool,
but its RPC is not human authentication or a security boundary. A verdict never
bypasses the repository's Git delivery and publication confirmation rules
(including the **Create PR** action, which records the developer's preference
to open a remote pull/merge request alongside an `accepted` verdict).

## Limits and checks

For a quick TUI smoke test, make a small text edit and ask the agent to invoke
`developer_review` in direct mode. Open the review dialog from above the prompt,
then select a file in the changes tree to inspect its diff. Try typing a general
comment before choosing **Finish review** to check that it reaches the agent.

The plugin refuses unsupported captures (for example binaries, submodules,
unmerged or sparse index entries, configured external clean/process filters,
non-UTF-8 data, and terminal control characters). It does not truncate a review
or enforce a fixed file-count, byte, or line snapshot cap. Git work runs in a
temporary index and object directory; detected concurrent capture changes fail
the review. Pending state is in memory and bounded to one review per session and
eight per plugin instance. It is not restored after server reload or shutdown.

### Local TUI story

From this package run `bun test test/review-story.test.tsx`. Each run starts a
fresh fixture with the production composer slot, a frozen three-file review
and in-memory RPC, prompt and dialog effects. The single scenario starts wide
(100×36), then resizes in place rather than replaying the flow for every width.
To follow or adapt it, look for `developer-review.open` (enter the review),
arrows (fold/select), Tab/Shift+Tab (move between controls), Enter (activate),
`c`/Enter (write a diff note), and Escape (return to the prompt or leave the
diff). The narrow 19×8 step checks draft and prompt visibility before focus
returns to the prompt; the 22→100 column transition checks draft reflow.
The scenario also exercises deferred save and rejected-write recovery. Rerun
the command to reset; no credentials, services or installed plugin changes
are needed. Keymap and theme substitutes are fixture-only, not host evidence.
See [the TUI design audit](../../tui-design.md) for role and evidence limits.

Local checks: `bun run lint`, `bun run type-check`, `bun run compile:source`,
and `bun run test`. The Git fixtures and local renderer checks do not prove live
host routing, slot mounting, dialog/keymap behavior, or event delivery.
