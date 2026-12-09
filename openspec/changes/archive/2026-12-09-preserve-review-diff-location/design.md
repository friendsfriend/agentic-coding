## Context

The fixed header truncates the full path from the right; scrolling can hide hunk landmarks and typing replaces the anchor placeholder.

## Goals / Non-Goals

Keep file and comment location legible without changing navigation, editor focus, saves, recovery, protocol, or the prompt return path.

## Decisions

- Adapt the [V2 Diff Viewer pinned file header and FilePath](https://github.com/anomalyco/opencode/blob/bed8b008156e3b8b44360a2753aa587003b7ae49/packages/tui/src/feature-plugins/system/diff-viewer.tsx#L1004-L1046): one fixed row with the basename prioritized, and full path when space permits. Yield parent directories and optional counts before identity and target. Do not import internal host APIs or add rows or focus stops.
- Use existing frozen selection/anchor data for a compact selected hunk/line cue. In the editor, including recovered drafts, show the actual target (both endpoints for ranges). Omit the cue for unanchorable files. Page scrolling is independent: label the selection, not the viewport. Retain existing loading, warning and recovery behavior.
- Follow upstream [stories and theme tokens](https://github.com/anomalyco/opencode/blob/dev/AGENTS.md), [renderer tests](https://github.com/anomalyco/opencode/blob/dev/.opencode/skills/tui-tests/SKILL.md) and [host development](https://github.com/anomalyco/opencode/blob/dev/.opencode/skills/opencode-dev/SKILL.md). Use existing `text.base` and `text.muted` for identity and secondary context, diff roles for counts, and unchanged editor/warning roles.
- Extend `opencode/plugin/developer-review/test/review-story.test.tsx` with realistic long paths and multiple hunks. One focused observable assertion covers basename plus correct target after typing at narrow width; reuse the existing save and focus-return coverage.

## Risks / Trade-offs

- Terminal width can be smaller than the combined cues; use terminal-cell-aware fitting and keep both cues useful without overflow rather than claiming unbounded fit.
- Actual-host acceptance is not authorized. If separately approved, compare identical base and feature states at 60×22 and 120×36 in a real PTY, record host version and captures, and exercise tree open, arrows across a hunk, independent paging, `c`, text, `Enter`, then `Esc` through tree to prompt. Confirm saved-note and prompt context. Report separately from renderer results and independent static review.
