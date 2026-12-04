## Why

Keep the direct above-prompt review, but make it as easy to scan as `/git` and make clear that overall feedback is a single draft submitted only through Finish.

## What Changes

- Use borderless `/git`-style panels with content-independent space and a separate Finish footer.
- Right-align change stats and trailing indicators; place the priority diamond by the filename and tint priority rows without masking selection or focus.
- Move the single overall draft into Implementation summary. Keep confirmation and preserve rejected drafts.
- Leave `/git`, the diff modal, hunk annotations, and anchored comments unchanged.

## Capabilities

### New Capabilities

### Modified Capabilities

- `developer-review`: Refine pending inline review presentation and the single-draft Finish interaction.

## Impact

Developer review TUI, local renderer and workflow tests, and an opt-in presentation extension of the shared Git tree. No `/git` changes or new external dependencies.
