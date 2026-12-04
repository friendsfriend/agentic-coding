## Context

The general editor budgets three text rows plus two padded rows; the diff composer budgets up to three text rows without padding. Both already use EditorChrome; saved notes use it too but are not composers.

## Goals / Non-Goals

Center a one-row textarea within three accented rows. Do not change saved notes, diff anchoring, input actions, protocols, or external spacing.

## Decisions

Reuse the presentation-only wrapper and keep multiline content in the textarea's native scrolling viewport, rather than inserting blank lines into the draft. Account for the new height in surrounding layout and reveal logic. When space is too short for the padded layout, prioritize reachable input and existing actions over decoration.

## Risks / Trade-offs

A one-row viewport hides off-caret lines → verify multiline scrolling and fidelity. Padding can clip short layouts → verify short-height access. An apparent centered placeholder does not prove caret position → assert both in rendered tests.
