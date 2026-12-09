## Context

The existing workspace feed projects allowlisted terminal outcomes. Its retention check is not the fixed-scope `env_operation` authorization check. Existing agent completion messages already inspect an authorized receipt on the wakeup path.

## Goals / Non-Goals

Open the exact receipt and explain failures without remediating them. No new tools, polling, events, or changes to acknowledgment, readiness or runtime authority.

## Decisions

- Use the existing native dialog contract and reuse the receipt presentation where practical. Do one exact read through the existing registry-backed UI API on explicit activation, not via History. Validate returned identity; never display results after the initiating workspace/session changes or the dialog closes. Do not fetch foreign or known expired rows. Do not infer repository/scope access from a notification ID.
- Share a pure allowlisted category and observational guidance rule for sidebar errors and existing agent notifications. Use source-owned structured facts, never free-text pattern matching. Reuse existing refusal guidance where applicable without changing structured configuration-busy behavior. Keep the public push event and its replay semantics unchanged; store only bounded optional diagnosis metadata, with legacy records falling back to unknown.

## Risks / Trade-offs

- Retained receipts can be inaccessible in the fixed scope: render the same neutral unavailable outcome and leave acknowledgment independent.
- Navigation races can surface old details: tie the read and displayed content to its initiating workspace/session and unmount cleanup.
