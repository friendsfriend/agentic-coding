## Context

This follows the archived `tune-inline-review-controls` change. OpenTUI 0.9.9 does not expose a click or pointer capture API that guarantees a matching release reaches the press target. The draft already uses public primary press handling.

## Goals / Non-Goals

**Goals:** Make finishing discoverable and give the prompt more room on demand without resolving the review.

**Non-goals:** Change RPCs, scope, modal behavior, click-to-type, content caps or preview configuration.

## Decisions

- Use explicit primary press and focused Enter via public renderable APIs, not a release tracker. Keep activation separate from focus transfer: prevent mouse autofocus and do not claim prompt input on Restore. When minimizing an owned review control, release review focus using the existing ownership conventions; provide a keyboard route to Restore.
- Keep Finish on the existing confirmation, busy, scope and transactional draft path. Remove the unsupported `f` binding and hint rather than diagnosing live host key routing in this change.
- Keep minimized state local to the pending review. Hide panels without resetting the editor or changes tree state; on restore recalculate layout as necessary. Keep action controls reachable without increasing the content caps or compromising prompt reachability.

## Risks / Trade-offs

The developer explicitly approved that a drag starting on an action activates it on press. Finish still requires a separate confirmation; Minimize and Restore are reversible and never send a verdict.
