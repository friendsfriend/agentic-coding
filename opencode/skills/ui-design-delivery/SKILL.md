---
name: ui-design-delivery
description: Source, document, implement and assess material web or TUI designs while preserving the product's design system.
---

Use this skill when UI work introduces or materially changes composition,
interaction, adaptive behavior or user-visible states. Skip non-UI work and
trivial uses of an established pattern without a new design decision.

## Explore and document

- Find applicable official product design guidance first. Inspect existing host
  components, tokens and analogous screens. Where that guidance does not cover
  a composition or adaptive interaction decision, consult the relevant official
  [Google Material 3 guidance](https://m3.material.io/).
- Choose the pattern for the user task and surface constraints. The product or
  host components and tokens control appearance; the fallback does not imply
  adopting a library or importing Material styling into the host.
- Record source links, why the pattern fits, local adaptations, relevant states
  (including focus, narrow layout, empty/error states as applicable), and reasons
  for deviations in the change artifacts. Find the references yourself; ask the
  developer only for decisions that materially affect the product or its scope.

## Apply and report

- Read and implement the approved rationale using existing components and tokens.
  Raise consequential gaps or deviations rather than silently redesigning.
- For substantial web work, use Browse against an authorized preview of the
  exact implementation worktree. Exercise wide and narrow layouts and at least
  one meaningful interaction. For TUI work, exercise the actual host TUI in the
  exact worktree and preview or capture it. Do not substitute browser mockups,
  static checks or another checkout for actual rendered evidence.
- Use only authorized local preview paths; for environment-managed execution,
  pass the configured repository and explicit worktree. Never broaden permissions
  or use live services. Report the surface, worktree, conditions, interaction and
  observed result; label unavailable or unexercised coverage explicitly and do
  not claim rendered acceptance for it.
- Report rendered evidence separately from independent static verification.
  Preserve the generalist and optional accessibility review and the bounded
  same-session repair loop; loading this skill during repair does not expand
  the accepted repair scope or grant preview authority.
