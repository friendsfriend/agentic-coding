## Context

The historical modal owned every row; the pinned OpenTUI 0.9.9 native diff has no public arbitrary-line insertion API. Disposable tests demonstrated segmentation at exact anchors, native numbering, normal-flow notes, cue channels, and scrolling after resize.

## Goals / Non-Goals

Keep native unified code rendering and accurate frozen review anchors; make navigation, notes and comment entry readable. No split view, virtualization, private APIs, composer edits or authority changes.

## Decisions

Use minimal native segments separated by normal-flow notes and explicit hunk/patch landmarks. Keep original coordinates and match exact path/old/new tuples; preserve headers, metadata and EOF markers explicitly where native rendering omits them. Keep active and priority styling independent. Scroll the active anchor and adjacent note in the shared viewport using laid-out positions rather than guessed wrapping. Reuse EditorChrome through its existing interface without depending on vertical padding. Preserve existing modal and authority guards. Keep diff code in extracted modules; restrict shared TUI edits to diff-specific seams. Parallel polish owns InlineReview, EditorChrome internals and its existing dialog tests; sequence and verify combined later.

## Risks / Trade-offs

Dense notes increase native renderables and may affect syntax highlighting across cuts. Native unified context displays the new number; preserve both in the exact anchor and identify them in comment UI. Test representative sparse and dense cases locally without live infrastructure.
