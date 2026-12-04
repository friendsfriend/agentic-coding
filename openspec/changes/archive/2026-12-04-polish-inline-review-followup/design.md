## Context

The composer-mounted review has an existing scroll budget, action handlers, and feedback chrome. The diff view is separate in behavior even where it shares a source file.

## Goals / Non-Goals

**Goals:** Adjust inline labels, alignment, spacing, and feedback focus without changing input behavior.

**Non-Goals:** Diff presentation, message routing, native confirmation, config, or live smoke tests.

## Decisions

Keep the existing action hit targets and handlers bound to their labels. Align the expanded actions to opposite edges and the minimized action to the right; retain constrained access rather than forcing both labels onto an insufficient row. Include explicit spacing in the existing content-height budget instead of introducing a fixed-height panel. Use the existing accent as the feedback focus cue without recoloring the editor background on focus.

## Risks / Trade-offs

- Extra rows can clip controls in constrained terminals → exercise scrolling, focus, and prompt reachability in the renderer harness.
- Growing the label containers could grow their clickable area → keep empty layout space inert.
- The paused diff spike shares the plugin surface → limit changes to inline review hunks and report any file overlap for integration sequencing.
