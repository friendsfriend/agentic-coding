## Context

Native OpenCode policy lives in versioned agent prompts and the OpenSpec workflow skill. The dashboard delivery engine is separate.

## Goals / Non-Goals

- Separate local retention, local integration and remote publication.
- Preserve existing user edits and verify the actual combined integration diff.
- Do not add a Git engine or PR/MR workflow.

## Decisions

- Capture repository identity and checked-out branch (or detached state) at launch before delegating, and retain that identity in the ledger. Local integration is an explicit opt-in for the captured branch, not the current/default branch at completion.
- Integrate one reviewed, archived feature SHA at a time into a clean target via a staged squash; confirm target identity and pre-integration SHA, review/check the combined diff before committing, and recheck identity and contents before finalizing. Preserve and report pending failures rather than silently discarding work.
- A workflow may commit on its dedicated branch after archive but may publish only on explicit request. The parent owns any target publication and asks separately. For any push show the branch, remote/destination and the full outgoing commit list against a verified remote baseline, explicitly identify pre-existing outgoing history and stop/reconfirm on ambiguity or changes; never force-push.
- Direct work offers three choices after checks, defaults to no Git mutation, and commits only owned hunks. Refuse when staging/committing cannot safely exclude existing user work, including pre-staged changes.
- Bind local commit objects to the approved tree and exact parent and advance only the expected branch by compare-and-swap. Preserve index/worktree state and stop if required safety or repository policy cannot be honored.
- Accept a squash candidate only from a proven successful operation, not a conflicted or unknown index. Verify the exact candidate tree in isolation before committing.
- Bind an authorized remote update to the approved old tip or absence with compare-and-swap and independently prove fast-forward or creation. An exact lease is a concurrency guard, not authorization to rewrite history.

## Risks / Trade-offs

Squash history lacks feature ancestry; the ledger retains feature SHA, original target SHA and resulting commit SHA. Markdown defines policy, not executable enforcement; verify via independent static review, not live model runs or publication.
