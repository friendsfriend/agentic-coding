# Events TUI plugin

Events is a standalone OpenCode TUI plugin for the native session sidebar. It
works without Agents or Environment MCP.

The sidebar lists active and paused event watches created by the currently open
session. Events does not show watches owned by its ancestors, siblings,
descendants, or any other session—even if a watch targets the open session.
**Registered** means the automation is marked active, not that its stream is
healthy, its agent is blocked, or an operation is pending. Done watches and
timers are omitted. The section shows agent/session
identity, watch name, server and event name, not action bodies, trigger arguments
or event payloads. Scroll within the section to see more entries.

The section loads on mount and when you open a different session. Navigating
clears the previous rows and cancels or ignores its in-flight read. Click
**▼ Events** to collapse or expand the section. It is a
**snapshot**: click **↻** or choose **Refresh event watches** from the
keyboard command palette. Loading, a missing API, and a failed read are shown
separately from a successful empty result. Refresh is read-only and does not
change environment completion routing.

The public OpenCode **2.4.3** TUI context exposes
`client.experimental.automation.list({ sessionID }, { signal })`. The published
protocol's `Automation.ListQuery` documents `sessionID` as “Only automations
created by this Session”; `Automation.Info.sessionID` identifies the creator,
independently of a prompt's destination. The sidebar queries only the open
session ID and requires an exact owner ID match before displaying a row.
The published event manifest has no automation lifecycle notifications;
`experimental.mcp.event` carries received MCP events, not registration updates.
There is no polling, new MCP subscription, or private host-storage read.

Static checks and fake-backed tests do not establish live compatibility. Manual
validation with OpenCode 2.4.3 (not performed for this change) should cover
palette and mouse refresh, scrolling and clipping in the native sidebar,
navigation during a read, and the host's experimental list transport.

## Load locally

The [repository installer](../../../README.md#install) installs and registers
Events alongside Agents and the other local plugins. If you previously loaded
only agent-tree, add Events to keep the former bundled section. For manual
setup, run `bun install --frozen-lockfile` in this directory and add its absolute
path to the `plugins` array in `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["/path/to/agentic-coding/opencode/plugin/events"]
}
```

Keep any other plugin entries you want to load. Events and Agents can be
omitted independently. Restart OpenCode after editing the config.

## Checks

From this directory, run `bun run lint`, `bun run type-check`, and `bun run test`.
