---

name: environment-authoring
description: Reuse-first guidance for onboarding applications and targets through Environment MCP without duplicating infrastructure, reconfiguring shared services or claiming ownership that the controller does not have.
---

# Environment authoring

Use this skill when an application needs a target, dependency, service binding,
network relationship or validation step in Environment MCP. The default is to
reuse infrastructure that is already configured, authorized and healthy. New
infrastructure needs a concrete compatibility gap or an unmet need that existing
resources cannot satisfy.

This skill is guidance only. It grants no execution authority, approval,
credential access or permission to change another server or another team's
resources. Tool calls remain subject to the host's authorization, and
`env_execute` and `env_launch` are direct execution paths in this server
version.

## Working rules

1. **Inventory before authoring.** Read the current configuration, routes and
   owned state before proposing a change. Use `env_list`, `env_services`,
   `env_status`, `env_history` and `env_workspaces`; do not infer readiness,
   ownership or secret values from names.
2. **Prefer a supported existing dependency.** Reuse a service only through its
   declared mechanism: `requires` with the correct lifecycle in raw v2
   configuration (`dependsOn` is the normalized catalog/tool field name), a
   configured `serviceBindings` entry, `networkFrom` for a network-only target,
   an authorized prerequisite target, or an existing application target.
3. **Justify new infrastructure.** Create or start something new only when the
   existing inventory is incompatible, unavailable, lacks the required runtime
   or network contract, or no authorized connection exists. State what was
   checked and why reuse is not possible.
4. **Keep ownership boundaries.** Shared and external services are never
   stopped, reconfigured, adopted or deleted merely to make application setup
   quieter. Only resources recorded as owned by this controller may be cleaned
   up, and only through the exact owning operation or lease release.
5. **Use the real contract.** These instructions follow the current schemas and
   tool names. Do not invent tool aliases, config fields, service federation or
   readiness guarantees. If a contract is missing, report the gap rather than
   guessing.
6. **Report evidence honestly.** A dispatched operation is not a completed
   application. Separate engine observation, application readiness, logs and
   telemetry, and say which source established each claim.

## Working sequence

1. Discover the repository workspace family with `env_workspaces` when the
   directory or worktree selection matters.
2. Read applications, targets and dependencies with `env_list`, paging through
   `nextOffset` until complete.
3. Read configured service bindings and controller-wide shared state with
   `env_services`. Treat an absent binding as unknown, not as permission to
   attach by container name.
4. Inspect the current scope and owned resources with `env_status`; use
   `env_history` and `env_operation` for durable receipts and bounded live
   output.
5. Decide between reuse, an authorized prerequisite start, and a genuinely new
   resource. Explain the decision before writing configuration.
6. Author configuration through the preview/confirm flow, then validate with a
   target execution and bounded observation.
7. Never make cleanup of a borrowed service part of application setup.

## Asynchronous work

Shared execution mode supports the negotiated MCP Tasks and Events extensions;
direct read-only stdio does not. The `--connect` bridge forwards the shared
server's capabilities. Discover what the connected server and host support
rather than assuming every host can consume these extensions.

1. **Watch before dispatch.** Establish a host event
   watch for `environment.operation.settled` before calling `env_execute` or
   `env_launch`. Use an authorized repository filter if needed; the new operation
   ID is not available until admission. Let the host retain the active cursor.
2. **Submit once, retain the handle.** Use an idempotent `requestId`. A client
   negotiating Tasks can receive a task handle; other clients receive an ordinary
   operation receipt immediately. Do unrelated work instead of blocking the
   session or building a permanent polling loop.
3. **Read the authoritative result.** On completion, use `env_operation` or, on a
   Tasks-capable host, `tasks/get`. Events summarize outcomes but do not contain
   full results or grant execution or cleanup authority. A completed task can
   contain a failed tool result; inspect the receipt, not just the task status.
4. **Resume safely.** The host should deduplicate event IDs and resume from its
   saved cursor. A null cursor starts from now and cannot recover an earlier
   completion. If replay reports `truncated: true`, re-read authoritative state
   with `env_operation` or `env_history` rather than assuming no events occurred.
5. **Require host event handling.** If the host cannot establish the watch, report
   the integration gap before starting work that requires a completion wake-up.
   Do not replace events with a wait tool, scheduled status checks or a polling
   loop. `env_operation` and `env_history` remain immediate inspection tools for
   event-triggered result retrieval, explicit user inspection and replay recovery.

Task cancellation is cooperative and never authorizes stopping borrowed/shared
resources. Disconnecting does not cancel admitted work. Durable handles do not
mean interrupted execution resumes after a controller restart; inspect the
receipt before retrying. An operation settling is not ongoing application health
monitoring: report readiness only from the receipt's declared source.

The host adapter also watches `environment.runtime.exited` for owned shell and
container runtimes started by the session. After an unexpected-exit notice,
inspect `env_operation.runtimeExits`, current state and retained logs. Planned
stops should stay quiet. Never restart, adopt or clean up resources merely because
an exit event arrived. A controller restart or lost observer is unknown, not
proof of an application crash; absence of an event is not a health guarantee.

## References

- [Inventory and reuse](references/inventory-and-reuse.md)
- [Configuration and validation](references/configuration-and-validation.md)
- [Ownership, leases and readiness](references/ownership-and-readiness.md)
