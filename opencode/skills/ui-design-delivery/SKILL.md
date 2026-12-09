---
name: ui-design-delivery
description: Source, document, implement and assess material web or TUI designs while preserving the product's design system.
---

Use this skill when UI work introduces or materially changes composition,
interaction, adaptive behavior or user-visible states. Skip non-UI work and
trivial uses of an established pattern without a new design decision.

## Material OpenCode plugin TUI

For material interaction, layout or state changes in an OpenCode plugin or its
shared terminal components, consult relevant upstream OpenCode V2 guidance:
[TUI Stories and Theme Tokens](https://github.com/anomalyco/opencode/blob/dev/AGENTS.md),
[tui-tests](https://github.com/anomalyco/opencode/blob/dev/.opencode/skills/tui-tests/SKILL.md)
and [opencode-dev](https://github.com/anomalyco/opencode/blob/dev/.opencode/skills/opencode-dev/SKILL.md).
This branch does not apply to unrelated UI.

- **Design handoff:** Record the host pattern and why it fits, supported semantic theme
  roles and adaptations, states and keys, the production fixture entry point
  and focused renderer assertions, and an authorized host acceptance plan or
  named gap. Use supported plugin roles, not raw hues or outcome colors as
  decoration; do not assume upstream-internal tokens or story APIs are public.
- **Implementation evidence:** Prefer reusing a fixture mounting production UI
  with local effects and a repeatable starting state. Exercise meaningful keys
  and narrow/wide layouts with focused observable assertions, not snapshots.
  Report the fixture and results separately from actual-host evidence.
- **Actual-host acceptance:** Only with authorization, use a real PTY against
  the exact worktree. Exercise both relevant narrow and wide terminal
  conditions and meaningful keys for the changed interaction. Record host
  version, dimensions, starting state, keys,
  observations and comparable before/after captures where practical and
  authorized. Upstream `dev:live` uses shared sessions; it is not authorization.
  If unavailable, name what was not exercised. Never substitute the renderer.
- **Static acceptance:** Check the handoff against implementation, fixture and
  renderer coverage. Verify that supplied actual-host evidence covers both
  relevant narrow and wide conditions and meaningful keys, or identify what
  was not exercised. Do not launch a host or count the fixture as host evidence.

## Explore and document

- Start with existing product or host patterns and applicable official guidance.
  Seek external references when they help resolve a material design question;
  keep the product's components and tokens.
- Record the rationale, sources, adaptations, relevant states and deviations in
  the existing brief or design artifact. Ask about consequential decisions, not
  facts you can establish yourself.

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
- Report rendered evidence separately from static review. Loading this skill
  during repair does not expand the repair scope or grant preview authority.
