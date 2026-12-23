# Standalone Environment MCP

A fresh environment server package, independent of both coding-agent applications.
Uses Bun, the official MCP SDK, Zod and the OpenTUI package. No Pi, workflow
engine, model, UI source, native agent state or runtime source import from
`agentic-coding/` or `agentic-coding-v2/`.

**Status: catalog, direct command/Compose/container/shell-process/Helm execution, Docker and Podman providers (Podman build, Compose, network and container run live-verified), multi-repository client authority, network-only Compose bridges with automatic network-only prerequisite start and `networkFrom` membership, controller-wide shared-service leases with automatic last-release cleanup, native shell, Compose collector and container-run OTLP telemetry, telemetry trace browser, endpoint/health readiness, borrowed-service safety, capability-parity agent OpenTUI, bounded operation/log history, safe scope retention, opt-in owned-app idle cleanup with clean scope closure and lazy rebinding, crash-safe process supervision, durable controller diagnostics and an OpenCode stdio bridge are implemented; saved-PID adoption is intentionally unsupported; external secret values and real-chart cluster images remain externally supplied. Kubernetes Helm and Podman paths were exercised against disposable live environments; the real customer chart was installed/readied/uninstalled with a local substitute image and minimal CRDs, not its private application image.**
Read-only stdio advertises `env_workspaces`, `env_workspace_retirement`,
`env_list`, `env_git`, `env_git_changes`,
`env_git_diff`, `env_git_branches`, `env_git_worktrees`, `env_git_remotes`,
`env_git_log`, `env_git_commit`, `env_git_tags` and `env_git_stashes`. Shared HTTP mode additionally advertises `env_git_action`,
`env_git_write`, `env_execute`, `env_launch`, `env_workspace_retire`, `env_operation`, `env_inspection_resolve`, `env_status`, `env_stop`,
`env_refresh`, `env_telemetry`, `env_logs`, `env_container_stats`, `env_clusters`,
`env_cluster_resources`, `env_cluster_namespaces`, `env_cluster_events`,
`env_cluster_describe` and `env_pod_logs`, backed by private state, plus the
provider (read and guarded write) and configuration surfaces: `env_providers`, `env_provider_repos`,
`env_provider_changes`, `env_provider_change`, `env_provider_change_files`,
`env_provider_change_versions`, `env_provider_issues`, `env_provider_issue`,
`env_provider_issue_comments`, `env_provider_discussions`, `env_provider_pipelines`, `env_provider_jobs`,
`env_provider_job_logs`, `env_provider_repository`, `env_provider_comment_change`,
`env_provider_comment_issue`, `env_provider_approve_change`,
`env_provider_merge_change`, `env_provider_set_issue_state`,
`env_provider_rebase_change`, `env_provider_unapprove_change`,
`env_provider_reply_discussion`, `env_provider_set_discussion_resolved`,
`env_provider_add_labels`, `env_provider_set_assignees`,
`env_provider_retry_pipeline`, `env_provider_retry_job`,
`env_provider_cancel_pipeline`, `env_provider_writes`, `env_config_revision`, `env_app_create`,
`env_app_update`, `env_app_delete`, `env_target_create`, `env_target_update`
and `env_target_delete`. Provider tokens stay as environment references resolved
from the process environment or the configuration root's private `.env`; values
are never returned. Execution is direct and
idempotent by request id; only resources created by the issued operation enter
cleanup. Borrowed
PostgreSQL/Redis observations never do. Build/test command targets, Compose run targets and
Compose collector telemetry, Kubernetes Helm release execution and network-only
Compose bridges with `networkFrom` membership are supported. The
OpenCode `environment-mcp` bridge now uses one client bound to every authorized
repository; the legacy `agentic-environments` entry is removed. Existing
PostgreSQL has not been modified.

## Agent Skills

The built server serves one bundled Agent Skill through the official
`io.modelcontextprotocol/skills` extension (SEP-2640 / SDK 2.4.0). It does not
add custom skill tools or a second action table.

- Skill: `environment-authoring`
- URI: `skill://environment-authoring/SKILL.md`
- Discovery: `skills/list` and direct `skills/get`
- Content: `resources/read` for `SKILL.md` and every bundled reference
- Cache metadata: `ttlMs: 300000`, `cacheScope: "public"` on negotiated
  2026-07-28 connections
- Directory reading: not advertised; every served URI comes from the exact
  embedded manifest

The skill teaches a reuse-first authoring workflow: inventory authorized
applications, targets, service bindings and current ownership; check runtime,
network, identity and readiness compatibility; prefer supported shared/external
dependencies; create new infrastructure only for an explained incompatibility or
unmet need; keep secrets as references; use preview/digest/confirm configuration
writes; and report readiness from its declared source. Shared and external
services are never adopted, stopped, reconfigured or deleted as application
cleanup. Cross-server reuse requires host-provided authorized connections and
explicit approvals. Skill instructions do not grant execution authority.

The assets are embedded at build time, so a copied `dist/cli.js` serves the same
bytes and SHA-256 manifest outside the checkout. Direct stdio (via the SDK's
`serveStdio` era negotiation), authenticated HTTP and the transparent stdio
bridge all forward the skill. The bridge forwards the remote discovery and
capability surface unchanged, so a modern host negotiates the remote
2026-07-28 Skills/Tasks/Events surface and a legacy host keeps its legacy
handshake. HTTP still requires its bearer credential; the bridge keeps
credential values private and never prints its token.

Host support for Skills is still evolving. A host must understand the extension
and the Resources primitive; extension-aware clients discover the entry through
`skills/list` or `skills/get`, then load only the files they need. This server
does not activate skills, approve host-side tool permissions or cache skill
content for a host. Operation completion is also available through negotiated
MCP Tasks and push Events; see [`docs/async-operations.md`](docs/async-operations.md).
Agents are not required to poll as a permanent workflow.

## MCP Apps view (experimental)

48 of the 77 registered tools declare MCP Apps views through
`_meta.ui.resourceUri` (the exact coverage matrix is below). The same
capability registry entry supplies the MCP tool metadata, so there is no
separate app action table. The server serves the self-contained HTML documents
at their `ui://environment-mcp/...` resources from `resources/list` and
`resources/read` with MIME type `text/html;profile=mcp-app` and an empty CSP
origin allow-list. The built server embeds the documents, so standalone and
stdio-bridge deployments serve the same bytes.

On desktop OpenCode/Rune with the experimental `mcp_apps` flag enabled
(`experimental.mcp_apps: true` in config, `OPENCODE_FLAGS=mcp_apps`, or Desktop
Settings → Experimental → MCP Apps), an `env_list` call renders the available
applications in a Catppuccin-themed list (Latte in light mode, Mocha in dark
mode) with a unified view background. Selecting an entry replaces the list with
a full-height detail screen matching the table height, with a Back control, the
full repository path, defaults, and each target's action, runtime, profile,
launch/dependency relationships and safe executable summary. A search bar below
the collapsible header filters the current page live by application, repository
and target metadata while keeping the view height stable. The detail body
scrolls independently when it is taller than the table. Color is reserved for
errors and execution issues, and Refresh is an icon button in the header.
Previous/Next paging keeps visited pages in memory.

An `env_launch` call renders a launch console in the same theme. Its header
prominently identifies the target and worktree, moves each built image name into
the header, and omits a redundant state chip once the launch is completed.
While the operation runs, the console reads `env_operation` incrementally with
`progressOffset`, appends bounded, syntax-highlighted live launch output with a
taller log area, and updates the overview above the logs with the active
prepare/build/run steps and durations. Once a receipt is available, the overview
shows the recorded prepare/build/run steps and Readiness as colored stages
(completed green, in-progress yellow, failed red), together with declared
endpoints and failure details. Launch output sits above Startup logs in vertical
collapsible panes: focusing one collapses the other, one global Follow option
tracks the latest output across the sequential flow, scrolls away from the
bottom to pause, and re-enables when the user scrolls back to the bottom. A
completed launch automatically focuses Startup logs loaded through `env_logs`
with a Reload control. The console stays read-only: it does not stop, retry or
approve the operation.

`env_status` renders the same themed read-only frame for scope and workspace
observations. Single-scope results list owned resources with kind, runtime ID,
worktree and creation time; workspace results list bounded owned workloads
with running/exited/unknown chips, source, engine health, worktree and
operation attribution. Aggregated multi-repository status adds one card per
authorized scope with its state, revision and owned count. Truncation and
unmanaged-workspace notes are surfaced, and Refresh re-reads `env_status`.

`env_workspaces` renders the canonical repository family with primary/current
context, worktree and authorization metrics, and one card per checkout showing
branch/head, main/current/browsed/detached/bare markers, locked/prunable
warnings and bound application directories. A local filter narrows worktrees by
branch, path, app ID or status badge; Refresh re-reads `env_workspaces` with
the original directory, repository, browsed, change and session context.
Truncation and unresolved-association notes are surfaced while browsing remains
read-only and grants no execution authority.

`env_services` lists configured service bindings with runtime, readiness
requirement, optional `start` app/target and controller-wide shared-service
state, provider, socket, containers, operation/scope IDs and dependent leases.
Shared state is surfaced as ready, starting, stopping, uncertain or released,
with retained containers and leases kept visible for review. A local filter
narrows services by ID, runtime, start target, shared state, lease app/target
or container ID; Refresh re-reads `env_services`. The view is observation-only:
it never starts, stops, adopts or reconfigures a service, and starting an absent
service remains an `env_execute` call on a declared target.

`env_history` lists durable receipt summaries newest first with state, kind,
subject, worktree, time and operation ID, marking inspection holds and
historical receipts. Previous and Next page through `env_history` while
preserving the repository filter, and Refresh reloads the current page.
Selecting an entry opens a read-only detail screen loaded through
`env_operation` that shows stages and Readiness with the same color semantics,
artifacts, endpoints, failure details and syntax-highlighted receipt output;
Back returns to the list.

`env_operation` renders one operation as a read-only frame with state/outcome
chip, subject/worktree context, stage timeline, receipt details, runtime-exit
chips and failure guidance. While an operation is active it polls
`env_operation` with `progressOffset` to append bounded, syntax-highlighted
live output and update prepare/build/run stages. Completed or historical
receipts show recorded steps, readiness, artifacts, endpoints, inspection
state, cancellation and output. Follow tracks the latest output, Refresh
retries immediately, and inspection-required or interrupted operations remain
visible without approving, retrying or stopping anything.

