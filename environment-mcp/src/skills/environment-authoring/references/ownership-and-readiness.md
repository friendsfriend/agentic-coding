# Ownership, leases and readiness

## Three ownership classes

| Lifecycle  | Meaning                                                                              | Allowed cleanup                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `owned`    | Created by this controller for the current scope and recorded with an exact identity | Only exact controller-owned resources after the last reference or lease, through the owning operation                     |
| `shared`   | A controller-managed shared service that other scopes or applications may use        | Only the exact controller-started service after the last dependent lease; borrowed/shared resources are never app cleanup |
| `external` | Owned by another person, team or system                                              | Never; reuse or refuse                                                                                                    |

Ownership is not inferred from running state, a familiar name, a matching
network alias or a lease. A service that this controller did not start and
record remains borrowed, even when it is reachable.

## Shared services and leases

A service binding may declare `start: {app, target}`. When the service is
absent, start that configured infrastructure target through the normal direct
execution path. Once the exact container identity matches the binding, the
controller records a controller-wide shared service.

Dependent run operations acquire leases at dispatch. Leases identify the scope,
application, target, optional workspace and issuing operation. Releasing the
last dependent lease stops the exact containers the controller started and
marks the shared service released. `env_stop` on the service owner refuses while
any lease remains. A failed cleanup remains a blocker and a retained lease; it
does not become permission to stop a broader resource.

This lifecycle applies to services the controller started under a configured
`start` target. It is not a way to adopt or take over an existing database. An
external resource never enters this lease path.

## Application cleanup

`env_stop` stops only containers, shell process groups or Helm releases this
scope created for one application instance. Pass `worktree` when the
application has more than one execution workspace, and pass `repository` when
the client is authorized for several repositories. Borrowed services and
volumes never appear in the owned list. A saved PID is never adopted or killed
after restart; only a live handle owned by the current controller can be
stopped.

`env_logs`, `env_telemetry` and `env_container_stats` are observation only.
They do not restore a handle, prove application health or create cleanup
authority. Output from a stopped operation remains historical and redacted.

## Workspace retirement

`env_workspace_retirement` is a read-only preflight. It reports dirty and
untracked files, active operations, exact owned resources, shared-service leases,
commit-retention uncertainty and blockers.

`env_workspace_retire` releases only exact resources and leases owned by one
execution workspace instance, then reports whether host-native worktree removal
is safe. It never removes the worktree, deletes a branch, commits, pushes or
stops borrowed/external resources. The host adapter owns session departure and
native removal. If cleanup fails, the failure remains a blocker; do not report
the workspace as retired.

## Readiness is sourced

`env_list` and execution receipts name the readiness source. `docker-running`
and `podman-running` are engine observation, not application health. Endpoint
readiness requires declared loopback `endpoints` plus matching
`endpointServices`; a missing probe or ambiguous selector is `unknown`, not
success. `helm-deployments` proves Deployment availability, not every endpoint.
Process ready text proves only the declared observation.

## Asynchronous operations and future task support

`env_execute` and `env_launch` return an operation receipt immediately. Continue
other work while the operation runs. Use `env_wait` for one bounded wait where
the next step truly depends on settlement, then `env_operation` or
`env_history` later. Do not use a fixed polling loop as the permanent workflow.

This server version does not advertise MCP Tasks or operation-completion events,
so an agent cannot rely on a server wake-up. If a future host advertises those
features, use them for scheduling and wake-up while keeping the same ownership,
authorization and readiness rules. Never let a task result or an event payload
imply ownership of a borrowed service.
