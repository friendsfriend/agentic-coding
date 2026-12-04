## Context

The frozen diff projection emits A, D, T or M; M means modified relative to the frozen review baseline, not a live working-tree or staging flag.

## Goals / Non-Goals

Show review feedback density and explain the status suffix while preserving narrow navigation. Keep existing diff/editor flows and other tree consumers unchanged.

## Decisions

Derive sparse counts by exact frozen path from agent notes and current saved review comments, following the same reactive saved state as the diff. Add an opt-in tree decoration and a muted tree-local legend identifying the glyphs and statuses. Preserve the existing status suffix. Paint the expanded action row with the panel surface without changing shared action behavior or minimized styling.

## Risks / Trade-offs

Reserve space for usable names, prioritize status over optional badges at constrained widths, and avoid horizontal overflow or extra focus stops.
