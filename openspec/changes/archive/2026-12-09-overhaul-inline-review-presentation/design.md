## Context

The production composer already owns focus transfer, scrolling, draft retention and safe actions. The opt-in tree renderer currently reserves the full label and indentation before permitting feedback metadata.

## Goals / Non-Goals

Improve triage across widths, clarify overview hierarchy and lifecycle, and retain failed submitted feedback after closing its diff. Do not change shortcuts, action safety, prompt return, pinned diff, frozen scope, submission/verdict contracts, or other tree consumers.

## Decisions

Follow the [V2 native diff viewer tree](https://github.com/anomalyco/opencode/blob/65482b93e67aafc6b360623ff8eebb999ae7cb27/packages/tui/src/feature-plugins/system/diff-viewer-file-tree.tsx): cap indentation and reserve trailing status while allowing path truncation. Adapt for distinct agent/developer counts, not upstream review progress. Reserve recognizable label and focus first, then non-M status and the distinct count group, then line totals. Under extreme constraints omit secondary metadata rather than clipping glyphs or merging counts. Preserve directory disclosure.

Use supported public host action/focus, raised, selection, normal and muted roles; no raw hues, warning-as-focus or internal upstream tokens. Keep summary, feedback, changes and actions recognizable in their existing order, including compact Review and empty/busy states. Maintain existing key paths and mouse safeguards.

Distinguish healthy absence (no persistent chrome), empty checkout, initial read failure with the existing Refresh developer review command, stale last-known data after refresh failure, busy actions, and failed saves. Keep cues readable without stealing focus or sending keys to the wrong control. Diff changes are limited to recovery integration and necessary messaging.

Own post-dismissal rejected submissions at the active review/session/location boundary, independent of the dialog lifetime. Capture frozen file, exact anchor/range and submitted text before issuing the write. A late failure in the same active scope can be recovered explicitly via the existing file and recovery flow; it must not reopen a dialog, overwrite newer edits, replay the request, or affect any later dialog. Invalidate recoveries when active review or location/session ownership ends; an unavailable read alone is not proof of replacement. Preserve current in-editor recovery and behavior while saving.

## Risks / Trade-offs

Cell width, not character count, governs metadata. Reuse the production `test/review-story.test.tsx` with local effects: assert wide, ordinary, and constrained/short layout outcomes; navigation, correct diff/return, and prompt/draft retention; reads, retry and busy cues; and rejected comment recovery after close without disturbing a later dialog. Keep independent static verification and fixture render results separate. Actual-host PTY is not authorized and remains unexercised.
