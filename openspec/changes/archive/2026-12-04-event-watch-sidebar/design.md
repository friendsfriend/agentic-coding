## Context

The agent-tree plugin already mounts the native sidebar using OpenCode 2.4.3 public APIs. The copied baseline includes environment completion routing based on host automations. Public installed declarations expose `context.client` and `experimental.automation.list`, but the TUI reactive cache has no automation collection. V2 documentation fetches were blocked by HTTP 403; installed published declarations are the initial compatibility evidence.

## Goals / Non-Goals

**Goals:** Show registered event watches in the current session family; preserve the tree; accurately distinguish active subscriptions from blocked agents; provide a small read-only, theme-aware section with bounded scrolling.

**Non-Goals:** Modifying subscriptions, operation routing, host databases, environment runtime behavior, displaying sensitive payloads, or asserting live transport health from automation status.

## Decisions

- Extend the existing plugin with a separate section/component and pure presentation rules. No additional plugin configuration is required for users already loading agent-tree.
- Use the public client's automation list API with explicit scope. Scope by automation ownership (including code/shell watches), not only prompt destination. Do not assign watches from other families by parsing names or action text.
- Verify exact published API/event contracts before implementing. Load on mount and family changes; use genuine public automation change notifications if supported. If no such notifications exist, offer an explicit Refresh control and document that the display is a snapshot until refresh/navigation. Do not invent event names, poll, read private storage or silently claim live updates. Report this supported fallback in the implementation result.
- Coalesce event-driven refreshes if available; prevent older responses and disposed components from overwriting the current family. Errors must clear or visibly mark stale results, never masquerade as no watches.
- Show only safe metadata (agent identity, watch name, server, event and registered active/paused status). Active means registered, not connected or blocked. Completed watches can be omitted from the waiting-oriented section. Sanitize control characters and keep long values bounded by the sidebar viewport. Do not render arguments, code, commands, prompts or payloads.
- Remain read-only. A persistent routing watch can exist without pending operations; label it as a registered watch rather than pending operation work.

## Risks / Trade-offs

- Experimental host API changes → use actual installed public types and document the supported version; visibly report unsupported/unavailable reads.
- Missing public change notifications → explicit manual refresh rather than fabricated subscriptions or unbounded polling.
- Cross-family leakage or out-of-order requests → ownership filtering and generation/lifecycle guards, exercised at a functional controller boundary.
- Fake-backed tests cannot prove TUI runtime compatibility → report manual rendering/keyboard/transport validation as unperformed.

## Migration Plan

Existing agent-tree loading remains unchanged. Rollback removes only the new section and modules. The original checkout remains untouched; copied user changes are not part of this feature's review scope and must not be reverted, committed or archived as this change.

## Open Questions

Confirm whether OpenCode 2.4.3 publishes automation change events. This determines live updates versus the documented manual-refresh fallback, not sidebar feasibility.
