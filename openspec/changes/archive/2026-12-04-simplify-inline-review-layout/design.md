## Context

The inline review measures wrapped content and scrolls the expanded panel under terminal height pressure. The shortcut footer currently participates in both height measurement and keyboard focus.

## Goals / Non-Goals

Simplify expanded layout while keeping the existing content caps, native confirmation, Minimize/Restore, and prompt access. No session protocol, diff UI, or runtime configuration changes.

## Decisions

Use explicit single-row spacers at the two requested boundaries and count them in the expanded content height. Unlike a global gap, this does not change spacing elsewhere. Remove footer rendering and its measurement and keyboard branches rather than hiding a focusable control; leave focus and scrolling for the remaining controls in place.

## Risks / Trade-offs

A mismatched height calculation could hide controls or waste prompt space. Exercise both a fitting review and a short terminal in the local test renderer.
