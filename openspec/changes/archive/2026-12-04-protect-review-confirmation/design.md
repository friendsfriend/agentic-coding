## Context

The immediate predecessor f7f3809 exposed focused navigation `f` only. Earlier 90ccdb8 used `onMouseUp` for visible Finish, and the redesign used `primaryClick`, opening on release. The action row changed the opening boundary to down. OpenCode v2.4.3 (`4e517ca4987fd57daffef1b47dd16c31c165b114`, `packages/tui/src/ui/dialog.tsx`, `ui/dialog-confirm.tsx`, `plugin/api.tsx`) mounts a native overlay whose backdrop and confirmation buttons act on up; the public dialog API exposes no gesture suppression option.

## Goals / Non-Goals

Keep native confirmation, keyboard activation, scope and draft safety. Do not change host configuration, other review dialogs or Minimize/Restore behavior.

## Decisions

Restore the historical Finish release boundary using public OpenTUI events. Prevent down autofocus as today; on eligible primary release stop propagation before opening the native confirmation. OpenTUI hit-tests before dispatch and does not re-hit-test the now-open dialog for that up. Reject releases outside the current control bounds, selection releases, and captured drag releases even inside Finish. In pinned OpenTUI, public `drag-end` is followed synchronously by the captured `up`, including a synthetic `up` at the last drag cell on capture loss. A normal captured drag release can also dispatch public `drop` followed by a hit-tested `up`. Finish consumes the next paired `up` before other guards when it observes either event; a microtask only clears an unmatched marker. A genuine click later in the same input batch remains eligible. Use no retained press state, global interception, timer, or delayed dialog opening. Preserve focused Enter handling unchanged.

## Risks / Trade-offs

A tracker-free release target is not a same-target click guarantee. An eligible release delivered over Finish can open the dialog but cannot itself choose a verdict. Verify the press-time regression and the release boundary with the real local OpenTUI harness and representative source-backed overlay handlers; a deferred promise alone cannot reproduce hit testing. Stop if evidence does not establish a safe boundary.

## Migration Plan

None.
