## Context

Environment MCP registers tools through a shared capability registry and serves direct stdio, authenticated HTTP and a stdio-to-HTTP bridge. It currently has no skills. Official documentation at https://modelcontextprotocol.io/extensions/skills/overview requires resources and an `io.modelcontextprotocol/skills` declaration via server/discover, skills/list, skills/get, resource reads and manifest metadata. SDK support must be verified, not assumed.

## Goals / Non-Goals

**Goals:** Protocol-native skill discovery; standalone bundled content; reuse-first guidance aligned with actual configuration schemas and authorization; identical public content across transports.

**Non-Goals:** Host-side skill activation or approval, custom discovery tools, automatic runtime execution, arbitrary filesystem serving, cross-server access grants, infrastructure redesign, or optional directory reads.

## Decisions

- Bundle a static skill and concise supporting references into the built server. Compute complete SHA-256 manifests from precisely the bytes served. Do not rely on source-tree files at runtime.
- Implement official extension handlers centrally and reuse existing server construction. Prefer SDK support; if unavailable, use a small typed protocol adapter that implements required discovery and methods without pretending custom tools are the extension. Check the authoritative published extension and actual SDK schemas before implementation; document the supported revision and any compatibility boundary.
- Expose one complete skill in list/get, valid unchanged frontmatter, explicit TTL/cache scope and required complete-result fields. Unknown skill/file URIs return -32602. Exact allowlisted resource URIs avoid path traversal and arbitrary file reads. Do not advertise directoryRead support.
- Ensure authenticated HTTP and bridge paths preserve skills/resources requests and responses, origin routing and existing authentication. Public static guidance does not bypass transport authorization.
- Guide agents to inventory accessible infrastructure across applications first, check compatibility and reuse supported dependency/lease/network mechanisms. Distinguish shared owned resources from borrowed/external resources; never turn consumption into cleanup authority. Cross-server discovery requires host-provided authorized connections and explicit approvals where required; no invented federation.
- Guidance must use actual existing tools and target schema, preview/digest/revision authoring flow, secret references and honest readiness evidence. Skill instructions do not grant execution permissions. Do not duplicate action handlers outside the capability registry.

## Risks / Trade-offs

- [SDK/host support is evolving] → Verify extension contract against upstream, test real JSON-RPC paths, document host support limits; stop on an unresolvable compatibility decision.
- [Static guidance drifts from tools] → Derive examples from current schemas and keep focused content assertions/manual review in addition to functional protocol tests.
- [Resource reads expand access] → Serve only embedded known bytes; preserve authentication and reject unknown URIs.

## Migration Plan

Additive server capability. No configuration or state migration. Existing clients continue using tools; extension-aware hosts can discover skills. Rollback removes the extension and embedded assets.
