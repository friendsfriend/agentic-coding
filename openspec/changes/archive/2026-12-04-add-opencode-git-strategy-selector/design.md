## Context

Git delivery policy is expressed in the native agent and workflow skill. The live built-in `question` tool exposed to this session accepts `questions: [{ question, header, options: [{ label, description }], multiple? }]`, with a short header of at most 30 characters and a host-provided free-form option. Use one question with `multiple: false`; do not assume extra fields from another client or invent a return format.

## Goals / Non-Goals

**Goals:** Make the three-way choices explicit and preserve separate ownership and consent for writes.

**Non-Goals:** No custom selector, dashboard, tool, permission changes, or remote merge.

## Decisions

- Parent presents choices and owns request creation only; feature workflow alone owns any feature push using existing exact consent, graph, and lease checks. If it cannot resume safely, stop. A selection does not authorize an undisclosed write.
- Support unambiguous same-project review paths using existing authorized tools: GitHub CLI `gh pr create` with explicit repository, base, and `--head` (documented by installed CLI help to skip implicit push/fork); GitLab MCP `list_merge_requests` (paginate), `get_merge_request` if needed, and `save_merge_request` without IID for creation. Prove provider/host binding; omit unsupported or ambiguous review paths. No authentication or permission changes.
- Disclose the exact request target and existing-request handling. Reuse an exact existing open request by reporting its URL, without edits; stop on conflicts or uncertain state. Verify remote head and target, and recheck just before create. Never retry a failed or uncertain write automatically; use read-only reconciliation and report local, pushed, and request outcomes separately.

## Risks / Trade-offs

Native tool availability varies. Use explicit text choices when unavailable, and treat cancellation or unclear input as no action. Provider create tools take branch names, not an atomic head SHA guard; recheck and report any observed drift rather than trying to repair it with another write.
