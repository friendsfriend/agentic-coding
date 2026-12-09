## Context

Explore and Apply already invoke `ui-design-delivery`. Developer review's renderer test mounts the registered production slot and supplies local RPC and modal keymap substitutes; shared presentation tests already cover primitives. A second end-to-end simulation or preview application would duplicate coverage and increase cost.

## Goals / Non-Goals

Make material plugin TUI decisions traceable from Explore through Apply and independent acceptance. Demonstrate with developer review, a frequently changed keyboard-driven surface. Do not restyle production, add dependencies, touch installations or run a live host.

## Decisions

- Put the trigger and required handoff fields in the distributed skill and explicitly carry them into the actual independent verification path. Add scoped direct-work discovery if appropriate. A detached reference alone would not reach future implementers.
- Use upstream dev [TUI Stories and Theme Tokens](https://github.com/anomalyco/opencode/blob/dev/AGENTS.md), [tui-tests](https://github.com/anomalyco/opencode/blob/dev/.opencode/skills/tui-tests/SKILL.md), and [opencode-dev](https://github.com/anomalyco/opencode/blob/dev/.opencode/skills/opencode-dev/SKILL.md). Prefer supported semantic roles over upstream-only APIs: base/muted text, raised surfaces and diff indicators fit review; outcome colors are not generic accents. Document existing mismatches rather than importing internal schema or restyling.
- Adapt the story convention to a repository-local renderer fixture mounting production UI; reuse the existing scenario/harness and make meaningful states and keyboard entry/exit discoverable. Check a targeted width-sensitive or keyboard invariant without repeating the full scenario or using snapshots. Upstream StoryFooter/registry are not plugin APIs.
- Real PTY evidence is a separate acceptance channel. Record matching before/after conditions when authorized and applicable; upstream `dev:live` is a shared-session path, not authorization here. This change has no authorized actual-host preview.

## Risks / Trade-offs

- Fixture keymaps and colors do not prove host behavior → name the evidence gap and keep reviewers static.
- Workflow overhead for unrelated changes → walk through a material plugin change, unrelated material UI and trivial/non-UI work against actual entry points.
