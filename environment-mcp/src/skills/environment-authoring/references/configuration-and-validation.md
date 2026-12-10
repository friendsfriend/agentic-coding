# Configuration and validation

<!-- Temporary developer-review fixture: first hunk, near the start of the file. -->

## Preview, digest and confirm

The configuration tools are intentionally two-step. For every mutation:

1. Read `env_config_revision` and keep its digest.
2. Call the mutation without `confirm` (or with a different `expectedDigest`)
   to receive the exact intent digest and next revision. This is a preview and
   writes nothing.
3. Re-read the revision if the preview shows it is stale.
4. Call the mutation again with the exact `expectedDigest` and `confirm` to
   apply it.

If the revision changed between preview and confirmation, stop and preview
again. Do not guess a digest or retry with a stale one.

Configuration writes are refused while in-flight work or an owned workload for
the affected app could be changed. Creating an app or target has no affected
owned workload. `env_refresh` reloads validated environment definitions for
future work; it refuses while a client has in-flight work or open operations,
but an unrelated running owned workload does not block it. Repository
authorization, client credentials and secret values require a server restart to
change. Invalid configuration leaves the current execution setup unchanged.

## Application and target contracts

- `env_app_create` accepts `id`, `kind` (`app`, `library`, `infrastructure`),
  an authorized absolute `repository`, and optional `defaults` for `build`,
  `test` and `run`.
- `env_app_update` changes kind, repository or defaults. A repository change is
  refused while the application has targets.
- `env_app_delete` refuses while targets exist unless `deleteTargets` is true;
  external prerequisite references are always refused.
- `env_target_create` has two modes. `duplicate` clones an existing target's
  descriptor and only changes identity/profile. `shell` creates a shell
  build/test/run target with a fixed command, timeout, literal environment,
  secret references and optional `readyText`. Profiles are labels, not separate
  runtime entities.
- `env_target_update` changes metadata and supported descriptor fields:
  profile, action, shell command, timeout, shell environment, secret references,
  ready text, dependencies, prerequisites, endpoints and endpoint service
  selectors. Runtime-specific descriptor changes that it cannot express belong
  in reviewed configuration or a new target, not in invented tool parameters.
- `env_target_delete` refuses a default target or one referenced by another
  target's prerequisites.

The v2 `environments.json` projects contain `id`, `kind`, `repository`,
`defaults` and `targets`. The adjacent `config.json` lists authorized
repositories. Canonical repository identity is rechecked at read time; editing
configuration cannot widen the startup allowlist.

Unknown fields are not a blanket error. Unknown project and environment keys are
stripped by the schema; arbitrary target keys are retained in the raw target
object but ignored by normalization unless a known field reads them. Missing or
foreign references and malformed known nested fields are rejected. An
unsupported target descriptor stays visible with a sanitized `executionIssue`
rather than being treated as executable.

## Dependencies and service bindings

<!-- Temporary developer-review fixture: second hunk, far enough down to test paging. -->

A target may declare `requires` entries such as:

```json
{ "app": "postgres-owner", "lifecycle": "shared" }
```

or an infrastructure declaration. Use `app` and `infra` exclusively, and use
exactly one of them. The lifecycle defaults to `shared`.

Use `requires` in the raw v2 `environments.json`. `env_list` exposes the
normalized dependency as `dependsOn`, and `env_target_update` names its input
field `dependsOn`; do not copy those normalized/tool names back into raw
configuration.

An optional `serviceBindings` section declares a borrowed Docker identity. It is
trusted server configuration, not a tool input or a way to borrow by name:

```json
{
	"serviceBindings": {
		"postgres": {
			"kind": "docker-container",
			"socket": "/absolute/docker.sock",
			"containerName": "postgres",
			"image": "postgres:17.4",
			"labels": { "com.docker.compose.project": "existing" },
			"network": { "name": "existing_devenv", "alias": "postgres" },
			"readiness": "healthy",
			"start": { "app": "infrastructure", "target": "postgres" }
		}
	}
}
```

The binding selects the declared dependency, freezes the observed container,
image, network and creation/start generations, and revalidates before dispatch.
It withholds environment values, mounts, arguments and health logs. A Docker 404
is absence; an error, invalid response or oversized response is unknown. An
absent shared service returns a start-required refusal until its configured
`start` target is started. An absent external service refuses. Neither path
adopts an existing foreign container or grants cleanup authority.

## Networks and Compose

A v2 Compose target with `networkOnly: true` and exactly empty services becomes
an owned network-only target. Other Compose members may declare `networkFrom`
with the exact owning app, target and network name. An existing bridge is
borrowed; an absent approved network-only prerequisite is created under the
member and owned until empty. A member never owns or removes the bridge.

Compose files and Helm charts must be repository-local or under the private
configuration root as documented. `env_execute` accepts a linked-worktree root
for shell/process, Docker build, Compose, container-run and Helm targets, but
network-only targets refuse a worktree. Targets with declared image/service
bindings use `env_launch`, not direct `env_execute`, so only recorded build
image identities feed the run.

## Secrets

- `secretRefs` on a shell target maps an environment name to the name of a
  configured reference; the value is resolved from the configuration `.env` or
  the process environment at dispatch. `environment` holds literal values only.
- Compose `x-secret-refs` and target `secretRefs` are merged into declared
  execution references. Conflicting references refuse the target.
- Docker build secrets may be templates, files or environment references.
- Missing declared references refuse before dispatch. Values are redacted from
  receipts, logs and telemetry.
- Never place a secret value in a tool argument, a preview, a skill file or a
  committed configuration. Do not ask the model to print or copy one.

## Validation and readiness

Establish a host watch for `environment.operation.settled` before running the
configured target with `env_execute` or `env_launch`. Retain the returned handle,
then retrieve the authoritative result with `env_operation` or `tasks/get` after
the event. Do not poll, schedule status checks or use a blocking wait. If the
host cannot establish a watch, report the integration gap. `env_history` remains
available for explicit inspection and replay recovery. An issued operation is
not success.

Readiness sources are explicit:

- `endpoint`: every declared loopback `endpoints` URL answered with HTTP 2xx/3xx.
- `*health`: the engine healthcheck passed.
- `*running` or `docker-running`: only the engine's running state was observed.
  This is not application health.
- `process` / `text`: the declared process stayed alive or emitted the declared
  ready text. The process receipt is application observation, not a general
  internet-facing readiness proof.
- `helm-deployments`: the release's Deployments became available; it is not
  proof of every application endpoint.

If an endpoint is declared without a matching `endpointServices` selector, or
the runtime cannot probe it, readiness is `unknown`, not success. `env_logs`
reads only owned resources and `env_container_stats` reads only this scope's
owned/shared containers. `env_telemetry` reads the bounded in-memory capture for
an owned run. None of these grants cleanup or adoption authority.

## Doctor

Use the `--doctor` command for a read-only configuration report with app/target
counts, executable counts, unavailable targets, sanitized migration hints and
`secretGaps`. It prints names of missing references, never values, and does not
start a server or create state.
