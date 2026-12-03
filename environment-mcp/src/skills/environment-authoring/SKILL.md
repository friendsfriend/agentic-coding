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

`env_execute` and `env_launch` return an operation receipt immediately. Do not
block the agent session on a build or start when other work can proceed. When a
bounded wait is genuinely required, call `env_wait` once for that operation; use
`env_operation` for later output and `env_history` for durable summaries.

Do not build a permanent polling loop around `env_wait` or `env_operation`. This
server version does not advertise MCP Tasks or completion events for operations,
so it cannot wake an agent when a build or start finishes. If a host advertises
those mechanisms in the future, prefer host-provided task and event handling
over polling, without changing the ownership and validation rules here.

## References

- [Inventory and reuse](references/inventory-and-reuse.md)
- [Configuration and validation](references/configuration-and-validation.md)
- [Ownership, leases and readiness](references/ownership-and-readiness.md)