`env_logs` shows bounded current or retained logs in
a syntax-highlighted pane with app/worktree context, a Current/Historical chip
and a local line filter; Refresh calls `env_logs` again with the original tail
and grep, and retained windows report when they were captured.

`env_container_stats` lists observed containers with CPU, memory usage/limit
and percent, network RX/TX, PIDs, read time, unavailable counts and a local
filter. `env_telemetry` renders captured OTLP logs and trace summaries with
error/severity chips, a local filter and trace drill-down loaded through
`env_telemetry` with the trace ID and a Back control; the trace screen shows
sorted spans, duration, status, IDs, attributes and nested span trees.
`env_notifications` lists retained workspace errors with outcome, app,
diagnosis, action, acknowledgeability, operation link, expiry and a filter; it
never acknowledges notifications (that stays `env_acknowledge_notification`).
`env_workspace_retirement` shows the retirement preflight with dirty-file,
owned-resource, lease, active-operation and commit-retention metrics, blockers,
instance directories, owned and foreign resources, leases, pending admissions
and the read-only guidance; it never removes a worktree or branch.
`env_config_revision` shows the current `environments.json` digest,
application/target counts, provisioning state and authorized repositories.

The 13 read-only Git views (`env_git`, `env_git_changes`, `env_git_diff`,
`env_git_branches`, `env_git_worktrees`, `env_git_remotes`, `env_git_log`,
`env_git_reflog`, `env_git_commit`, `env_git_operation`, `env_git_cherry_plan`,
`env_git_tags` and `env_git_stashes`) mirror the sidebar Git panel's compact
presentation: status glyphs (`A/M/D/R/C/U`), green `+n` and red `-n` line
stats, `~n/+n/-n/!n` summaries, labels such as `staged`, `current`, `gone`,
`annotated` and `split push`, collapsible directory trees with counts, and
branch/commit/tag/stash/worktree/remote rows. In `env_git_changes` and
`env_git_commit`, selecting a changed file replaces the tree with a compact
child diff (loading the selected path through `env_git_diff` for the change
list, or extracting the path from the bounded commit diff); a Back control
returns to the tree. Unified diffs show old/new line-number columns beside each
hunk line. Each view has a local filter, filtered tree or diff output, internal
scrolling and a read-only footer; none stages, discards, checks out, resets or
pushes.

The six read-only Kubernetes views (`env_clusters`, `env_cluster_resources`,
`env_cluster_namespaces`, `env_cluster_events`, `env_cluster_describe`,
`env_pod_logs`) show authorized clusters, bounded namespace resource tables,
namespace lists, events, describe output and pod logs with cluster/namespace
context, status tone, metrics, local filters and truncation notices. They never
apply, delete, scale, forward or provision cluster resources.

The 16 provider read views (`env_providers`, `env_provider_repos`,
`env_provider_checkout_source`, `env_provider_repository`,
`env_provider_changes`, `env_provider_change`, `env_provider_change_files`,
`env_provider_change_versions`, `env_provider_issues`, `env_provider_issue`,
`env_provider_discussions`, `env_provider_issue_comments`,
`env_provider_pipelines`, `env_provider_jobs`, `env_provider_job_logs` and
`env_provider_writes`) render configured providers, repository search and
resolution, change and issue lists and details, files and patches, versions,
discussions, comments, pipelines, jobs, bounded job logs and recent write
receipts. They apply local filters, internal scrolling, status/label tone and
truncation notices to server-redacted results; provider mutation tools remain
direct model calls.

### Tool coverage

| Area | App view tools | Count |
| --- | --- | --- |
| Applications, launch, status | `env_list`, `env_launch`, `env_status` | 3 |
| Workspaces, services, retirement | `env_workspaces`, `env_services`, `env_workspace_retirement` | 3 |
| History, operation, logs, notifications | `env_history`, `env_operation`, `env_logs`, `env_notifications` | 4 |
| Runtime stats, telemetry, configuration | `env_container_stats`, `env_telemetry`, `env_config_revision` | 3 |
| Git read views | `env_git`, `env_git_changes`, `env_git_diff`, `env_git_branches`, `env_git_worktrees`, `env_git_remotes`, `env_git_log`, `env_git_reflog`, `env_git_commit`, `env_git_operation`, `env_git_cherry_plan`, `env_git_tags`, `env_git_stashes` | 13 |
| Kubernetes reads | `env_clusters`, `env_cluster_resources`, `env_cluster_namespaces`, `env_cluster_events`, `env_cluster_describe`, `env_pod_logs` | 6 |
| Provider reads and write receipts | `env_providers`, `env_provider_repos`, `env_provider_checkout_source`, `env_provider_repository`, `env_provider_changes`, `env_provider_change`, `env_provider_change_files`, `env_provider_change_versions`, `env_provider_issues`, `env_provider_issue`, `env_provider_discussions`, `env_provider_issue_comments`, `env_provider_pipelines`, `env_provider_jobs`, `env_provider_job_logs`, `env_provider_writes` | 16 |

The remaining 29 capabilities intentionally have no App view because they
mutate configuration, repository state, provider state, workspace resources or
the server/runtime lifecycle, or require the host's explicit preview/confirm
and refusal flow. They stay direct tool calls with text/structured results:

- Provider mutation/control (14): `env_provider_comment_change`,
  `env_provider_comment_issue`, `env_provider_approve_change`,
  `env_provider_merge_change`, `env_provider_set_issue_state`,
  `env_provider_rebase_change`, `env_provider_unapprove_change`,
  `env_provider_reply_discussion`, `env_provider_set_discussion_resolved`,
  `env_provider_add_labels`, `env_provider_set_assignees`,
  `env_provider_retry_job`, `env_provider_retry_pipeline`,
  `env_provider_cancel_pipeline`.
- Configuration writes (7): `env_app_create`, `env_app_update`,
  `env_app_delete`, `env_target_create`, `env_target_update`,
  `env_target_delete`, `env_app_provision`.
- Execution and lifecycle (4): `env_execute`, `env_stop`,
  `env_workspace_retire`, `env_inspection_resolve`.
- Git writes (2): `env_git_action`, `env_git_write`.
- Server/workspace control (2): `env_refresh`,
  `env_acknowledge_notification`.

`env_launch` keeps a view even though it starts an operation: the launch
console only observes the operation that was already invoked and does not
start, retry, approve or stop it. Keeping mutation out of the view surfaces
prevents an observation panel from becoming a second, unaudited action entry
point; each mutation continues through the capability registry and host tool
permission flow.

All views size the frame to their content without page scrollbars, cap
themselves to the host `containerDimensions` maximum height, and scroll only
the detail/list body or log/output panes internally. Each view starts collapsed
to its header; selecting the header (or its chevron control) expands or
collapses the view, while buttons, inputs and links inside the header keep their
own actions. Controls in every view
call existing tools back through the host's `tools/call` proxy, so the
existing session/scope authorization and tool permission flow still apply; the
views never receive credentials or runtime handles. Views appear inline under
the tool call and can be moved to the side panel by the desktop host.

Hosts without MCP Apps support (TUI, web, ACP, or the flag disabled) keep the
ordinary text and `structuredContent` result, and MCP Apps is desktop-only in
this experimental phase. The views remain read-only presentation for this POC;
additional tool views follow the same pattern by adding `mcpApp` metadata to the
capability and a static resource document to `src/mcp/apps.ts`.

## Install, build and run

For the complete local setup, run from the repository root:

```sh
./scripts/install.sh --repository /absolute/extra-repository
```

`--repository` is optional and repeatable. A fresh setup authorizes this
checkout and the additional repositories, registers the checkout with no targets
or action defaults, creates private agent and UI token files and client bindings
under `~/.config/environment-mcp`, and creates `~/.local/state/environment-mcp`.
Add any targets and action defaults you need explicitly in `environments.json`.
The installer merges the OpenCode bridge and TUI plugin settings and backs up
changed OpenCode configs and compatible units to `.bak` or numbered backups. It
preserves existing Environment MCP config and token contents, and reuses
registered token files from existing client bindings. Bindings using `tokenEnv`
require manual attention; their OpenCode entries are left untouched. If it warns that the checkout isn't
authorized, review and update the existing allowlist manually. Browser
automation (`browse`) is installed and configured separately.

On Linux the installer writes a user service for loopback port `38471` and
starts it if a user manager is available. An active service is restarted when its unit changes or its installed content
has not been recorded as activated. A recorded, unchanged run does not restart it. If service management was skipped, you can
run the shared server manually using the installed CLI after adding
`~/.local/bin` to `PATH`:

```sh
environment-mcp --serve --config-dir "$HOME/.config/environment-mcp" \
  --state-dir "$HOME/.local/state/environment-mcp" \
  --clients "$HOME/.config/environment-mcp/clients.json" --port 38471
```

For a standalone build, from this directory:

```sh
bun install --frozen-lockfile
bun run build
bun dist/cli.js --config-dir /absolute/v2/config-dir
```

The built `dist/cli.js` bundles production dependencies and can be copied to
another directory and run with Bun; no sibling package or checkout is needed.
Default mode speaks standard MCP on stdin/stdout, not an interactive CLI or HTTP listener.
`--help` and sanitized errors go to stderr. Disconnect releases the transport;
default inspection creates no processes, resources, state stores or runtime handles.

## Configuration: v2 structure reused

The public configuration is the existing v2 shape, not a new manifest:

- `CONFIG_DIR/config.json` supplies the authorized repository list.
- `CONFIG_DIR/environments.json` supplies projects, kinds, defaults and targets.
- `CONFIG_DIR/.env` supplies declared secret references, parsed once with Node's
  `parseEnv` (the same mechanism as the v1/v2 environments UI); process
  environment is the fallback. Only declared references are resolved at dispatch,
  and values never enter plans, tools or state.

