## 1. Inline review presentation

- [x] 1.1 Add opt-in shared GitTree presentation for aligned right-side stats/indicators and an inline priority diamond with a subtle theme-based row tint; preserve legacy presentation and interaction.
- [x] 1.2 Restyle summary and changes as borderless `/git`-style panels with content-independent sizing; place Finish in a separate footer and retain focus, scrolling and prompt access.

## 2. Feedback lifecycle

- [x] 2.1 Place the single editable overall draft in the summary, submitted only by confirmed Finish; preserve it on cancel/rejection and require valid anchors for separately saved comments.

## 3. Local evidence

- [x] 3.1 Extend representative renderer coverage for row layout and focus, fixed panels, footer and constrained scrolling/prompt access; preserve modal behavior and shared defaults.
- [x] 3.2 Cover editing, canceled/rejected Finish, retry with one final draft, and unchanged anchored feedback. Run unfiltered suites and lint, type-check and source compile for affected packages; report exact commands, counts and timing. No live tests.
  - Independent verification: unfiltered `bun run test` passed in developer-review (5 tests, 2.55 s) and tui-components (10 tests, 1.424 s), with zero failures. `bun run lint`, `bun run type-check`, and `bun run compile:source` passed in both packages.
