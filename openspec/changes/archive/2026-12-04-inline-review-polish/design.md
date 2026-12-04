## Context

OpenCode 2.4.3 is the pinned host. In its extracted source, `packages/tui/src/feature-plugins/prompt/footer.tsx` renders the clickable live status including `n subagents`: mouse enter/leave switches `theme.text.muted` to `theme.text.base` and back, without changing layout or background. `routes/session/index.tsx`'s clickable `InlineTool` uses the same foreground transition. `component/prompt/index.tsx` uses a left-only SplitBorder with a tinted accent, a lowered raised surface, and inner padding. These are visual references, not private imports.

## Goals / Non-Goals

**Goals:** Apply these visual states to inline review while keeping sizing, key ownership, input gestures, focus, and confirmation intact.

**Non-Goals:** Changes to native host code, `/git` defaults, diff modal or diff test files, README, snapshot, verdict, theme configuration, or runtime rollout.

## Decisions

- Use muted-to-base foreground on the existing action hitboxes. Keep the existing accent for keyboard focus and clear transitory hover when a control is hidden or disabled; do not borrow the host's mouse activation semantics. Retain the labels and their existing narrow stacking behavior rather than redesigning the action row.
- Opt the inline review into muted-to-base row label hover through GitTree's presentation options. Leave selection cursor/background, priority diamond/tint, and stats colors independent of hover; avoid replacing backgrounds for hover or changing other callers.
- Use presentation-only editor chrome with a left-only prompt-like accent and one blank cell row above and below the textarea. Move the two existing surrounding separators into the chrome rather than adding height or text newlines. Keep the textarea as the focus target and measure its own wrapped text; account for the chrome in constrained viewport reveal where practical. Do not copy agent-specific host tint logic into the plugin.
- Keep the general editor chrome small and reusable within the plugin; the separate diff overhaul can adopt that frame after this change lands. Do not extract modal behavior or edit diff paths here. Coordinate handoff through the parent rather than adding a second competing chrome while the two changes are independent.

## Risks / Trade-offs

- Hover over nested text or disappearing controls can leave stale visual state → cover enter/leave and hide/restore in the local renderer harness where useful.
- Border changes wrap width; chrome can be double-counted in a tiny terminal → preserve existing row budgets, derive width from the actual layout, and cover a constrained viewport without starting a live host.