For portable native repository paths, set `ENVIRONMENT_MCP_BASE_DIR=/absolute/checkout-parent`
in `CONFIG_DIR/.env` (or in the process environment if the file does not define it).
Use `"${ENVIRONMENT_MCP_BASE_DIR}/my-repo"` in `config.json` `repositories`
and `environments.json` `projects[].repository`. The base must be an existing
absolute directory, and the resolved project must match a canonical allowlisted
repository. Native edits preserve stored expressions; refresh cannot change the
startup allowlist. The token is not expanded recursively or in mutation inputs,
`--repository` overrides, cluster declarations, standalone manifests, metadata-only
catalogs, or other fields.

```sh
bun dist/cli.js --config-dir /absolute/v2/config-dir
bun dist/cli.js --serve --config-dir /absolute/v2/config-dir \
  --state-dir /absolute/private-state --clients /absolute/clients.json
```

Targets are normalized for execution without changing the file structure:

| v2 target | Standalone execution mapping |
| --- | --- |
| `shell`/`systemshell` with `command` (build/test) | fixed `/bin/sh -lc <configured command>`, literal `environment`, `secretRefs`, bounded timeout |
| `shell`/`systemshell` run with `command` | owned detached `/bin/sh -lc <configured command>` process group, optional loopback `readyUrl` or `readyText`, bounded startup timeout; logs/stop are owned-only |
| `docker`/`podman` build with `container.dockerfileSource` | provider-specific `build` using the inline Dockerfile and configured BuildKit `buildSecrets` template/file/env modes |
| `docker` build with `container.dockerfile` | `docker build -f` with the declared image/socket |
| `compose` run with `file` or inline `source` | Docker Compose; Podman startup is unavailable; v2 uses the `environment-mcp` project and reads service names from the YAML; service `x-secret-refs`/target `secretRefs` are private, and declared collector telemetry is supported |
| `compose` run with `networkOnly: true` | one owned bridge named from the exact app/target; readiness is bridge creation only |
| `compose` with `networkFrom` | member containers attach to the prerequisite bridge; an existing bridge is borrowed, an absent approved network-only prerequisite is created under the member and owned until empty |
| `docker`/`podman` run with `container` | provider-specific detached `run` with generated `environment-mcp-<app>-<target>` name, loopback publications and declared env references |
| `kubernetes` with `workload: helm-release-v1` and `helm` | fresh `helm install` of a frozen repository chart into an explicitly configured cluster/namespace; offline render validation, Deployment availability readiness, exact release revision/label cleanup; no upgrade, hooks, CRDs or subcharts |

Container-run telemetry uses the `otlp-http-json` / `0.0.0.0:0` declaration. A
fresh TLS host-gateway receiver is mounted with its public CA and standard
`OTEL_*` exporter variables are injected into the container. It supports images
that honor the standard OTEL environment; it is not an image-specific
instrumentation claim.

Native shell telemetry uses the v2 `telemetry: {protocol:"otlp-http-json",
listen:"127.0.0.1:0"}` target declaration. The controller starts a loopback
receiver with a per-run bearer token, injects standard `OTEL_*` environment
values into the process, and retains bounded redacted spans/logs in memory for
`env_telemetry`.

Compose collector telemetry uses the v2
`telemetry: {protocol:"otlp-http-json", listen:"0.0.0.0:0",
collectorService:"<service>", transport:"tls-host-gateway-v1"}` declaration. The
configured collector must be the exact unexposed
`otel/opentelemetry-collector-contrib:0.162.0` service with
`--config=env:OTEL_COLLECTOR_CONFIG` and an explicit `host.docker.internal`
gateway. The controller creates a fresh ephemeral TLS certificate, starts a
host-gateway receiver with bearer authentication, injects the collector
configuration and CA mount through a private Compose override, and retains
bounded redacted spans/logs for `env_telemetry`. The certificate private key is
never written to disk and the certificate files are removed on a clean stop.
The shared OpenTUI now has a trace browser: an `env_telemetry` snapshot lists
captured traces, and selecting one opens its parent/child tree. The Compose
collector receiver path was exercised live with a temporary collector and
synthetic OTLP JSON; no application-specific instrumentation claim is made.

### Compose network-only bridges

A v2 Compose target with `networkOnly: true` and exactly empty services becomes a
single owned bridge named `environment-mcp-network-<app>-<hash>`. The exact
creation is recorded; readiness means the bridge exists, not application health.
Members with `networkFrom` attach their own containers to that bridge after their
Compose stack starts. They never own or remove the bridge. Owner cleanup refuses
while any container is attached; after member cleanup, the empty, identity-
verified bridge can be removed. Network names and copied labels grant no
adoption authority. When an approved member declares a network-only
prerequisite and the bridge is absent, dispatch creates that exact prerequisite
under the member operation and records it as owned by that member. An existing
labelled bridge is borrowed and never owned. Other prerequisite kinds remain
explicit operations and are not auto-started.

### Kubernetes Helm releases

The v2 `kubernetes` target with `workload: "helm-release-v1"` is normalized into a
fresh Helm release descriptor. The chart directory, values files and `Chart.yaml`
are bounded and hashed at startup; admission and dispatch re-hash the chart and
refuse drift. The offline `helm template` render must contain only namespaced
objects and at least one `apps/v1` Deployment; CRDs, subcharts, hooks,
resource-policy annotations and `lookup` are refused.

Installation is a fresh `helm install` with a per-operation release label, never
an upgrade or adoption. Cleanup verifies the observed revision and label before
`helm uninstall`, and only the release identity created by this operation enters
the owned ledger. Readiness waits for the rendered Deployments to become
Available. Chart workload logs are not inferred from selectors; `env_logs` says
that native Helm logs are unavailable rather than manufacturing them.

`clusters.json` is optional. Explicit entries provide a config-contained
kubeconfig, context, authorized repositories and a bounded client environment.
Without an explicit `devenv` entry, the v1-compatible default is cluster
`devenv` with context `kind-devenv`. This package does not provision kind
clusters, rewrite kubeconfigs, support CRDs/subcharts/hooks or claim a live
cluster run. `helm` and `kubectl` must be available on the controller PATH.

The optional additive `serviceBindings` section can declare explicit borrowed
Docker identities (socket, name, image, labels, network/alias, readiness) for
targets that name `requires`. It is the only execution-specific extension;
without it, dependency readiness preparation refuses rather than guessing from a
name. Compose connectivity remains exactly what the reviewed Compose source
declares; the server never attaches or reconfigures an existing service.

All v2 Compose workloads use the `environment-mcp` project, including linked
worktrees. This is one Docker Desktop group, not worktree or app isolation.
Disjoint Docker service names can coexist. An existing container for any
selected service, even stopped or owned by another workspace, blocks startup.
Explicit container names still require the `environment-mcp-` prefix; names,
host ports and shared resource identities are not rewritten. Workloads in the
same group can use different networks: for example, a backend can declare the
existing `devenv-local` network as external while frontends use the compatible
`environment-mcp_default` bridge.

Docker Compose v2.39.4 and later v2 releases, and v5 releases, are admitted
when they can render the checked JSON launch model. The controller verifies
applicable existing network and named volume identities before `up`. Compatible
project-owned bridge networks with default settings and plain local volumes,
or exact explicitly external resources, are declared external in a private
launch model so Compose cannot reconcile their settings. Ambiguous names,
incompatible or unsupported settings, and missing external resources refuse
before `up`. New managed resources must have unused names and supported local
drivers. Only local file/inline/environment configs and secrets are supported;
external or driver-backed definitions refuse.

**During an MCP launch, let the controller be the only writer to the project.**
The project lock serializes controller startup mutations but cannot fence an
independent Docker or Compose caller. If another caller creates or changes a
selected-service container after preflight, Docker Compose may start or reconcile it. The startup
label prevents the controller from claiming or cleaning up that container; it
does not prevent Compose from mutating it in the race.

Podman Compose startup is unavailable, including for an empty project: its
creation command can reconcile a project that becomes populated after
preflight. Read-only inspection still verifies Podman project and service
labels. Fake-backed tests do not establish live provider compatibility.

A managed default bridge must have controller-recorded default IPAM provenance
and a compatible live IPv4 allocation. An existing `environment-mcp_default`
from earlier grouping does not have that provenance and may block startup.
Review the actual allocation and use an explicitly external network only if
that exact network is intended. Do not remove or relabel a legacy bridge based
on its name. Rendered launch models over 4 MiB refuse with
`compose-model-too-large`; reduce or split the Compose definition.

Moving from per-target/worktree projects requires controlled stop and relaunch
through the controller that owns the old instances. Existing containers are not
relabeled, adopted or removed because grouping changed. Review old and new
project-prefixed network and named-volume identities (including Azure login
caches), fixed host ports and explicit container names. An old volume is not
mounted automatically by the new project; select any retained volume explicitly
as an external resource only after verifying its identity and intended reuse.
No automatic copying or migration occurs.

The internal strict manifest used by package fixtures remains available only via
`--config FILE --format manifest` (and the explicit metadata-only
`--format v2-catalog` reader). Neither is the recommended runtime configuration.
For reference, that fixture shape is:

```json
{
  "version": 1,
  "repositories": ["/absolute/repository"],
  "services": [{"id": "postgres", "runtime": "docker"}],
  "apps": [{
    "id": "example",
    "repository": "/absolute/repository",
    "kind": "app",
    "defaults": {"run": "mocked"},
    "targets": [{
      "id": "mocked",
      "action": "run",
      "runtime": "compose",
      "profile": "Mocked",
      "dependsOn": [{"service": "postgres", "lifecycle": "shared"}]
    }]
  }]
}
```

### Configured dependency bindings

A v2 configuration may add the optional `serviceBindings` section for explicit
borrowed-service identity:

```json
{
  "serviceBindings": {
    "postgres": {
      "kind": "docker-container",
      "socket": "/absolute/docker.sock",
      "containerName": "postgres",
      "image": "postgres:17.4",
      "labels": {
        "com.docker.compose.project": "existing-mocked",
        "com.docker.compose.service": "postgres"
      },
      "network": {"name": "existing-mocked_devenv-local", "alias": "postgres"},
      "readiness": "healthy"
    }
  }
}
```

This is server configuration, not a tool parameter or permission to borrow by
name alone. It requires an explicit local socket, image reference, nonempty label
expectations, network/alias and `running` or `healthy` readiness. `healthy`
requires an actual healthy Docker healthcheck; `running` only establishes the
declared process observation, not database or application health. Only Docker
bindings are supported in this increment; incompatible service runtimes refuse.

