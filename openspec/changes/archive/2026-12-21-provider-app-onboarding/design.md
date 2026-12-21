## Context

Shared mode validates the global repository allowlist and per-client bindings separately. Configuration refresh currently rejects changes to repository authority. Onboarding requires a narrowly scoped publication path through the existing configuration writer and capability registry.

## Goals / Non-Goals

Provision an exact checkout for the creating client from a configured GitHub or GitLab provider. Preserve existing local create and do not infer targets or run checkout-owned code.

## Decisions

- Keep operator policy in the authenticated client configuration. Bind confirmation to the client, normalized provider identity, canonical destination, selected branch and base revision. Never take a workspace root or grant recipient from a request.
- Store app, exact global allowlist entry and a separate keyed client grant in one atomic configuration replacement. Keep ordinary config refresh from changing client authority. Prepare and validate the new runtime bindings before committing; publish within the same synchronous admission fence as the configuration write.
- Construct the clone URL from the configured provider and validated repository identity. Isolate Git from ambient helpers, hooks, templates, URL rewrites, redirects and submodule initialization. Verify canonical path, exact origin and branch before publication. Refuse mismatched existing checkouts without changing them.
- Reuse the app-centric configuration form and its staged preview/confirm interaction. The established muted text describes actions and progress, the base text identifies the selected item, the raised input background indicates focus, and outcome colors remain reserved for actual status. `Ctrl+P` switches source only when enabled; `Tab` advances fields; `Up`/`Down` cycles provider, namespaced results or branches; `Enter` searches, selects or previews; `y` confirms; `Esc` backs out before a write is sent. Show the selected result and its ordinal within the viewport so the list does not push controls off short terminals. Default to the provider default branch and require explicit selection of a bare-name search result even when only one result is returned.

## Risks / Trade-offs

- Pin the canonical root and the identities of its trusted ancestors. Revalidate after provider I/O and before reserving the destination, starting Git in the reserved directory, publishing or cleaning up. A missing or replaced persisted checkout is quarantined with its grant and app; keep the records for operator reconciliation and write a sanitized diagnostic.
- Interrupted checkout preparation can leave filesystem artifacts. Keep them outside published authority and never delete a checkout that the operation did not create.
- Official TUI references: OpenCode upstream `AGENTS.md` TUI Stories and Theme Tokens, `tui-tests`, and `opencode-dev`. The `opencode-plugin/test/provider-create.fixture.ts` entry point mounts production `ConfigWriteView` with the production store and a fake capability client at 100×22 and 48×18. It submits the focused inputs with Enter and checks the search result ordinal, explicit namespaced selection, provider default, alternate branch and preview. Source switching and arrow movement are exercised through the store; actual-host key dispatch, confirmation and narrow/wide acceptance require authorization to run the real host in this worktree and were not exercised.
