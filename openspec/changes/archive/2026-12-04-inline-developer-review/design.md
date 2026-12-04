## Context

OpenCode 2.4.3 mounts `session.composer.top` before the composer inside the non-shrinking session footer. The current component mounts a launcher and places all review UI in a dialog.

## Goals / Non-Goals

**Goals:** Direct and responsive inline review, accessible keyboard and primary mouse actions, full native frozen diff in a dedicated dialog.

**Non-Goals:** Changes to the repository `/git` plugin, host, review authority, snapshot format or RPC contracts.

## Decisions

- Use this repository's `environment-mcp/opencode-plugin/src/plugin.tsx` `/git` registration; take visual cues from `GitHeader` in `environments/EnvironmentPage.tsx` (raised, inset and spaced header) and `GitView`/`ChangesView` in `environments/views.tsx` (prominent scrollable change list, indented tree rows, selection cue, themed colors). Do not import environment behavior or use native `/diff` as the layout reference.
- Separate summary, changes and feedback into bordered, padded sections with visible spacing; give the tree the largest list viewport in regular layouts. Bound the total height to the terminal so long content and short terminals use scrolling and/or compact spacing rather than pushing the prompt out or substituting a modal. Keep keyboard-focused controls visible and non-review composer shortcuts usable when review is not focused.
- Keep session/invocation-owned draft and request state above the diff dialog. Diff activation targets one exact file and preserves the existing native unified diff and anchored commenting; dismissing returns to the inline review without losing the general draft. Keep explicit Finish confirmation as an action safeguard, not a second review surface.

## Risks / Trade-offs

- The host does not provide a slot-specific height budget. Use responsive renderer bounds and representative tests with a prompt sibling at normal and constrained sizes. Renderer tests are not live-host proof.
- Inline inputs introduce shared focus with the composer. Scope key handling and test focus transitions, stale actions and draft-safe completion.
