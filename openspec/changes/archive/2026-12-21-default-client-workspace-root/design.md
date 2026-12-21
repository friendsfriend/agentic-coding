## Context

Shared mode reads `clients.json` at startup and binds provisioning to each authenticated client. The provisioning path already pins the root and verifies it again when executing a confirmed request.

## Goals / Non-Goals

Configure a default root once while preserving existing per-client configuration. Provider identity, confirmation, and repository grants retain their existing rules.

## Decisions

Use an optional top-level `workspaceRoot` in version 1. Select the per-client root first, then pin the selected root through the existing verification path. Falling back after a failed override would silently write outside the operator's chosen root for that client.

## Risks / Trade-offs

Enabling the server default grants provisioning eligibility to all authenticated clients without overrides. Each successful confirmation still publishes an exact grant only for its creator.

## Migration Plan

Existing files need no migration. Operators opt in by adding the field and restarting. Removing the field and restarting restores per-client-only provisioning; existing checkout grants persist.
