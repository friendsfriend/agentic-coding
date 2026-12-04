## Context

The expanded review owns the legend and measures it in its height budget. Shared tree status rendering must remain intact for other consumers.

## Goals / Non-Goals

Correct the review renderer's surface, labels and insets without altering data, interaction, or non-review presentation.

## Decisions

- Paint the existing blank row rather than replacing it with margin or removing it.
- Suppress only M at the review boundary; do not strip source statuses. Remove the legend and its layout reservation, not the remaining status indicators.
- Style label text without replacing interactive controls. Inset the modal header and keybind help locally rather than shifting the diff viewport.

## Risks / Trade-offs

Removing the legend changes available height; check narrow rendering and preserve count/truncation behavior. Verify terminal cell presentation through local renderer tests, not a live preview.
