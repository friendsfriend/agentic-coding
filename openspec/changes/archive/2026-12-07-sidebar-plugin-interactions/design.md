## Context

Developer-review tracks mouse over/out and changes the normal button foreground from muted to base text on hover, with owned focus accent taking precedence. Agents owns an input mode and previous focus restoration; Events has a standalone Refresh control, and Environment renders inventory and notifications as adjacent sections in one contribution.

## Goals / Non-Goals

**Goals:** Reuse the foreground-hover convention, preserve meaningful state colors, and let users fold the three requested sections independently.

**Non-Goals:** No shared cross-package runtime module, new global shortcut, settings persistence, Events disclosure, or changes to subscriptions, data or command authority.

## Decisions

- Track hover locally, applying the developer-review foreground treatment where actionable without replacing selected/current styling. Prefer foreground feedback over a background change that competes with selection. Prune hover with hidden controls.
- Use a bold clickable header with a direction glyph and local expanded state. Conditionally render body controls and spacing rather than clipping them. Environment and Notifications are siblings; do not fold Notifications along with Environment. Leave existing independently available palette actions intact, but do not let sidebar keyboard commands target hidden controls.
- Release Agents focus/mode through its existing ownership-aware path before removing content. Guard all focus entry paths while collapsed, and do not blur unrelated renderables or claim focus merely because a section was toggled.
- Keep the Agents second line as one interactive row, with the existing model reveal on the left under the agent name and available active-runtime and tok/s fields right aligned. Reuse existing field visibility and formatting; do not reserve space for an absent field or its suffix.

## Risks / Trade-offs

- Nested text, quick row transitions, and mouse event propagation can affect hover or activate a sibling control → preserve the original activation phases and review interaction at their actual hit targets.
- Hiding a focused panel can strand capture → explicitly unwind owned focus and verify collapse followed by keyboard input and re-expansion.
