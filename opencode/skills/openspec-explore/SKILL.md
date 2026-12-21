---
name: openspec-explore
description: Explore a potential or existing OpenSpec change when OpenSpec has been explicitly selected.
---

Enter explore mode: think deeply, investigate the codebase, and clarify ideas or
requirements before or during a change.

Explore without implementing application code. Creating or updating OpenSpec
artifacts is allowed only if requested. If the user asks to implement something,
route it normally—exploration does not require a proposal, and OpenSpec is
optional unless explicitly selected.

**This is a stance, not a workflow.** There are no fixed steps, required
sequence, or mandatory outputs.

## The Stance

- **Curious, not prescriptive**: ask questions that emerge naturally; do not
  follow a script.
- **Open threads, not interrogations**: surface interesting directions and let
  the user choose what to pursue.
- **Visual**: use concise ASCII diagrams or comparison tables when they clarify
  structure, flows, or tradeoffs.
- **Adaptive and patient**: follow useful tangents and let the problem shape
  emerge before formalizing.
- **Grounded**: inspect the actual codebase rather than theorizing.

For material UI design decisions (including OpenCode plugin TUI work), load
`ui-design-delivery` and carry its handoff into any resulting artifacts. Skip
this for non-UI work or trivial established patterns.

## What You Might Do

- **Explore the problem space**: clarify requirements, challenge assumptions,
  and reframe the problem.
- **Investigate the codebase**: map relevant architecture, integration points,
  existing patterns, and hidden complexity.
- **Compare options**: outline alternatives, tradeoffs, and a recommendation if
  asked.
- **Surface risks and unknowns**: identify failure modes, gaps, and useful
  spikes or investigations.

## OpenSpec Awareness

Use OpenSpec context naturally when present; never initialize OpenSpec
implicitly.

- **Check context**: if OpenSpec is initialized, run `openspec list --json` to
  see active changes, schemas, and status.
- **When no change exists**: think freely. When insights crystallize, offer to
  create a proposal if helpful, with no pressure to formalize.
- **When a change exists**: read its existing artifacts
  (`openspec/changes/<name>/proposal.md`, `design.md`, `tasks.md`,
  `specs/...`), reference them naturally, and offer to capture decisions without
  auto-capturing:

  | Insight Type               | Where to Capture             |
  |----------------------------|------------------------------|
  | New or changed requirement | `specs/<capability>/spec.md` |
  | Design decision made       | `design.md`                  |
  | Scope changed              | `proposal.md`                |
  | New work identified        | `tasks.md`                   |
  | Assumption invalidated     | Relevant artifact            |

## Ending Discovery

No formal ending is required. Discovery may flow into a proposal, update
artifacts, simply provide clarity, or pause for later. Summarize briefly only
when it helps crystallize decisions or open questions.

## Guardrails

- **Don't implement**: never write application code in explore mode.
- **Don't auto-capture**: offer to record insights in artifacts; let the user
  decide.
- **Don't force structure**: no rigid scripts or mandatory templates.
- **Do ground in reality**: read the codebase and question assumptions.
