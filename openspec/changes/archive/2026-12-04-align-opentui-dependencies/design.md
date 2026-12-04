## Context

OpenCode 2.4.3's tagged source pins Core and the Solid adapter to 0.9.9 and Solid to 1.9.17. Latest stable Core and adapter are 0.9.13; even OpenCode 2.4.4 ships 0.9.12. The standalone environment executable imports Core outside the host.

## Goals / Non-Goals

- Match hosted dependency declarations and lockfiles to the host without changing the OpenCode SDK, enabling plugins, or altering install paths.
- Upgrade standalone Core independently. Preserve existing behavior with minimal API migrations.
- No shared components, consumer redesign, host upgrade, live validation, or unrelated dependency churn.

## Decisions

- Update the six dependency pairs independently with the existing Bun lockfile workflow. Keep package roles and existing host integration intact.
- Preserve host-owned rendering resources, including syntax styles and existing fallbacks, and preserve `/git` and developer-review interactions.
- Scope overlap with `mcp-v1-environment-parity` to compatibility fixes in its delivered surfaces. Its 149/149 tasks and files are already at the base, and neither its artifacts nor scope will change. Escalate concurrent ownership or substantial redesign to the parent.

## Risks / Trade-offs

- Passing lint, type checks, builds, and local functional suites does not verify behavior inside a live OpenCode host. Report that limit explicitly.
- Keep both dependency targets intentional; do not make a single renderer version resolve across projects by hoisting or bundling another copy into the host.
