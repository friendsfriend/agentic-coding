# OpenCode TUI components

Private Solid TSX source for hosted OpenCode plugins. With a local dependency on
this directory, import from `@opencode-local/tui-components`; from the same
checkout you can also import the `src/index.ts` entry by relative path. The
consumer must compile the source with the OpenTUI Solid JSX transform and render
it inside the host's existing renderer context. There is no installer, build
output to deploy, or standalone renderer entry point.

```tsx
import { CommentInput, GitTree, NativeDiff, PanelShell } from "@opencode-local/tui-components";

// State, theme values and handlers are supplied by the hosted caller.
<PanelShell header="Changes" tabs={tabs} activeTab={activeTab()}
  onTabSelect={setActiveTab} colors={colors}>
  <GitTree files={files()} onFileSelect={selectFile} colors={colors} />
  <NativeDiff patch={filePatch()} colors={colors} />
  <CommentInput draft={draft()} onEdit={setDraft} onSubmit={saveComment}
    colors={colors} />
</PanelShell>
```

- **PanelShell:** primary-click a tab to request its ID. Only `activeTab`
  determines which tab is highlighted. Supply `filter` with `value` and `onEdit`
  to display a single-line input; omit it to hide the filter. The caller decides
  how to filter its content.
- **NativeDiff:** pass a single-file unified patch. The native renderer supports
  unified (default) or split display. If a patch contains multiple files, the
  native renderer and the targeting control use the first file. Supply
  `commenting.onTarget` to enable a separate selector when changed lines are
  available. Focus it (or set `commenting.focused` from the host), navigate with
  Up/Down, and press Enter to emit `{ side: "old" | "new", line: number }`.
  Deletions use the old side; additions use the new side. Anchors are one-based
  patch line numbers, independent of wrapping and display mode. Selecting a
  line never submits a comment.
  Use `targets` instead to supply caller-owned frozen target labels and receive
  a selected index. In unified view, `cues` marks zero-based hunk indexes and
  can display annotations beside their hunk starts. Annotations can be scrolled
  horizontally. Split view ignores cues and retains its existing rendering.
  For a capture with multiple blocks, provide `blocks` with a separate patch and
  cue indexes for each block, optional metadata, and caller-owned `targets`.
  Opt into `keyboard` with caller-controlled `focused` to scroll with Up/Down
  or Page Up/Page Down without letting diff clicks move keyboard focus.
- **GitTree:** supply unique slash-separated repository-relative paths and
  per-file additions/deletions. Directories start expanded; primary-click a
  directory row to toggle it or a file row to request that file. Directory
  totals include hidden descendants. The optional marker is displayed as text,
  not interpreted as an action.
  Supply `keyboard` with `focused` and a viewport `height` to show selection
  and opt into navigation: Up/Down moves, Left/Right collapses/expands or moves
  between a directory and its children, and Enter activates the selected row.
- **CommentInput:** a single-line draft. Edits emit `onEdit`; Enter sends the
  displayed draft to `onSubmit` without clearing it. Supply single-line values
  to both inputs (CR and LF are not displayed). Use `focused` to opt into host
  focus control; coordinate focus so only the intended control receives keys.

Callers supply the colors they want for text, the active tab, additions and
deletions. They also own Git data and operations, persistence, RPC, and any
submission/error handling. No feature or host theme is imported.

## Lists, details, output and actions

```tsx
import {
  ActionFooter, KeyValueDetails, OutputViewer, SelectableList, StatusBadge,
} from "@opencode-local/tui-components";

<SelectableList rows={jobs()} selectedId={selectedJob()} focused={listFocused()}
  height={6} colors={{ text, selectionBackground }}
  renderRow={(job) => <text fg={text} selectable={false}>{job.label}</text>}
  onSelect={setSelectedJob} onActivate={openJob} />
<StatusBadge label={statusLabel()} color={statusColor()} />
<KeyValueDetails details={details()} colors={{ label: muted, value: text }} />
<OutputViewer content={output()} follow={followOutput()} height={8} colors={{ text }} />
<ActionFooter actions={[
  { id: "refresh", label: "Refresh", shortcut: "r", variant: "primary" },
  { id: "close", label: "Close", shortcut: "Esc" },
]} colors={{ text, accent }} />
```

- **SelectableList:** supply unique, stable string IDs and a viewport height in
  terminal rows. The host decides when the list owns Up, Down and Enter via
  `focused`; setting it does not move native focus. Up/Down report adjacent IDs
  (no wrapping); without a valid selection they start at the last/first row,
  respectively. Only the caller's `selectedId` sets selection. Enter activates
  that row. Mouse gestures do not select or activate list rows; native text
  selection and scrolling remain available.
  `renderRow` receives the row and its selected state; `emptyLabel` overrides
  the default empty message.
- **StatusBadge / KeyValueDetails:** supply labels, values and colors directly.
  Badges can also take a `backgroundColor`. There is no built-in status taxonomy.
- **OutputViewer:** pass the complete content you want displayed and a viewport
  height in terminal rows. With follow on, new content takes the view to the
  end. With follow off, wheel and scrollbar navigation don't jump to new
  output. Fetching, streaming, and trimming content are caller responsibilities.
- **ActionFooter / ShortcutHint:** the footer displays actions without handling
  mouse or keyboard activation. Primary actions use the accent color and brackets; secondary is the
  default. `ShortcutHint` is also available on its own with `shortcut`, `color`,
  and optional `label`. Hints are text only: hosts bind keys, dispatch actions,
  and invoke any host dialogs.

## Compatibility and local checks

Exact hosted peers: `@opentui/core` **0.9.9**, `@opentui/solid` **0.9.9**, and
`solid-js` **1.9.17**. Resolve these to the host's instances rather than
bundling another renderer or Solid runtime. No other versions or standalone
runtimes are claimed compatible.

From this directory, run `bun install --frozen-lockfile`, `bun run lint`,
`bun run type-check`, `bun run test`, and `bun run compile:source`. Tests use the
local OpenTUI test renderer with simulated input, not a live OpenCode instance.
Compilation checks the source entry with the Solid transform, keeps packages
external, and writes no bundle. These checks do not prove live host integration.
