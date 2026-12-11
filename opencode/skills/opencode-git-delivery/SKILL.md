---
name: opencode-git-delivery
description: Offer review choices and applicable Git actions for completed work.
---

Use this before committing, pushing, merging or opening a review request. It
grants no permissions; do not perform an action the developer did not select.

After checks and any independent review the work needs, ask via the question
tool which review path to use:

- **MR/PR creation** — review the change in a PR/MR; the prerequisite commit,
  push and request creation are separate Git action choices.
- **Developer review** — run `developer_review` in the candidate checkout.
- **No review** — proceed without a human review.

Selecting a review path does not authorize a push, request creation or
feature-branch publication; a feature push belongs to its workflow.

For developer review, freeze the exact candidate and treat only `accepted` as
approval. Cancellation, an invalid request or an unavailable tool is not
approval. A failed review with findings returns to the implementer; a changed
candidate needs a new review.

After a successful review or no review, offer the applicable Git actions via the
question tool: commit, push, create or update a PR/MR, merge locally, or leave
the work unchanged. Use judgment about what is safe and applicable. For a
verified feature, include local squash integration when it applies.

Preserve unrelated work. Do not commit automatically. Before pushing, show the
exact outgoing commits and destination and get consent for that payload. Never
rewrite history, force-push or perform an unselected action. If an action is
unsafe or ambiguous, stop and report what remains.