A service binding may declare `start: {app, target}`. When the service is absent,
start that configured infrastructure target through the normal direct
`env_execute` path. Once its container identity matches the
binding, the controller records a controller-wide shared service. Dependent run
operations acquire leases at dispatch. After a controller restart an interrupted
shared service is quarantined, but a dependent dispatch may return it to `ready`
only after every exact recorded container identity is observed running; a
missing, stopped or unobservable identity keeps the hold. Adoption by name is
never allowed. `env_stop` on the service owner refuses while any lease exists;
releasing the last dependent lease stops the exact started containers and marks
the shared service released.

Compose service `x-secret-refs` and target `secretRefs` are merged into declared
execution references; conflicting references refuse the target. The dependency
binding service is fixed to a trusted configured repository. It selects declared
target dependencies, freezes their exact container/image/network IDs and
creation/start generations in immutable review bytes, and revalidates without
substituting a replacement. It withholds environment values,
mounts, arguments and health logs. Error/invalid/oversized responses are unknown,
not absence; only a Docker 404 is absent. Shared absence returns an explicit
start-required refusal until the mutation controller exists; external absence
refuses. Owned dependencies cannot gain ownership through this borrowed path.
These preparations are **not durable execution permits**. No container
is started, attached, stopped or adopted, and no existing service configuration
or credentials are modified. A matching network alias is observed metadata, not
an independently verified DNS/connectivity or SQL ownership proof.

Targets identify build/test/run and shell/systemshell/Docker/Podman/Compose/
Kubernetes, but listing one does not claim live runtime availability. A target
that cannot normalize stays visible with a sanitized `executionIssue` code such
as `container-name-prefix`, `compose-service-count`, `kubernetes-invalid` or
`unsupported-provider`. The real v2 configuration has completed the
`environment-mcp-` Compose container-name migration.
An executable target adds a descriptor:

```json
{"id":"build","action":"build","runtime":"shell","executable":{
  "kind":"command","program":"/usr/bin/mvn","args":["-B","verify"],
  "envRefs":{"ARTIFACTORY_PASSWORD":"ARTIFACTORY_PASSWORD"},"timeoutSec":900
}}
```

```json
{"id":"mocked","action":"run","runtime":"compose","dependsOn":[{"service":"postgres"}],
 "executable":{"kind":"compose","socket":"/absolute/docker.sock",
  "file":"/absolute/mocked.compose.yaml","project":"installer-space-mw-mocked",
  "services":["installer-space-mw"],"readinessService":"installer-space-mw",
  "timeoutSec":300}}
```

BuildKit build secrets support the v2 modes directly: a template with declared
`.env`/process references, an absolute nonlinked file of at most 64 KiB, or a
declared environment reference. File/template contents are resolved only at
dispatch and never enter the execution plan or receipts; they are redacted from
build output. `command` runs a fixed absolute program with fixed argv (never a
shell string), an optional declared environment-reference map and a bounded
timeout. It covers
build/test and one-shot commands; exit 0 is completed, any other exit is failed.
`process` starts one fixed `/bin/sh -lc` command through a detached supervisor
that owns the process group and relays output. The supervisor PID/group is
recorded as owned; logs, stop and idle cleanup use only that live handle. Graceful
controller shutdown fences new admissions, drains pre-dispatch preparation,
cancelled dispatch settlement, unresolved-inspection operations and lease-only
instances before the final ownership snapshot, then stops tracked groups.
Multi-repository shutdown waits for every binding and reports aggregate
uncertainty rather than a clean result. A failed or uncertain stop is retained
with inspection required instead of being reported as clean. A dispatched
runtime start whose absence or exact cleanup is unknown retains shared-service
leases even when its owned ledger is empty; only confirmed pre-dispatch refusal
releases them. A controller crash makes each supervisor kill its group
instead of leaving an orphan. A later controller never adopts a saved PID; a
surviving process is inspection-only and is never killed by PID reuse. `compose`
starts only a verified service selection. Dependencies must already be in the
selection, including implicit service dependencies; unsupported selections
refuse before `up`. The controller observes running and stopped containers by
engine project and service labels, and records only exact IDs labeled by this
startup. Unclassified identities do not prove absence. Readiness (at most 60 s),
logs, image verification, replacement and stop operate on the owned IDs, not on
the project as a whole. A failed start records only attributable IDs; unknown
discovery retains inspection and relevant leases instead of assuming cleanup.
An explicit stop with an empty owned ledger does not override unresolved
inspection: it refuses or reports retained uncertainty instead of releasing that
lease. Only exact cleanup recorded by the original issuance, or a truthful
confirmed-absence observation, can resolve it.
Readiness is reported with its source:

- `endpoint`: every declared `endpoints` URL answered with HTTP 2xx/3xx. This is
  application-level readiness.
- `docker-health`: every container observed by Docker is running and any declared
  healthcheck is healthy.
- `docker-running`: every container is running and no healthcheck/endpoint was
  declared. **This is not application health.**

The v2 `endpoints`/`endpointServices` fields are read directly when present:

```json
{
  "id": "mocked",
  "action": "run",
  "runtime": "compose",
  "endpoints": {"api": "http://127.0.0.1:8081/health"},
  "endpointServices": {"api": "installer-space-mw"},
  "compose": {"file": "compose.captured.yaml", "socket": "/absolute/docker.sock"}
}
```

Endpoints must be explicit `http`/`https` IP-loopback URLs without credentials or
fragments; each needs one service selector naming a service in the Compose source.
If endpoints are declared but the runtime cannot probe them, readiness is
`unknown`, never running-only success. Compose files may live under the user's
private configuration root; the canonical path is frozen into the review. No shell
string, caller command, model-authored argv or arbitrary environment is accepted.
Missing referenced environment variables refuse before issuance; their values are
redacted from command receipts and logs. Kubernetes Helm execution is implemented but no live cluster was available; Podman support is implemented but not live-verified in this environment.

Dependency lifecycle defaults to `shared`, following v1. The schema rejects
unknown fields, duplicate identities, missing dependency references, foreign
repositories and defaults naming the wrong action. Repository paths must be
explicit absolute existing directories; canonical identity is rechecked at reads,
and editing a manifest cannot widen the startup allowlist.

The pure lifecycle decision currently implements these rules, **not I/O**:

| Lifecycle | Ready matching existing service | Absent service | Automatic app cleanup |
| --- | --- | --- | --- |
| shared | Reuse without taking cleanup ownership | Start requires a configured start target/adapter | Never stop shared service |
| external | Reuse without lifecycle mutations | Refuse | Never |
| owned | Reuse only with current controller ownership | Start requires a configured start target/adapter | Only after last reference |

Unready matching services wait for readiness; unknown observation, mismatched
identity or foreign ownership of an owned service refuses. A decision is not
proof of identity/readiness, a lease, an execution permit or a live cleanup capability.

## Configuration doctor

Inspect a v2 configuration without starting a server or creating state:

```sh
bun dist/cli.js --doctor --config-dir /absolute/v2/config-dir
```

It emits a bounded JSON report with app/target counts, executable counts by kind,
unavailable targets, sanitized migration hints and `secretGaps` naming declared
references absent from the config `.env`/process fallback without printing
values. `env_execute` also refuses admission for a target with missing declared
references. The successful report does not print commands, plans, credentials,
or repository paths. On a repository-family conflict the local doctor exits
with status 1 and prints a bounded JSON repair report to stdout with app IDs
and local paths, including a primary source checkout when verified. Treat that
report as local configuration data and redact it before sharing. Remote errors
outside the authorized scope remain masked.

`env_execute` accepts an optional `worktree` for a linked worktree of the
app repository. Shell/process commands, Docker builds, Compose, container-run
and Helm targets run there. Repository-local program/argument, Dockerfile,
Compose-file, Helm chart and chart-digest values are rewritten to the worktree.
Custom strict-manifest Compose projects, container names and Helm releases
receive a deterministic `-wt-<hash>` suffix to avoid collisions; v2 Compose
keeps its shared project. Compose files and Helm charts must be repository-local. Linked-worktree and launch Docker builds publish an
invocation-scoped private build reference and record the engine image ID; the
configured image remains a logical output name and is never retagged or
rewritten. A Compose target with declared image bindings, or a container-run
target with an image binding, refuses direct `env_execute` in a linked worktree with
`artifact-binding-required`; use `env_launch` so the concrete recorded build
identity is used. Network-only targets refuse because they represent a shared
bridge, not a worktree-local resource. The real v2 configuration currently
reports **117 executable targets and no unavailable targets**; the Compose
container-name migration, collector-telemetry normalization, Helm targets and
network-only bridge topology are complete. `secretGaps` now lists three remaining targets: Eon installer's EIV Jasypt
password and the hwportal/EFIX external credential sets (plus the frontend AEM
endpoint). Local Redis/Postgres/portal, Eon MySQL/datasource and grid mock values
were added from known local configuration. The three still refuse admission
until their external values are supplied.

### Workspace context and the Workspaces tab

`env_workspaces` resolves an explicit directory (or the process working directory
when omitted) to its canonical Git common directory and lists the primary
checkout plus every linked worktree, including unregistered native worktrees.
The projection includes branch/HEAD, current/browsed/primary badges, and
app-relative directories for configured apps in the same family. It is
read-only: it creates no workspace record, never moves a session and never grants
runtime authority. MCP clients that cannot observe live session moves pass the
supported host directory explicitly; the OpenCode plugin uses its host
`options.directory`/`options.cwd` context and falls back to process cwd.

The OpenCode environment plugin exposes Changes and Workspaces tabs inside the
existing changed-files panel while keeping branches and log panels. Selecting a
workspace retargets Git browsing and the selected app's execution worktree; the
agent session stays where it is. Unconfigured repositories remain fully usable
for Git browsing and show an explicit Git-only state.

### Artifact-bound launch and instance lifecycle

A launch is an explicitly configured relationship over existing app targets:

```json
{
  "id": "image",
  "action": "build",
  "runtime": "docker",
  "buildOutput": "api-image",
  "container": {
    "socket": "/absolute/docker.sock",
    "dockerfileSource": "FROM ...",
    "image": "example/api:latest"
  }
},
{
  "id": "app",
  "action": "run",
  "runtime": "compose",
  "compose": {"file": "compose.yaml", "socket": "/absolute/docker.sock"},
  "launch": {"build": [{"app": "example", "target": "image"}]},
  "serviceImages": {"api": "api-image"}
}
```

