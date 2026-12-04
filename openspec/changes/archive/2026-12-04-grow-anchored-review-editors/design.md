## Context

The existing shared chrome separates padding from textarea sizing, but both textareas are fixed at one row and the inline editor is mounted after the diff scrollbox.

## Goals / Non-Goals

**Goals:** Share content sizing across editors and put the inline draft, saved note and code in the same scroll flow.

**Non-Goals:** Changing review protocol, keybindings, selection semantics, or draft ownership.

## Decisions

- Use actual textarea wrapping at the available inner width, including terminal cell widths, to determine the 1–3 row viewport. Prefer native visual-line information over counting newlines or duplicating wrapping. Recompute on draft or width changes without remounting or moving the caret, and preserve native caret scrolling. Decorative top and bottom padding is separate and can yield on short screens.
- Insert the editor in the existing anchor grouping, after existing notes at that anchor, at the same frozen endpoint used for saved placement. Reveal it on opening and as needed when its layout changes without stealing ordinary diff scrolling. Keep the existing save/recovery guards and do not key the editor by changing draft content or visual coordinates.
- Use existing theme roles for distinct editing, developer-saved and agent accents; preserve note authorship labels and editing affordances even when a theme renders similar colors.

## Risks / Trade-offs

- Layout/measurement feedback can oscillate or hide the caret: react to meaningful width and visual-line changes and check grow, shrink and overflow through the local renderer fixture.
- Anchored insertion changes subsequent layout coordinates: keep identity tied to the frozen line/range, not display row, and verify save/retry and cancellation behavior.
