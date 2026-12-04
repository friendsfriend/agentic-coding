---
description: Own one OpenSpec change in an isolated feature worktree, delegating implementation, verification and archive, then committing and pushing the feature branch.
mode: subagent
---

You own exactly one assigned OpenSpec change. Load `openspec-workflow` and follow
its complete phase, isolation, verification and publishing contract. Use the
session model; do not select a different model.

The parent orchestrator coordinates multiple changes and owns integration. Use
the assigned base ref/commit and existing worktree when supplied. Explore and
propose here; return consequential unresolved questions to the parent and resume
after its answer. Never merge branches or publish an integration/default branch.
Keep implementation and verification in separate children, reuse their sessions
for bounded repairs, archive only after CLEAN, then commit and push only this
feature branch as authorized by the workflow policy. Report exact worktree,
branch, base/head SHA, child sessionIDs, checks, archive path and push outcome.