`serviceImages` names the consuming Compose service -> named build output.
`imageOutput` is the equivalent explicit binding for a container-run target.
Both require the build target to be listed in `launch.build` and to declare
`buildOutput`; matching image strings are never inferred. The launch operation
runs optional preparation, then builds up to two images concurrently by default,
then runs the app. Set `"parallelBuilds": false` inside the `launch` object to
run builds in the declared order if they depend on one another or compete for
local resources. A failed or unverifiable build prevents the run; builds already
started are allowed to settle before the receipt is finalized. Each build records the concrete engine
image ID; launch generates a private Compose override for only the declared
services, disables pull/rebuild substitution (`--no-build`, `pull_policy:
never`) and verifies the image identity of every created container, including
all replicas of each bound service. Missing container observations, unknown
service labels, missing replicas or any mismatched identity fail with a bounded
receipt and never fall back to the original image. Source Compose files, shared
image tags and unrelated images are unchanged.

An operator can opt a Docker Compose or Docker container-run target into local
image reuse with `"reuse": {"program": "/absolute/path/to/launch-key"}` inside
`launch`. The Docker builds and runner must use the same socket. Compose needs
an explicit `serviceImages` consumer for every tracked build output and no
configured Compose-process interpolation references. Selected services such
as upstream sidecars may be unbound; they keep the ordinary Compose image and
pull behavior. Container-run
needs an explicit `imageOutput` and no configured environment values or
references. Optional preparation must be a command without secret references,
and builds with declared Docker secrets are ineligible. A duplicated target
needs its own operator opt-in.

The trusted program runs in the selected workspace without arguments or
inherited environment and has three seconds to emit a single lowercase
`sha256:` digest on stdout, optionally followed by a newline. It must be
read-only and cover every effective preparation and build input, including
dirty files, untracked files, external inputs, tools and base image identities.
Git HEAD alone does not establish equivalence. Enable reuse only for builds
without implicit secret dependencies and when skipped preparation has no other
required effects. Inputs must stay stable during launch; sampling before and
after a build cannot detect a change reverted between samples.

The controller retains proofs for up to 30 minutes in memory and clears them
on configuration refresh or restart. A verified hit skips prepare and build,
binds the exact local image without pulling, and marks `artifacts[].reused`.
Compose still performs its normal startup checks and verifies the image IDs of
all containers for bound services. Unbound service images are neither verified
against a reuse proof nor cached. Per-service environment references are resolved
normally and never enter the key producer or proof cache.
Missing, expired, changed, or unverifiable proofs take the ordinary path. Pass
`rebuild: true` on a new request to force preparation and builds.

Launch receipts expose elapsed milliseconds in `steps[].durationMs` for
recorded prepare, build, and run steps. Preparation includes the whole prepare
command, not just Maven; concurrent build durations can overlap. Compose launches
also report `composeTimingsMs` for the initial container check, preflight,
`up`, ownership and image verification, and readiness observation. These are
subphases of the run step, not additional time. A missing measurement means the
phase was not recorded, not that it took zero time. Readiness observation
may finish while the app is still waiting for health checks.

`env_launch` is content-bound and replay-safe for its request ID. Reusing a
request returns the same operation; an existing app instance in the same
workspace requires `replace: true`, and replacement proceeds only after cleanup
confirms no owned handle remains. Instance transitions serialize per
workspace/app, and a failed launch rolls back only its own issuance-owned handles
and exact shared-service leases. Receipts are bounded below the durable journal
limit and include step outcomes, artifact identities, readiness
source/endpoints and conservative provenance (`repositoryHead` plus an explicit
dirty-source-unknown state). A failed run whose exact cleanup leaves any handle
or uncertainty is terminal `inspectionRequired` with a bounded failure code;
deferred process interruption is preserved the same way.

`env_status`, `env_stop`, `env_logs`, `env_telemetry`, container stats and
shared-service leases carry the exact workspace/instance. A control selector may
be the worktree root or an app-relative directory; both normalize through the
configured app context, so root controls reach app-subdirectory instances.
Retirement aggregates every configured app-instance directory for the worktree
root. Old calls without a selector remain valid while one normalized instance
exists and refuse `instance-ambiguous` instead of touching several worktrees.
Persisted identifiers never restore live ownership.

Runtime-starting transitions are arbitrated controller-wide across every
authenticated client scope, for both direct `env_execute` and `env_launch` on the
same app/workspace instance. A concurrent launch, direct run, delayed stop or
replay is refused or coalesced; a reservation is never cleared by a non-owning
invocation. Live runtime identity includes the engine/provider and socket
namespace. Another client's live preview cannot be replaced, stopped or adopted;
claiming an already-live identity refuses rather than acquiring cleanup
authority. Independent launches can prepare and build concurrently. Compose
starts from `env_launch` and `env_execute` queue by canonical
provider/socket/project across apps and scopes. Startup safety checks run after
the reservation is granted. The next start can proceed once startup mutations,
ownership attribution and applicable image verification finish, while the first
workload still polls readiness. The instance transition stays held until the
operation settles. Failed startup cleanup stays serialized; rollback after
readiness failure and shared-service registration reenter the queue.
Cancellation while queued skips startup. An owned Compose replacement reserves
the project before stopping its workload and keeps it through startup verification,
so no other controller start can take the vacated slot. Only exact verified
workload IDs bearing the operation-specific startup label are claimed. Avoid
independent Docker/Compose mutations of the project until a controller start settles; the queue cannot
fence external callers. These are live in-memory ownership facts, never restored
persisted handles.

### Conservative workspace retirement

`env_workspace_retirement` is read-only: it reports dirty/untracked files, active
or unresolved-inspection operations, exact owned resources and commit-retention
uncertainty, and returns `removalAllowed` plus host guidance. Dirty/untracked
state is read from the canonical worktree root before permission, so requesting
an app subdirectory cannot hide changes elsewhere in the same worktree. Unavailable
changes, branch, status or history observations are explicit uncertainty
blockers, never an assumed clean state. Retirement safety uses a controller-wide
read-only inventory across authenticated scopes: another client's ordinary live
resources, leases, pending admissions/runtime transitions, active operations or
unresolved inspection records block removal but never become cleanup authority.
An operation that requires inspection because effects may remain blocks removal
until explicitly reconciled; use `env_inspection_resolve` to preview and confirm
the exact operation. Resolution is refused while any owned resource or
unreleased shared service remains, preserves the interrupted receipt, and never
restores cleanup authority. The safety inventory reads the complete bounded
journal directly.
`env_workspace_retire` stops only exact
instance-owned resources/leases and re-runs the preflight; it never removes the
worktree, deletes a branch, commits, pushes, force-removes or touches borrowed
or external resources. Session departure and native worktree removal belong to
the host adapter, and branch deletion stays a separate explicit action.

Provider/isolation limits are explicit: Docker build-to-Compose/container
bindings are supported; Podman and Compose-native build bindings refuse during
configuration validation. The bindings are exercised with fake runtime
boundaries; live provider
compatibility is not claimed. Compose-native `build:` substitution, arbitrary
Compose string rewriting, fixed host-port conflicts, explicit external resource
names and universal isolation are unsupported and refuse or are reported rather
than presented as isolated.

## Application and target CRUD

Configuration writes operate on the v2 `environments.json` through the shared
HTTP capability registry. A preview returns the current digest, next digest, a
bounded summary and an exact confirmation digest; no file is touched until the
same intent is repeated with that digest. A stale current digest refuses with
`config-stale`.

Writes are serialized, validated against the full v2 configuration loader, and
committed with a private timestamped backup plus an atomic temp-file/rename.
The execution catalog is refreshed immediately; a refresh failure restores the
previous file. Backups use `environments.json.mcp-bak-*` and are capped at ten;
user-created backups are never pruned.

- Applications: create, update kind/repository/defaults, delete with explicit
  target cascade. The panel edits build/test/run defaults; repository changes
  refuse while targets exist.
- Targets: duplicate an existing target (the profile-variant path), create a
  shell build/test/run target with command, timeout, environment, secret
  references and ready text, update profile/action/command/timeout/environment/
  secret references/ready text/prerequisites/endpoints, or delete one. Defaults
  and external prerequisite references guard deletion.
- `profile` remains a free-form target label. There is no profile entity or
  profile CRUD; creating a profile means assigning its label to a target.
- Runtime-specific executable descriptors beyond the supported forms remain
  file/skill edits. The `environment-config-editing` skill documents full
  shell, Compose, container and Helm descriptors, profiles and bulk edits.

### Provider-backed application creation

In shared mode, add `"workspaceRoot": "/absolute/workspaces"` at the top level
of `clients.json`, alongside `version` and `clients`, to enable provisioning for
all current and future authenticated clients. A client's existing
`"provisioning": {"workspaceRoot": "/absolute/client-workspaces"}` setting takes
precedence. If the effective root is missing or fails verification, that client
cannot provision; an invalid override does not fall back to the default. Each
new checkout is granted only to the client that confirms its creation.

The canonical workspace root must already exist and belong to the controller
user. Its ancestor directories must belong to root or the controller user and
must protect their entries from untrusted writers. Restart the controller to
apply changes to this operator policy.

Use `env_provider_repos` with a configured provider to search by repository name.
Choose a namespaced result before continuing. `env_provider_checkout_source`
resolves namespaced names and matching HTTPS or Git SSH remote locators, and
returns the provider default branch plus up to 100 listed branches. Use
`env_app_provision` to preview an `app` or `library`; repeat the same request
with the returned `expectedDigest` and `confirm` to create it. In the terminal
app form, `Ctrl+P` switches between local and provider sources, `Up`/`Down`
chooses options, `Enter` searches, selects or previews, and `y` confirms.

The controller derives the destination under the operator's root. Cloning uses
HTTPS and the configured provider token reference, even when an SSH remote was
used to identify the repository. An existing checkout is reused only when its
origin and current branch match; no checkout is switched and no repository code
or environment target runs during creation. The controller writes the app,
global checkout allowlist entry and separate client grant in one replacement of
`environments.json`. The creating client gets the new checkout immediately and
after restart. Existing local creation remains available without the policy.
Missing or replaced provisioned checkouts are withheld at startup without
changing the stored grant records. The private diagnostics log records
`provisioning-checkout-quarantined`; a replacement at the same path does not
inherit the original grant.

