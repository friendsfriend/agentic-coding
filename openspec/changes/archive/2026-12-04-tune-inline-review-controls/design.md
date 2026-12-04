## Context

The current review assigns fixed terminal-dependent rows, has a single-line CommentInput and a focusable Finish button. The existing click path walks a wrapper's children and ancestor mouse handlers prevent native focus. `/git` enters through `environment-mcp/opencode-plugin/src/plugin.tsx` and renders key/action pairs through `footerKeybinds` in `environments/views.tsx` and `environments/keybinds.ts`.

## Goals / Non-Goals

**Goals:** Direct draft editing, truthful contextual key help and compact bounded content.

**Non-Goals:** Changing `/git`, modal diff editing, snapshot data, verdict transport, or prompt behavior. The pinned `@opencode/plugin` 2.4.3 TUI `SlotMap` exposes `session.composer.top` and `prompt.footer`, not the composer itself; the public TUI API has no per-session submit veto. Replacing an exposed slot does not hide the composer.

## Decisions

- Use a direct ref and public renderer focus APIs (`currentFocusedRenderable`, focus events, `focus`/`blur`) for ownership, mouse and keyboard entry, and returning to the previous prompt. Do not infer editing ownership from stale visual selection or inspect host internals. Preserve safe activation and the existing modal workflow.
- Use a review-local wrapped textarea where needed rather than changing the native single-line input contract for anchored comments. Use public renderable layout and visual-line APIs; give the editor its own overflow behavior and avoid resetting its caret on each draft change.
- Derive sizing from rendered summary and editor rows and the expanded tree's visible row count. Keep scrollable caps and an outer terminal budget so keyboard focus reveals its target and the composer is reachable. Recompute on width, content and fold changes, and wait for measured wrapping and scrollbar geometry to settle before restoring prompt focus from the footer.
- Mirror `/git` key styling, not its bindings. Handle physical `f` on the focused summary/tree renderables and invoke the existing explicit confirmation. Do not bind it for either text field. The footer has no button; it is an informational keyboard stop only when the review overflows its viewport.

## Risks / Trade-offs

Scrollbar gutters and terminal resizing can affect wrapping. Use actual available width or native visual metrics and verify both short and overflowing cases in the local renderer; this is not live-host evidence.
