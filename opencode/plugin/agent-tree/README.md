# Agent tree for OpenCode TUI

A small agent tree inside the native session sidebar, outside the scrolling transcript.
Uses the public `sidebar.content` slot and session data APIs in OpenCode 2.4.3.
It adds a section before the existing sidebar sections, without replacing them.
The old above-prompt panel is no longer mounted.

```text
Agents · Active [All]
○ build
obs 12s · latest 28.1t/s · Model A
  ⠋ explore        thinking
obs 3s · latest —t/s · Model B
  ⠋ Audit config · general
obs 8s · latest —t/s · Model A
    ✓ reviewer
obs 5s · latest 31.0t/s · Model A
```

- Shows the root session and its descendants in two lines each. Child rows show
  the task title before the agent type, so the title stays visible first when
  space is tight. Untitled children show their agent type. The open agent uses
  bold accent text; keyboard selection uses a background highlight. The
  background matches the sidebar.
- State glyphs: spinner = working, `○` = idle, `!` = attention required,
  `✓` = completed, `✗` = failed, `■` = interrupted. Glyphs communicate state
  without relying on color or full text labels.
- `working` takes precedence over a previous execution outcome. Successful
  subagents show `completed`; successful primary sessions return to `idle`.
  Failed and interrupted executions retain those labels until work resumes.
- **Active** is the default filter: working, idle, and attention-required agents.
  **All** also shows completed, failed, and interrupted agents. Focus the tree
  with **Ctrl+A**, then press **f** to switch modes, or click **Active**/**All**
  in the header directly. The chosen mode survives
  session navigation until the plugin is reloaded. Active also retains the full
  ancestor chain of every visible agent, even when a parent is completed,
  failed, or interrupted. Ancestors keep their real state glyph and indentation;
  unrelated finished branches remain hidden.
- Pending permissions and input forms show `attention`, overriding execution
  status until resolved. The host's cached request lists are synced once when
  a family is mounted or changes, then updated through host events; failures
  display an attention-status warning.
- The second line shows active time since the sidebar began observing the
  session, excluding observed idle gaps. Reconnect discards interrupted observations
  and resumes from fresh running evidence using one aggregate status read.
  The rate is the latest measured **stream-window sample** for the displayed model,
  not live throughput: visible output tokens divided by the observed
  first-token-to-stream-end time. Incomplete sequences and steps with host-reported
  tools do not produce samples. The window excludes post-stream settlement but
  can include opaque provider latency; it is not a measure of model compute speed.
  `—` means unavailable. Model names come from the cached host catalog, with ID
  fallback. The sidebar does not restore previous measurements from history.
  An observed active step shows its effective model. On settlement, an observed
  explicit selection takes precedence over a conflicting effective model; the
  rate is `—` if no eligible sample matches the model shown.
- Uses the host's reactive cache, including persisted execution outcomes. Metrics
  use bounded local state and a shared refresh clock for visible metrics; they add
  no polling or per-agent fetches.
- The tree has a viewport of at most twelve terminal lines (six agents), smaller on short terminals.
  Every filtered agent remains in tree order: mouse-wheel scrolling and a
  scrollbar replace the old hard-limited subset and omitted-agent summary.
  Keyboard navigation scrolls the selection into view. Filtering/resizing clamps
  the scroll position. Indentation is visually capped at four levels.
- Colors follow the current theme.
- Working rows show an animated spinner before the type. Working rows
  share one timer, stopped when no filtered
  agents are working and cleaned up when the tree is disposed.
- When space permits, a right-aligned action shows `thinking`, `answering`, or the active tool
  name (two tool names plus a count for parallel calls). Live lifecycle events
  drive it, with a fallback to already-cached running tools/reasoning. It clears
  when execution finishes; waiting/idle agents do not show stale activity.
  Tool arguments, output, and reasoning/answer contents are never displayed.
  If the current action is unknown or would crowd the label, only the spinner is
  shown. No extra transcript downloads or polling are added.
- **Ctrl+A** focuses the tree (overriding the prompt's usual Ctrl+A action in
  session views while the sidebar section is mounted). **↑/↓** or **k/j** select an agent; **Enter** opens its session.
  Press **m** to reveal the selected agent’s full model name if it is clipped.
  **Escape** or **Ctrl+A** returns to the previous input without opening anything.
  The selected row is highlighted and the scroll viewport follows it, making
  offscreen agents reachable. Navigation keys apply only while the tree has focus.
- Left-click either line of an agent row to open its session directly. Drag gestures and other
  mouse buttons do not open sessions. Interactive labels are not text-selectable;
  clicks on the agent name are handled directly as well as by the row.

## Load locally

The repository-root [`./scripts/install.sh`](../../../README.md#install)
installs frozen dependencies and adds this local TUI plugin to `cli.json`.
For manual setup, use the following configuration instead.

Merge the following into the existing global `~/.config/opencode/cli.json`
without replacing other settings or plugin entries:

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": [
    "/Users/fabiankellner/agentic-coding/opencode/plugin/agent-tree"
  ]
}
```

Use the absolute checkout path on other machines. OpenCode resolves the plugin's
`./tui` export and runtime imports. Run `/reload` if needed after adding it.
The native sidebar must be visible to use this section; OpenCode's sidebar
setting and narrow-terminal visibility rules still apply. No config changes
are required when moving from the earlier above-prompt version.

## Development and verification

```sh
bun install --frozen-lockfile
bun run lint
bun run type-check
bun run test
```

Tests cover family isolation, nesting, lifecycle labels, and compact selection
through the pure presentation rules. They do not prove live rendering. Manually
check focus/return behavior, keyboard selection and opening sessions, mouse-wheel
scrolling/scrollbar dragging inside the native sidebar, long names,
narrow/short terminals, switching between parent and child
sessions, live completion/resumption, and coexistence with other sidebar slots
in OpenCode before claiming runtime compatibility. Check hiding/showing the
native sidebar and coexistence with its built-in sections as well.

### Development reload caveat (OpenCode 2.4.3)

The live CLI log reported `Export named 'scrollOffset' not found` from the old
`src/tree.ts`, although the export existed on disk. Repeated reloads continued
to use the old helper module. Helpers now use fresh paths (`tree-model.ts` and
`agent-activity.ts`) to bypass that stale dependency cache. If a future edit
changes a helper's exports, do not assume `/reload` invalidates its dependency
module merely because the entrypoint is re-read. The current tree helper uses
`agent-tree-model.ts` to ensure the parent-preserving filter is freshly loaded.
Local checks verify the files
on disk, not the modules already loaded into a running TUI.

API references were checked against the upstream `v2.4.3` sources:
`packages/plugin/src/tui/context.ts`, `packages/client/src/solid/data.ts`, and
the CLI plugin guide at `https://opencode.ai/docs/build/plugins/cli`.