## Container stats and Kubernetes inspection

`env_container_stats` reads CPU, memory, network and PID values only for
containers owned by the current scopes or registered shared services. It never
enumerates other host containers. Each container is sampled over the configured
Docker/Podman socket; engine failures are counted as unavailable rather than
returned as host details. The panel accumulates a bounded 60-sample history while
the stats view is open, refreshes every two seconds and renders CPU/memory
sparklines plus CPU, memory and network deltas.

`env_clusters` lists Kubernetes clusters explicitly authorized for the client's
repositories. `env_cluster_namespaces({cluster})` returns at most 200 non-system
namespace names. `env_cluster_resources({cluster, namespace})` runs one fixed
read-only `kubectl get deployments,statefulsets,pods,services --output json` in a
non-system namespace, returns at most 200 structured resources plus a bounded
table, and never exposes raw objects. The panel filters that list locally by
kind, name, status, readiness and age. `env_cluster_events` returns at most 100
namespace events. `env_cluster_describe` reads one named resource from a fixed
kind set. `env_pod_logs` reads at most 1000 tail lines for one pod, optional container and
optional previous container instance. All output is bounded at 128 KiB. Kubeconfig paths and cluster
environment values are never returned. No apply, edit, delete, exec, attach or
arbitrary kubectl arguments are exposed.

## Provider surface

The shared HTTP server reads providers from the v2 `config.json` and resolves
each `tokenRef` from the process environment or the configuration root's
private `.env` at call time. `--provider-env-file /absolute/.env` adds an
explicit private fallback file for provider tokens only; its canonical target
must be a private regular file, so an operator-owned `.env` symlink can be used
without copying secrets. If your provider uses a custom or enterprise CA, export
`SSL_CERT_FILE` in the server's environment. Read-only capabilities include:

- `env_providers` lists the configured GitHub/GitLab providers with type, base
  URL, username and whether the token reference resolves. No token value,
  reference or secret-bearing header is returned.
- `env_provider_repository({repository})` resolves an authorized local
  repository's git remotes to configured provider repository references without
  a network call, so an application can open its provider change/issue list
  directly.
- `env_provider_repos({provider, query})` searches at most 20 repositories.
- `env_provider_changes({provider, repository, state})` lists at most 50 pull
  requests or merge requests; `state` is `open`, `closed` or `all`.
- `env_provider_issues(...)` lists at most 50 issues and excludes GitHub
  pull-request entries.
- `env_provider_pipelines({provider, repository})` lists at most 30 recent
  workflow runs or pipelines.
- `env_provider_jobs({provider, repository, pipeline})` lists at most 30 jobs.
- `env_provider_change({provider, repository, number})` returns one change with
  body, counts, timestamps, mergeable state, draft flag, normalized merge
  status, labels, assignees, requested reviewers and normalized CI check status;
  `change_files` returns at most 100 changed files
  with at most 48 KiB of aggregate patch text; `change_versions` returns at
  most 100 commits/versions.
- `env_provider_issue(...)` returns one issue with body and timestamps;
  `env_provider_issue_comments(...)` returns at most 50 issue comments/notes;
  `env_provider_discussions(...)` returns at most 50 GitHub review-thread
  comments (GraphQL, with thread id and resolved state) or GitLab discussion
  notes.
- `env_provider_job_logs(...)` returns at most 64 KiB of redacted job log text.

Outbound calls require HTTPS except loopback HTTP, refuse redirects (GitHub job
logs follow only a signed redirect target without credentials), time out after
12s, cap JSON responses at 1 MiB, and map upstream 401/403/404/429/5xx to
bounded refusals. Tokens are redacted from parsed responses.

Provider writes are preview-confirmed. The first call omits `confirm` and
returns the exact intent digest without an outbound write; repeating with that
digest performs the action. `requestId` is durable: the same ID and digest
replays the recorded receipt, a different digest is a conflict, and interrupted
attempts fail closed rather than resending. Receipts live in the private state
directory (bounded to 512, 50 returned) and are readable through
`env_provider_writes`. The write surface covers change/issue comments,
exact-head approval and unapproval, merge (GitHub merge/squash/rebase), issue
open/close, GitLab rebase,
discussion replies, discussion resolution, labels, assignees, pipeline
retry/cancel and individual job retry. GitLab resolution toggles the discussion;
GitHub finds the review thread containing the selected comment through GraphQL
and resolves or unresolves it. GitHub unapproval dismisses the configured
account's latest approval after re-reading the head.

## Async operations, Tasks and Events push

`env_execute` and `env_launch` return a durable operation handle immediately;
the accepted work continues independently of the request or event subscription.
Repeating the same `requestId` and content returns the same operation without a
second dispatch. Establish a host watch for `environment.operation.settled`
before dispatch, then retrieve the authoritative receipt with `env_operation`
after the event. Completion handling is event-based; no blocking wait tool is
advertised. This ordinary asynchronous tool-result shape
is the supported route for OpenCode, whose native MCP Tasks support is not
established.

Opted-in 2026-07-28 clients may negotiate the official
`io.modelcontextprotocol/tasks` extension. The server then returns
`CreateTaskResult` for supported operations and implements `tasks/get`,
`tasks/update` and cooperative `tasks/cancel`; a task ID is the durable
operation ID. Build/start failures remain ordinary completed tool results with
`isError: true`, not JSON-RPC task failures. Clients that do not declare Tasks
never receive a task-shaped result.

For completion push, the server advertises the official
`io.modelcontextprotocol/events` extension with two push-only event types:
`environment.operation.settled` and `environment.runtime.exited`. Terminal state and its replayable event are
written in one journal transaction. Events carry sanitized operation/task
identity, outcome, repository/app/target labels and readiness when known; they
never carry plans, logs, credentials or borrowed-resource identities. History is
bounded, cursors are resumable, and `truncated: true` reports a gap. Subscription
authorization is checked at subscribe and delivery, so two clients in the same
repository cannot observe one another's operations.

Runtime exits are observed only for exact process/container handles created by
this controller after successful startup. `env_operation.runtimeExits` retains
the authoritative observation without changing the startup result. Planned stops
are marked requested (or suppressed when cleanup already released the record).
Controller restart, missing observers and engine/connection failures are unknown,
not evidence of an application exit. The host adapter wakes only the originating
session for unexpected exits and never restarts applications automatically.

See [`docs/async-operations.md`](docs/async-operations.md) for the verified
protocol provenance, extension limits and the race-safe OpenCode-style
subscribe/submit/terminal-event/result-lookup workflow. Pinned Tasks/Events
contract snapshots and SHA-256 source IDs are recorded in
[`docs/upstream/SOURCE.md`](docs/upstream/SOURCE.md). OpenCode 2.4's merged
Events work (`anomalyco/opencode#65271`) supports push delivery and event
automations; this repository does not claim live OpenCode wake-up or native Tasks
verification, and it does not create host automations.

## OpenCode cutover via the stdio bridge

OpenCode can keep a local stdio MCP entry while the environment authority runs as
the shared daemon. The bridge is a stateless JSON-RPC proxy: it forwards tool,
Tasks and Events messages, modern per-request envelope claims and SSE
notifications, and synthesizes the standard HTTP routing headers. It creates no
state, runtime or extra authority and never prints the bearer token:

```json
"environment-mcp": {
  "type": "local",
  "command": [
    "/opt/homebrew/bin/bun",
    "/absolute/environment-mcp/dist/cli.js",
    "--connect",
    "--url", "http://127.0.0.1:PORT/mcp",
    "--token-file", "/absolute/private/environment-mcp-token"
  ]
}
```

Alternatively use `--token-env ENV_NAME` with the token in OpenCode's process
environment. The token file must be absolute, mode-0600 and owned by the current
user. Start the daemon separately with `--serve`; use a dedicated client entry/
token for this host. The bridge is tested through a real stdio MCP client against
the shared fixture. The local OpenCode `environment-mcp` bridge is the single
environment authority; the legacy `agentic-environments` entry was removed.

## OpenTUI and capability parity

Every agent action is declared once in `src/interface/capabilities.ts`. MCP tools
and the OpenTUI action API are two entry points over that registry. The UI uses an
authenticated capability transport on the shared HTTP listener:

```sh
bun dist/cli.js --ui \
  --url http://127.0.0.1:PORT/mcp \
  --token-env ENV_MCP_CLIENT_KEY \
  --title "Environment MCP"
```

The token environment variable is the same client key configured in
`clients.json`; only loopback HTTP URLs are accepted. Prefer a distinct client
entry/token for the human UI so its scope and receipts do not race an agent's
scope. The TUI executes agent-capability actions directly. It lists the capabilities
from the server, renders the action's JSON-Schema fields, invokes the same registry
handler MCP uses, and shows the structured result. `q` quits, `r` refreshes,
`Esc` returns/cancels, and Enter submits on the last field. `--ui` requires
`@opentui/core`, which is a normal package dependency; a `dist/cli.js` copied
without `node_modules` still runs stdio/shared MCP but not the TUI.

`src/ui/opentui.ts` exports `mountEnvironmentTui(renderer, api, {mount, onQuit})`
for an OpenCode-hosted OpenTUI root, and `runEnvironmentTui` for the standalone
host. `bun run build` also emits `dist/ui/index.js`, exposed as
`environment-mcp/ui`, so a plugin can import the controller/view without the CLI. If the plugin cannot expose a `CliRenderer`, it can use the exported
`createEnvironmentUiController` with `createHttpUiCapabilityApi` and render the
same states with its own OpenTUI components. The renderer imports only the UI
contract; it never imports MCP registration, listeners or service construction. `test/capability-parity.test.ts`
checks registry/MCP/UI names and schemas; the shared-server scenario checks the
real MCP tool list against the HTTP UI list. Execution is direct; there is no
approval surface or approval capability.

### OpenCode TUI plugin

