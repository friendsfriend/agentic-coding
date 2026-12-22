---
name: opencode-git-delivery
description: Offer complete review and Git delivery plans for completed work.
---

Use this before committing, pushing, merging or opening a review request. It
grants no permissions; do not perform an action the developer did not select.

After required checks and independent review, ask one single-select question.
Each option is a complete plan: review path, ordered Git actions, named branches
and destinations, and stopping point. Recommend one. Generate plans for the
actual checkout, task, permissions and workflow; always account for local
developer review, PR/MR review and no human review. Explain any unavailable
path instead of offering an invalid plan. A missing, canceled or ambiguous
answer grants no authorization.

Examples, not a fixed menu (substitute actual branches; add other safe plans):

- Local review → if accepted, commit feature, squash into local `main`, push `main`.
- PR/MR review → commit, push feature branch, open request against `main`; no integration.
- No human review → commit and push current branch directly; no merge.
- Local review → if accepted, commit and push current branch directly; no merge.
- No human review → commit feature, squash into local `main`, push `main`.
- No human review → leave changes uncommitted; no staging or publication.

For local review, freeze the exact candidate and run `developer_review` in its
checkout. Allow only read-only Git inspection before `accepted`: no staging,
commit, merge, push or other Git mutation. Any other result stops delivery and
leaves the tree and index untouched by delivery. Return findings to the
implementer. After an in-scope repair, rerun required checks and review the new
candidate; resume the same plan only after acceptance. Ask for a new plan if
the scope, risk or plan changes, not for routine step confirmations.

Selection explicitly authorizes only the disclosed actions, subject to all
applicable gates. A review label alone authorizes none. PR/MR review ends at
the request, never at merge. Preserve feature-owner publication and parent
integration/request ownership. Offer local squash for a verified feature when
applicable; verify the combined result before committing it.

Preserve unrelated work and staging. Include exact publication disclosures in
the plan where known: branch, remote, exact outgoing commits against a verified
remote baseline (flag pre-existing commits), and for a request the exact source
head, destination repository/base and existing-request handling. Revalidate
before publication. If the exact payload is not known until after a commit or
integration, label publication as conditional in the plan and ask only for
the outstanding exact-payload consent at that point. Changed payloads or remote
state require fresh consent. Never rewrite history, force-push or perform an
unselected action. If unsafe or ambiguous, stop and report what remains.

If a PR is created or updated during the interaction show it using the browse tools for the user if not already shown.
Also verify the pipeline succeeds by creating an automation that checks the status. 
This should not need an agent ping on each check. 
Only if the pipeline finished fully the agent needs to be notified.
Once the pipeline finishes successfully and a deployment is available, ask the user if it should be deployed to dev for testing. 
If he agrees, trigger the deployment via browse in the pipeline.
Create an automation to watch the merge status of the merge request. Once it is merged offer a multi-choice selection for:
* Deploying the resulting pipeline (if deployment is available, offer one option per stage) -> If chosen add an automation to wait for the success of the pipeline and trigger the deployment
* Cherry picking and deploying the commit to quality (if deployment is available, offer one option per stage) -> If chosen cherry pick, push and add an automation to wait for the success of the pipeline and trigger the deployment
* Cherry picking and deploying the commit to the latest release branch(if deployment is available, offer one option per stage) -> If chosen cherry pick, push and add an automation to wait for the success of the pipeline and trigger the deployment

