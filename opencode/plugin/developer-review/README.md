# Developer review for OpenCode V2

This opt-in package pairs a server tool (`developer_review`) with a TUI block
above the session composer. It targets the pinned OpenCode V2 **2.4.3** SDK.
It is not enabled by the repository installer.

## Install or remove

Run `bun install --frozen-lockfile` in this directory. Add its absolute directory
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

Click a file in the composer block, or choose **Open developer review** from the
command palette and press Enter on a file. Scroll the full captured patch; use
Up/Down and Enter or click a diff line to add inline feedback. **Overall
comment** adds feedback without a line anchor. **Finish** asks for confirmation,
then returns `accepted` only if no developer comments were saved; otherwise it
returns `failed` with the findings and asks the agent to address them. Cancelling
the tool is not acceptance. If a pending block does not appear, use **Refresh
developer review** from the palette.

Optional agent `annotations` are `{ "anchor": { "path": "src/file.ts",
"newLine": 12 }, "text": "Check this assumption" }` objects. For additions use
`newLine`, for deletions use `oldLine`, and for context use both captured line
numbers. These cues highlight the containing hunk only and are not developer
comments.

The workflow trusts authorized OpenCode clients. Finish is not an agent tool,
but its RPC is not human authentication or a security boundary. A verdict never
authorizes a merge or publication.

## Limits and checks

For a quick TUI smoke test, make a small text edit and ask the agent to invoke
`developer_review` in direct mode. Open the diff from the block above the
prompt, then choose **Finish** to return a verdict to the agent.

The plugin refuses unsupported captures (for example binaries, submodules,
unmerged or sparse index entries, configured external clean/process filters,
non-UTF-8 data, and terminal control characters). It does not truncate a review:
limits include 100 files, 512 KiB of Git output per command, and 8,000 patch
lines. Git work runs in a temporary index and object directory; detected
concurrent capture changes fail the review. Pending state is in memory and
bounded to one review per session and eight per plugin instance. It is not
restored after server reload or shutdown.

Local checks: `bun run lint`, `bun run type-check`, and `bun run test`. The Git
fixtures and pinned SDK checks do not prove live host routing, slot mounting,
dialog/keymap behavior, or event delivery. No live OpenCode check was performed.
