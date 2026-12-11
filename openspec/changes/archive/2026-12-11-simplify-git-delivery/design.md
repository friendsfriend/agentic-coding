## Context

The previous procedure required constructing a commit from an immutable tree and
advancing the branch in one ref transaction that also verified symbolic HEAD.
Git rejects that transaction, and the procedure forbade ordinary `git commit`.
It also duplicated review and delivery policy across several files. The
developer has explicitly selected a short, judgment-based flow.

## Goals / Non-Goals

**Goals:**

- Keep the delivery skill short enough to load and follow without procedural
  failure modes.
- Offer review paths (PR/MR, developer review, no review) and then offer the
  applicable Git actions.
- Preserve unrelated work, exact push disclosure and consent, no force or
  history rewrite, and fail-closed behavior on ambiguity.

**Non-Goals:**

- Restore automated guarded finalization or the manual receipt fields.
- Change provider tooling, Git semantics or runtime APIs.
- Add a new Git engine.

## Decisions

- Use a 30-line skill: choose a review path, then choose applicable Git actions
  through the question tool. The agent uses judgment about safety.
- Treat review selection as review only. Commit, push, request creation and
  feature-branch publication remain separate actions with separate consent.
- Use ordinary Git commands. The agent verifies the outcome it needs and stops
  on unsafe or ambiguous state rather than following a fixed transaction script.
- Keep the README's exact-push disclosure rule but require a plain fast-forward
  or new branch, with no force or lease path.
- Replace the current guarded-finalization requirement with a general
  fail-closed Git-action requirement; update the routing spec's reference.

## Risks / Trade-offs

- Less prescriptive behavior relies on agent judgment. → The skill keeps
  explicit review choices, push consent, no-force and fail-closed defaults.
- Docs and specs can drift from the simplified flow. → Update all current
  surfaces and the spec delta in the same change.
