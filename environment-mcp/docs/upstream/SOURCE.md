# Pinned upstream extension contracts

These files are immutable local snapshots used to review the Environment MCP
Tasks and Events implementation without network access. They are not runtime
dependencies.

## Tasks

- Repository: `https://github.com/modelcontextprotocol/ext-tasks`
- Commit: `cc9aaac1047a9440b07486e38f37060bbebeef4c`
- Commit date: `2026-11-04T22:09:51Z`
- Immutable schema directory: `schema/2026-07-28/`

| Local file | Upstream path | SHA-256 |
| --- | --- | --- |
| `ext-tasks-cc9aaac/schema/2026-07-28/schema.ts` | `schema/2026-07-28/schema.ts` | `35a4ae593e60410716196773b5b63e8cb4677ddb49edc1afb8bbb43753dda4e7` |
| `ext-tasks-cc9aaac/schema/2026-07-28/spec.types.ts` | `schema/2026-07-28/spec.types.ts` | `a34751c63a0858e42764fe74079f4a3dca82e323f0e1d1570510c713f74de8a8` |
| `ext-tasks-cc9aaac/schema/2026-07-28/spec.schema.json` | `schema/2026-07-28/spec.schema.json` | `78f0902444e03fc687f262ce796a48af06c02bc67be3d1bf36b7a2ffbb83d0fa` |
| `ext-tasks-cc9aaac/schema/2026-07-28/schema.json` | `schema/2026-07-28/schema.json` | `bf30afb7ac251e3e22c037b7a685f60ef6603031b5484c0d08b1fa0bbe86d460` |
| `ext-tasks-cc9aaac/specification/2026-07-28/tasks.md` | `specification/2026-07-28/tasks.md` | `5fc22b9b5ff248703927c69855f751a061c2d6170f4dc3923204452f859f91a5` |

## Events

- Repository: `https://github.com/modelcontextprotocol/ext-events`
- Commit: `c77b84395eff0ae32f53b0516c2214fe276ed050`
- Commit date: `2026-11-20T19:30:26Z`
- Specification stage: Beta

| Local file | Upstream path | SHA-256 |
| --- | --- | --- |
| `ext-events-c77b843/specification/beta/events/events.mdx` | `specification/beta/events/events.mdx` | `9ede0b8034524b149464d5b69193a053798cc7e2427a4a1eb22d3eb0a993e55d` |

The installed `@modelcontextprotocol/server`/`client` `2.4.0` packages keep
Tasks wire types as deprecated `2025-11-25` interoperability vocabulary and do
not provide a Tasks runtime. They are not evidence for the modern extension.
The snapshots above are the contract used for the local adapters.
