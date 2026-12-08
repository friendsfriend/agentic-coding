## Context

The native OpenSpec workflow coordinates Explore, Apply, independent verification and archive. OpenCode skills are distributed through the repository's existing asset installation path. This change alters agent guidance, not a rendered product surface.

## Goals / Non-Goals

**Goals:** Make source selection, design rationale and rendered acceptance explicit for applicable UI work.

**Non-Goals:** Replace product components, add dependencies, redesign an app, install globally, or expand preview permissions.

## Decisions

- Put shared instructions in `ui-design-delivery`; use explicit conditional skill loads during Explore and in the Apply handoff/agent instructions, including resumed or direct Apply with applicable artifacts. Use brief, conditional artifact rules rather than a universal checklist.
- Designated product guidance takes priority; use official Google Material 3 documentation at `https://m3.material.io/` where canonical composition/adaptive interaction guidance is otherwise missing. This is a source-selection policy, not a design reference for this workflow-only change. Existing product/host components and tokens control appearance. The agent finds references; the developer resolves only consequential product decisions.
- For substantial changes, the delivery side exercises authorized exact-worktree Browse previews at wide/narrow sizes and a meaningful interaction, or captures the actual host TUI. Keep evidence and gaps separate from independent static verification. Preserve generalist/optional accessibility review and the bounded same-session repair loop.

## Risks / Trade-offs

Preview access is not universal; record unavailable or not exercised rather than implying acceptance or substituting a mock. Skip the added process for non-UI and trivial established-pattern work.
