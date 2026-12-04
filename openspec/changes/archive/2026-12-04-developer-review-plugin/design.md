## Context

V2's pinned TUI SDK offers `session.composer.top` and dialogs, not interactive transcript rendering. Server-owned tool execution and the TUI communicate over public plugin RPC.

## Goals / Non-Goals

Gate agent continuation on explicit developer review. Do not patch upstream, add a GUI client, or infer authorship from Git state.

## Decisions

- Use a separate opt-in package with server and TUI entrypoints. Keep pending reviews in bounded, cancellable server state scoped to the invoking session and worktree; bind writes and finish to the current review identity. The tool awaits the developer rather than generating a prompt or accepting on disconnect.
- Trust authorized OpenCode clients for review actions. Finish is an explicit TUI action, not an agent tool. Public RPC does not prove a human initiated the action; the verdict is a workflow signal, not a security boundary or authorization to merge or publish.
- Resolve feature baseline from authoritative workflow metadata or a full explicit original commit SHA. Never recompute it using moving refs. For direct mode pin current HEAD. Materialize the final checkout (including staged, unstaged and non-ignored untracked changes) without modifying the real index or worktree. Display and anchor comments only against captured data.
- Keep agent cues separate from developer findings. Resolve optional short annotations to actual diff lines and highlight at hunk granularity only. Return paths and old/new line coordinates with inline developer findings.

## Risks / Trade-offs

- Large or unsupported snapshots must be reported explicitly, never treated as accepted or silently truncated. Concurrent capture changes that are detected should fail closed.
- A dirty snapshot can contain unrelated changes; identify its scope without assigning ownership to the agent.
- No live runtime validation is authorized; use local fixtures and pinned API types, and document verification limits.

## Migration Plan

Document opt-in installation and removal; leave existing configuration untouched.