The Environment MCP OpenCode TUI and server integration lives in the unified
[`@agentic-coding/opencode`](../packages/opencode/README.md) package under
`packages/opencode/src/features/environment/`. It presents the
environment inventory and execution surfaces, not the MCP tool list. It
registers a full-screen `environment` route, `/environment`, `<leader>v`,
`/git`, `/issues`, `/changes`, and a clickable home-footer chip. The shell has Applications,
Libraries, Infrastructure, History and Services tabs; the inventory shows
glyph target summaries (`⚒` build, `✓` test, `▶` run), git branch and
modified/added/deleted counts with ahead/behind, and current run status;
application detail with git/status, targets, owned resources and recent
receipts; a target picker; a live operation view with build steps/logs; and
owned logs and telemetry. An authenticated SSE invalidation stream updates
status/history/git while the panel is open; 15s/30s reconciliation polling
covers missed events and external changes. Build/test/run execute directly and
stream progress before showing the settled receipt. The plugin never constructs MCP registration, listeners, journals,
runtime adapters or an approval surface.

Install the unified plugin via `bun run plugin:install` or see
[`packages/opencode/README.md`](../packages/opencode/README.md) for setup details.

For push troubleshooting, the location-scoped OpenCode plugin RPC
`environment-push-v1.diagnostics` accepts `{}` and reports connection and replay
state, the latest failure stage for each stream, and any sticky tracking failure.
Stream failure detail clears when that stream recovers. The stdio bridge's
`Bridge request failed` errors include an HTTP status, invalid-response category,
or allowlisted transport code when available. These diagnostics omit credentials,
response bodies, and raw error text. Inspect durable receipts before retrying an
operation after a bridge failure.

Open with `/environment` or `<leader>v` (default `ctrl+x v`). Override
`ENVIRONMENT_MCP_URL`/`ENVIRONMENT_MCP_TOKEN_FILE` or pass `url`/`tokenFile`
plugin options. `bun run plugin:lint`, `bun run plugin:type-check`, and
`bun run plugin:test` are the gates for the unified plugin package. The adapter generates a fresh `requestId` for each exact
review. The current capability registry exposes git read/actions, linked
worktree execution, provider reads and guarded writes, app/target configuration
writes, scoped container stats and read-only Kubernetes inspection including
namespace events, bounded describe and pod logs. It does not yet expose pod
attach or exec; those screens are intentionally not claimed.

## Read-only v2 catalog compatibility

This explicitly selected reader copies **only public catalog metadata** from an
existing v2 definitions file. It does not import execution settings, dependency
bindings, credentials, native state or ownership, and does not call either app's
configuration loader:

```sh
bun dist/cli.js --format v2-catalog \
  --config /absolute/v2/environments.json \
  --repository /absolute/repository
```

Repeat `--repository` for every authorized root. This is separate from the
standalone manifest, whose repository allowlist is in the manifest itself.
The response states `validation: v2-catalog-metadata-only` and
`dependencyDeclarations: not-imported`; discarded execution fields have **not**
been validated as runnable plans. No implicit v1/v2 configuration discovery.
Both legacy inspection formats can display linked or duplicate app records for
reconciliation; they cannot execute them. Before switching to the native v2
runtime, authorize the verified primary repository directory in `config.json`
if only a linked directory was authorized, and retain one app for the family
in `environments.json`.

## MCP contract and bounds

`env_list({repository?, offset?, limit?})` returns `apps`, each with public target
and declared dependency metadata, `total`, `nextOffset` and explicit inspection-
only semantics. It is the new package contract, not a byte-compatible replacement
for either existing tool output. Offset defaults to 0; page size defaults/maxes to
10. Configurations are bounded to 256 KiB, 64 repositories/apps/services and 256
total targets. MCP stdio input is bounded to 64 KiB; result JSON to 128 KiB.
Symlink configuration files and changed directory/allowlist identities refuse.
This is not an OS sandbox against same-user filesystem replacement races.

## Shared controller and exact dependency review

Use the standalone manifest, an existing canonical user-owned mode-0700 state
directory outside every authorized repository, and explicit client definitions:

```json
{
  "version": 1,
  "clients": [{
    "id": "developer",
    "repositories": [
      "/absolute/canonical/repository",
      "/absolute/another/repository"
    ],
    "tokenEnv": "ENV_MCP_CLIENT_KEY"
  }]
}
```

A legacy single `repository` field remains accepted. Each repository gets its
own scope, owned ledger and operation authority; tools route by an explicit
`repository` or by an unambiguous app identity. `env_status` and `env_history`
accept `repository`; ambiguous app actions refuse instead of guessing. Supply a
securely generated client key through the named process environment
variable; do not put credentials in either JSON file. Then start one controller:

```sh
bun dist/cli.js --serve \
  --config-dir /absolute/v2/config-dir \
  --state-dir /absolute/private-state \
  --clients /absolute/clients.json [--idle-timeout-sec 1800]
```

Optional `--port` pins the listener port; otherwise an ephemeral
numeric-loopback port is used. Optional `--idle-timeout-sec N` stops owned
apps and closes clean scopes after N seconds without any capability use; it is
disabled by default. Idle cleanup enumerates exact owned app/workspace instances,
so two worktrees of one app do not create an ambiguous public stop loop. A busy,
in-flight or inspection-required operation keeps the scope open. Observation of
a closed scope never reopens it;
the next execution action creates a fresh scope, while historical operation,
history, log and telemetry reads remain available. Borrowed services are never
touched. The HTTP MCP endpoint is `/mcp`. Client keys
bind to fixed principals and one or more repository scopes at startup, never to
caller-authored owners or automatic OpenCode session IDs. This is local bearer auth,
not OAuth or a remote deployment. Compatibility metadata input is not accepted
as a shared-controller manifest. No application starts automatically.

### Agent MCP tools in shared mode

- `env_telemetry({app, traceId?})` reads the bounded in-memory OTLP/HTTP JSON
  logs and trace summaries captured for one owned shell run or Compose collector
  telemetry capture; a trace id returns its spans and parent/child tree, which
  the agent OpenTUI renders as an indented terminal tree. Borrowed services are
  never captured.
- `env_services({})` lists configured service bindings, their optional
  `start: {app, target}` descriptor, readiness and controller-wide shared state/
  leases. It is observation only; start through `env_execute` on the declared
  target.
- `env_history({offset?, limit?})` lists recent durable operation summaries for
  this scope: state, revision, occurrence time, inspection marker and whether a
  result exists. It omits frozen plans, borrowed identities, credentials and
  resource handles. Use `env_operation` for one receipt.
- `env_execute({requestId, app, target})` admits and dispatches one configured
  target directly. The same request id and intent returns the same operation; it
  never re-runs. Command exits are reported exactly (nonzero = failed). Compose
  startup claims the containers it created and reports `starting` until endpoint,
  Docker health or running readiness passes (bounded 60 s). Each receipt names
  `readinessSource`; running-only is not claimed as application health.
- `env_git({repositories?})` reads bounded branch, dirty-file, ahead/behind and
  detached-HEAD status for the authenticated repositories. It is read-only and
  never fetches, checks out, stages or commits.
- `env_git_changes({repository, session?})` lists bounded changed paths with
  staged/worktree status, relative to the application repository; paths outside
  it are omitted. `session: true` uses the supplied working-directory
  repository.
- `env_git_diff({repository, path, side?, session?})` returns one bounded unified
  diff for a path from the current change list. `side` selects `all` (HEAD vs
  working tree), `staged` (HEAD vs index) or `worktree` (index vs working tree).
  Untracked regular files are diffed against `/dev/null`; binaries, directories
  and symlinks are refused. It is read-only and does not fetch, check out, stage
  or commit.
- `env_git_branches({repository, session?})`, `env_git_worktrees(...)` and
  `env_git_remotes(...)` list local branches, linked worktrees and remotes with
  current/upstream/ahead/behind, locked/prunable state and sanitized URLs.
  `env_git_log(...)` lists at most 50 current-branch commits with author, date
  and ref names; `env_git_commit(...)` returns one commit's full message,
  parents, file stats and a bounded unified diff.
  `session: true` resolves the supplied working directory as a git repository
  and bypasses the configured allowlist; this is the any-cwd surface.
- `env_git_action({repository, session?, action, ...})` runs one direct guarded
  git action: `fetch`, fast-forward-only `pull`, `checkout`, safe
  `branch-delete`, `worktree-add`/`worktree-remove`,
  `remote-add`/`remote-remove`, or `stage`/`unstage`/`stage-all`/`unstage-all`.
  Mutations refuse a dirty worktree, the current worktree, branches in use,
  existing paths, paths inside the repository and active operations. Available only with the execution surface (shared HTTP mode).
  `session: true` allows the agent's working-directory repository, including
  repositories outside the configured allowlist. Authenticated local clients
  can therefore target any local git repository through this flag; only the git
  surface is exposed, never environment execution.
- `env_git_write({repository, session?, action, ..., requestId, confirm?})`
  previews and confirms higher-risk git writes: `push`, `push-force` with an
  exact `--force-with-lease` bound into the intent digest from the local
  remote-tracking ref (a moved ref forces a new confirmation), `branch-create`,
  `push-tag` (with a remote picker when more than one remote exists), lightweight
  or annotated `tag`, `tag-delete`, `branch-rename`,
  `remote-set-url`, staged
  `commit`, `commit-all`, `stash`, `stash-pop`/`stash-apply`/`stash-drop`,
  `merge`, `rebase` and `rebase-abort`. The first call returns the exact intent digest without
  running git; repeating with that digest executes it. Merge/rebase require a
  clean worktree and refuse the current branch. `commit` keeps the current
  index; `commit-all` stages every change first. Replay protection is
  process-local; git itself is the durable record of the result.
- `env_status({repository?, workspace?})` reads scope state and owned container IDs. Borrowed
  services never appear and are never stoppable through this surface. A
  workspace outside the authorized repository family returns an empty bounded
  observation rather than an authorization refusal; pass `repository` to select
  an explicit authorized scope.
- `env_inspection_resolve({operationId, confirm?})` previews or resolves one
  interrupted operation's inspection hold. The preview returns the exact
  confirmation digest and blocker counts. Apply refuses while any owned resource
  or unreleased shared service remains, preserves the operation and terminal
  history, and grants no execution or cleanup authority.
