## Context

Events currently lives in agent-tree despite consuming only public OpenCode APIs. Existing repository installation installs local packages and merges their paths into cli.json. Main advanced since the earlier feature; this worktree starts at current main b4bcd51, not the stale original sidebar worktree.

## Goals / Non-Goals

**Goals:** Independently installable/loadable Events package; open-session ownership and unchanged read-only watch safety; compact one-line header matching Agents styling; installer and checks include the new package.

**Non-Goals:** New filter semantics/tabs, polling, environment-MCP changes, user-global config edits, live runtime acceptance, commit or merge.

## Decisions

- Move the renderer, reader and existing functional tests into `opencode/plugin/events`, not shared imports from agent-tree. Give it its own package manifest, frozen lockfile, lint/type/test configuration and TUI plugin registration for sidebar.content. Use independent plugin/command IDs.
- Remove all Events imports/mounts from agent-tree. Each plugin must install/type-check independently with no sibling runtime dependency.
- Use a horizontal header row: bold `Events` and the existing Refresh control on the same row, following Agents spacing/theme conventions. Preserve snapshot disclosure without forcing a second header/control line or crowding narrow sidebars. No new Active/All filters are needed for this extraction.
- Query only `props.sessionID` and require `Automation.Info.sessionID` to equal it exactly, regardless of the watch destination. Hide the previous snapshot immediately on navigation, abort superseded reads, and ignore late responses. No root or family lookup is needed.
- Adapt existing installer config generation and its lightweight tests to register Events once, preserving unrelated config. Do not run installer against user configuration. Update workflow package checks and docs.
- Move existing tests rather than duplicating coverage; verify both packages with whole-package lint/type and full tests. Independent verifier owns whole-suite runs if apply role forbids them.

## Risks / Trade-offs

- Existing users loading only agent-tree lose the bundled section → document adding the Events plugin path and make repository installation register both.
- Header clipping → bound layout like Agents and retain keyboard palette Refresh.
- Package split loses coverage or duplicates mounting → move tests and inspect registration/import graph; independent checks of both packages.

## Migration Plan

Users add `opencode/plugin/events` alongside agent-tree in cli.json or rerun repository installer. Either may be omitted independently. No host configuration is edited by this development task.
