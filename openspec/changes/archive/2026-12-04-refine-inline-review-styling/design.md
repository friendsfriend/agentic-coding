## Context

InlineReview already has a bounded viewport, focus management and an identity-keyed draft; the bottom feedback panel combines the input and Finish. Shared GitTree defaults to adjacent counts and a trailing marker. `/git` has its own tree and uses raised, borderless panels with focus-aware headings and trailing metadata.

## Goals / Non-Goals

**Goals:** Match those `/git` presentation conventions while preserving direct mounting, prompt access, and the draft-safe verdict path.

**Non-Goals:** Changing `/git`, redesigning the diff UI, or changing anchored comments and review snapshot semantics.

## Decisions

- Keep the shared GitTree rather than importing `/git` internals or forking keyboard behavior. Add a narrowly opt-in row presentation for right alignment, an inline file marker, and theme-driven row backgrounds. Preserve the existing default. As width shrinks, truncate long labels rather than wrapping or displacing the trailing stats; preserve priority cues where space permits. A focused selected priority row must remain distinct from a priority row at rest.
- Use raised base backgrounds, compact headings and consistent horizontal padding from the `/git` styling vocabulary. Size panels by terminal geometry, not content count, summary length, fold state, or input text. Keep the bounded scrollable composition including access to the footer in short terminals; neither tall content nor footer placement may crowd out the composer prompt.
- Relocate the existing single draft editor to the summary and leave Finish as its only submission path, outside both panels. An editor key may advance focus, but must not submit or append feedback. Retain the identity-bound confirmed action and existing atomic finish-with-draft path rather than issuing a comment followed by Finish. Confirm cancellation, rejection and retry leave one editable draft until success. The separate comment operation currently accepts an absent anchor; require a valid anchor before storing a comment so it cannot append overall notes alongside the draft. Keep anchored behavior and the RPC payload shape unchanged.

## Risks / Trade-offs

- Nested scrolling and focus visibility at small dimensions → preserve access to all controls and verify a constrained renderer scenario.
- Long nested file labels and selected priority rows → exercise alignment, adjacency, and focus styling through representative renderer checks rather than relying on internal layout props.