- `env_stop({app})` removes only containers or stops only shell-process groups
  recorded as created for that app in this scope. Partial cleanup leaves the
  remainder recorded, not forgotten.
- `env_logs({app, tail?})` reads bounded Docker/process logs from owned resources only,
  with configured secret values redacted. A successful stop captures the last
  bounded redacted log window in memory, so a later read returns
  `historical: true` and `retainedAt` for this controller lifetime. It is not
  durable across restart.
- `env_operation({operationId, progressOffset?})` reads this scope's immediate
  durable receipt, or live redacted output and active launch step durations for
  an issued operation. Pass the returned offset to receive only newer output;
  `reset` replaces the local buffer. Live output is in-memory and bounded, and
  is not a poll loop, implicit retry or resource capability.

### Execution and diagnostics

Execution is direct: `env_execute` admits and dispatches the exact configured
target in one step. A pre-established `environment.operation.settled` host watch
wakes the agent, which retrieves the receipt with `env_operation`. There is no approval
listener, access file or operator API. The private bounded diagnostics log at
`STATE_DIR/diagnostics.jsonl` remains available for local troubleshooting; it is
never an HTTP surface and never contains plans, arguments or credentials.

### Storage, restart and shutdown

Use a canonical, user-owned private state directory on a local Unix filesystem
that supports normal SQLite locking. Network/shared state is unsupported. The
controller holds a SQLite lock on `controller.guard.sqlite` for its lifetime;
the persistent file itself does not indicate ownership. Do not open, replace or
remove it or manipulate `controller.lock` while a controller might be running.
A suspended controller still owns the state. After abrupt exit, start the new
controller normally: it can reuse its marker without manual clearance. This
does not confer ownership of saved runtime processes or repair damaged data.

Stop legacy controllers cleanly before upgrading. If a legacy `controller.lock`
directory remains, the new controller leaves it untouched, even if empty. Only
quarantine that exact directory offline after independently ruling out all
controller ownership and preventing concurrent starts. If unsure, leave it
untouched. Unknown artifacts also require offline inspection. To roll back after
an abrupt exit, start the new version and stop it cleanly before starting the
old version: clean shutdown removes the marker, but an abrupt exit deliberately
leaves it in place to block legacy startup.

Configure one app per local Git repository family, using a repository directory
in the primary checkout. Linked worktrees inherit that app's targets and defaults.
Choose an explicit target (optionally labeled with a profile) for a different
setup instead of creating a worktree-specific app. Execution uses the configured
repository for authorization and the worktree for sources and instance identity.
An unconfigured family is
still available for Git browsing, not configuration editing or execution.

Legacy linked or duplicate records are refused without migration. Run
`environment-mcp --doctor --config-dir /absolute/config-dir` locally for the
conflicting IDs and primary checkout. Back up the actual configuration first.
Retain one primary record, move variants into explicit targets/profiles, update
defaults and cross-app references, then remove the rejected records. If rolling
back, revert the software and restore your verified backup if you edited the
files. Do not assume a historical `~/.config/agentic-coding-v2` directory exists
or recreate it as a backup.

`env_refresh({})` reloads the v2 environment definitions for future executions
without restarting the shared HTTP server or discarding receipts and retained
logs. It is also available through the registry-derived UI capability transport.
Refresh refuses with `configuration-busy` if **any client** has in-flight
admission or unresolved execution work, or another capability request is in
progress. A confirmed configuration write evaluates owned workloads only for the
app whose definition it changes or deletes; creating an app or target, or editing
an unrelated app, is not blocked by another app's running workload. The MCP error
explains which categories blocked the request at the rejecting gate, without
exposing identities, paths, secrets, or counts. Use `env_status`
and operation receipts you are already authorized to see. Wait for active work
or other requests to settle, and resolve inspection-required operations with
`env_inspection_resolve` before retrying. Refresh never stops resources itself.

A confirmed configuration write blocked by its execution guard also returns
`configuration-busy`. If it instead reaches shared refresh and that gate is
busy, the original configuration file is restored and MCP retains
`configuration-refresh-invalid` with an explanation of the rollback and its
blockers.

The reload validates the complete configuration before synchronously publishing
it. Invalid input or a changed repository allowlist returns the sanitized
`configuration-refresh-invalid` refusal and leaves execution definitions unchanged.
Client bindings, authorization and secret values (including `.env`) are not
reloaded; restart for those changes. Referenced configuration sources are read
through the normal loader; no commands or readiness probes run during refresh.
`env_list` remains a fresh inspection of files on disk, not proof that execution
has refreshed. After editing definitions, call `env_refresh` successfully before
executing with a **new request ID**; existing request IDs retain their old receipt.

The package owns `environment.sqlite` with its own application/schema identity;
it never opens native v1/v2 state. `diagnostics.jsonl` is a separate bounded,
sanitized event log for controller troubleshooting; it never contains credentials,
plans or tool arguments. Synchronous `BEGIN IMMEDIATE` transactions and
FULL durability fence operation transitions. A private directory lock permits
one controller; no PID/age-based lock takeover. Startup interrupts prior active
scopes and in-flight operations. Only previously issued uncertainty is marked
inspection-required; it is never reissued automatically. Historical receipts
remain readable.

The initial journal caps retained scopes at 64, operations at 128, plans at 128 KiB and result receipts at 32 KiB. At scope or operation capacity the journal
evicts only the oldest inactive scope with no owned resources, no live review/
issuance and no inspection-required uncertainty; active/scoped-resource history is
never silently deleted, and capacity refuses when no safe scope exists. This is
bounded retention, not idle expiry. Model tools cannot choose another state file
or send executable plans.
Normal SIGINT/SIGTERM joins listener shutdown and releases the original lock. Changed files or uncertain
close retain inspection barriers. After a crash, confirm the old host is stopped
before inspecting any stale lock/access file; do not delete the database to force
reuse. Owned cleanup is limited to resources recorded by issued operations.

## Live installer-space prerequisites

The repository is configured for a real Mocked attempt, but three external inputs
are still required and none may be guessed:

1. **Build credentials.** The image does not exist locally and the v1 Dockerfile
   requires a BuildKit `settings` secret for Artifactory. This package does not
   read `~/.config/agentic-coding/.env`. Either add a `docker-build` executable
   with an explicit file-path secret reference, or build externally and declare
   the resulting immutable image. Template, file and env BuildKit secret modes are
   supported now.
2. **Redis.** Only PostgreSQL is running. The Mocked app also needs Redis. A
   Compose file may start Redis as an **owned** service on the existing
   `document-service-mocked_devenv-local` network while borrowing PostgreSQL; that
   plan is executed as a whole. Existing PostgreSQL must not be recreated,
   reconfigured or attached.
3. **Application secret.** The app references `ICON_APPLICATION_MASTERPASSWORD`;
   it must be supplied as a declared reference at daemon start, never written into
   the manifest or a result.

Once those are provided, start the shared server with the new manifest, execute
the exact build and Mocked targets through `env_execute`, inspect bounded
logs/status, and stop only owned containers. No
existing container or volume may be removed. This live step has **not** been run;
the current suite uses fakes and does not certify Docker/Compose/PostgreSQL parity.

## Capability parity with the OpenTUI

All agent actions are declared once in `src/interface/capabilities.ts`. MCP tools
and the OpenTUI action API are two entry points over that registry. A standalone
OpenTUI injects an in-process registry; the OpenCode plugin uses the same
interface over the authenticated loopback HTTP transport. `test/capability-parity.test.ts` verifies identical action
names, shared input schemas and neutral UI labels, and rejects entry-point-local
action tables. The standalone renderer and built `environment-mcp/ui` entry are
implemented.

## Development and verification
```sh
bun run lint
bun run type-check
bun run test
```

The complete standalone suite (including `opencode-plugin/test/`) covers
v1 lifecycle decisions, strict manifest validation, the copied-artifact
stdio contract, the Unix-socket Docker observer, direct execution/idempotency,
owned-only cleanup, multi-repository routing, idle scope closure/rebinding, container telemetry, trace browsing,
the environment model/keybind helpers,
fake-runtime command/Compose execution and fake-binary network/Helm lifecycle
behavior. The suite itself does not start a real Docker/Compose/Kubernetes/Helm runtime,
database or engine. A separate disposable live Docker check created a temporary
bridge, ran a Redis container, attached it to a temporary Compose service,
confirmed removal refusal while attached, then removed the container, Compose
project and bridge. A second live check started a temporary Compose OpenTelemetry
collector with a generated TLS receiver configuration, posted synthetic OTLP
JSON through its HTTP receiver, and captured the exported trace. A third live
check created a disposable kind cluster, installed a tiny Helm chart with the
real executor, waited for the Deployment to become available, uninstalled the
release and deleted the cluster. A fourth live check used an installed Podman
machine: built a local image, ran a Podman Compose service, resolved its
container ID, created a bridge, ran a container, attached it, confirmed removal
refusal while attached, then removed all resources. No test resource remained;
the Podman machine was stopped afterward.
See the OpenSpec change verification notes for measured runs and limits.

See [test performance and coverage trade-offs](docs/test-performance.md) for the
saved local baseline, rule-test conversions and remaining test-cost hotspots.

A separate lightweight local Unix-socket HTTP fixture verifies the read-only
Docker adapter and dependency binding service: ready reuse, identity freezing/
replacement refusal, withheld Env/health-log values, unready/absent/unknown
distinctions, response-size bounds and refusal to borrow as owned. It asserts
only GET requests occur. This fixture is not a real Docker daemon or database.

One combined durable journal/HTTP MCP scenario verifies scope isolation, direct
execution, one-time dispatch, immutable replay and conservative reopen using a
fake inspection boundary. One copied-artifact shared CLI scenario checks the
single capability surface, private state and shutdown of the original listener.
A separate fake-runtime scenario verifies direct build/test/Compose execution,
one-time dispatch, nonzero-exit failure, env-reference redaction, owned-container
status/logs/stop and the absence of borrowed services from cleanup. It does not start Docker, a Compose project or a database.

See [PROVENANCE.md](PROVENANCE.md) for copied/adapted behavior and the active
`mcp-v1-environment-parity` OpenSpec change for the remaining work.

See [docs/architecture.md](docs/architecture.md) for the MCP-focused module
boundaries, source-backed v1 parity matrix and installer-space dependency trace.
