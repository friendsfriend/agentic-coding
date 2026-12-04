## Context

The merged foundation supplies private Solid TSX and explicit caller colors, focus and callbacks. The renderer is owned by OpenCode. The extension adds generic controls without changing the existing API or mounting a renderer.

## Goals / Non-Goals

**Goals:** Reusable list navigation, status and detail formatting, output viewing and action presentation with predictable state ownership.

**Non-Goals:** Application adoption, domain taxonomies, log collection or retention, keybinding registration and dialogs.

## Decisions

- Use stable caller IDs and controlled selection instead of storing an index as authoritative state. Report selection and activation separately through focus-gated Up/Down and Enter. Mouse gestures do not select or activate rows; native text selection and scrolling remain available.
- Use bounded native scroll viewports for variable-height rows and output instead of requiring a fixed number of visible lines. Following is opt-in and caller controlled, with manual scrolling available when off.
- Reuse structural caller-supplied colors without adding required fields to the existing palette. Status is expressed as a caller label with a caller-chosen color treatment, not inferred from a predefined vocabulary.
- Render the footer and shortcut hints as display metadata. The host remains responsible for binding keys, dispatching actions, and invoking dialogs. OpenTUI 0.9.9 does not expose a public mouse gesture hook that observes uncaptured releases outside a control, so neither the list nor the footer tracks mouse presses or attempts click activation.

## Risks / Trade-offs

- Layout and input interactions can differ from static output → exercise selection visibility, output scrolling and focus in the local OpenTUI test renderer.
- Unbounded log histories can grow rendering costs → callers choose the retained content; the viewer does not accumulate history.

## Migration Plan

Additive source exports only. Existing consumers require no changes.
