# Inventory and reuse

## Read the authorized inventory first

- `env_workspaces` resolves a directory or repository to its canonical Git
  family and reports the primary checkout, linked worktrees and configured app
  associations. It is read-only and does not grant execution authority.
- `env_list` returns configured applications, targets, dependency declarations,
  `executionAvailable` and paging. It is metadata only: it does not expose
  commands, credentials, live readiness or resource handles. Follow
  `nextOffset` until the listing is complete.
- `env_services` returns configured service bindings plus the controller-wide
  shared-service record when execution is available. Observation does not start
  or adopt anything.
- `env_status` reports the current client scope, owned resource identities and
  revision. Borrowed dependencies do not appear in the owned list.
- `env_history` and `env_operation` expose bounded durable receipts and current
  operation output. They do not restore authority or adopt saved processes.

Do not treat a container, database or host name as a supported dependency just
because it exists on the machine. Reuse requires a declared and authorized
contract.

## Decide between reuse and new infrastructure

| Existing state                                                    | Preferred action                                                         | Cleanup authority                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Matching `shared` service is ready                                | Reuse it through the declared dependency or binding                      | Never stop or delete it for application cleanup                       |
| Matching `external` service is ready                              | Reuse it; its lifecycle belongs to its owner                             | Never                                                                 |
| Matching `owned` service is ready and owned by this controller    | Reuse it                                                                 | Only exact controller-owned cleanup after the last reference or lease |
| `shared` service is absent and a configured `start` target exists | Start the declared infrastructure target through normal execution        | Controller-owned shared lifecycle only                                |
| `external` service is absent                                      | Refuse the dependency; ask the owner or provision outside the controller | Never                                                                 |
| Observation is unknown or identity does not match                 | Refuse; do not substitute a different service                            | Never                                                                 |
| No compatible service or binding exists                           | Create or configure a new resource only after explaining the gap         | Own only what this controller creates                                 |

The pure lifecycle decision defaults to `shared`. Raw v2 `environments.json`
targets declare dependencies in `requires`, with exactly one of `app` or `infra`
and an optional `lifecycle` of `shared`, `external` or `owned`. The normalized
catalog metadata and the `env_target_update` input call the modeled dependency
`dependsOn`; do not copy that normalized/tool field name back into raw
`environments.json`.

Missing dependency references and foreign repositories are rejected by the
configuration reader. Unknown fields are not a blanket rejection: unknown
project and environment keys are stripped by the schema, and arbitrary target
keys are retained in the raw target object but ignored by normalization unless
a known field consumes them.

## Check compatibility, not just presence

A service is compatible only when the declared contract matches the runtime:

- Docker service bindings support `kind: "docker-container"` only, with an
  absolute socket, exact container name, image, at least one exact label,
  network name and alias, and `running` or `healthy` readiness. Other service
  runtimes are incompatible in this increment.
- `running` means the container runs; it is not database, application or SQL
  health. `healthy` requires an actual Docker healthcheck.
- A network alias is observed metadata, not proof of DNS reachability or data
  ownership.
- Compose connectivity must be declared in the reviewed Compose source or
  through `networkFrom`, not added by rewriting a borrowed service.
- The target runtime (`shell`, `systemshell`, `docker`, `podman`, `compose`,
  `kubernetes`) and its executable descriptor must itself normalize. A target
  with an `executionIssue` is visible for inspection but is not execution-ready.

When the state is unknown, mismatched or unready, wait or refuse according to
the declared lifecycle. Never mutate an existing service to make it match a
binding.

## New infrastructure needs an explicit reason

Create a new database, broker, network or container only when:

- no authorized existing resource has the required engine, version, protocol,
  network or isolation contract;
- no supported binding or prerequisite can reach the existing resource;
- the owner cannot provide an authorized connection or the resource is absent
  and external; or
- an actual product requirement cannot be met by reuse.

State the check and the gap in the request. Do not create a duplicate service
simply to avoid asking for access, and do not treat "it is easier to create"
as a justification.

## Cross-server reuse

Reuse across MCP servers is allowed only through connections the host has
explicitly configured and authorized for that purpose. There is no automatic
federation, implicit discovery of another server's skills or tools, or authority
to read another server's resources. Ask for the specific authorized connection
and any host approval the target server requires. Do not invent a bridge,
endpoint, credential or ownership transfer.
