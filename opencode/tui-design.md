# OpenCode plugin TUI design and evidence

Start with the [terminal branch of ui-design-delivery](skills/ui-design-delivery/SKILL.md).
The host owns slots, modal lifecycle and keymap dispatch; plugin code owns the
interaction state and explicitly passes presentation roles to shared components.

| Owned surface | Architecture and role fit | Existing checks and gaps |
| --- | --- | --- |
| Developer review | Composer-top slot with scoped navigation, host dialogs and native diff; base/muted text, raised surfaces and selection (raised fallback), diff added/removed text. Warning fits pending/rejected work; info on editor chrome is a pre-existing generic accent, not a pattern to copy. | `review-story.test.tsx` mounts the real registered slot; `file-diff.test.tsx` checks diff interaction. Fixture colors, modal behavior and focus are not host/theme compatibility evidence. |
| Agent tree | Host sidebar, scoped row focus and host dialog; raised base and selection roles fit; error/warning/success represent agent outcomes. Raw hue for current session identity is an existing mismatch. | `sidebar.test.ts` checks row interaction and focus return on folding; real sidebar key dispatch and custom themes are not established. |
| Event watches | Host sidebar with refresh and loading/empty/warning states. Raised base and base/muted text fit; warning is status, but raw hue on Refresh is an existing action-color mismatch. | `sidebar.test.ts` covers refresh activation/hover; actual host keymap and rendering are gaps. |
| Vim | `/vim` command opens a host session panel with native embedded terminal. Panel focus bridges to the terminal, Vim owns its palette, and errors use host toast feedback. | `process.test.ts` checks the local PTY process boundary, not host panel focus/resize and coexistence with OpenCode keys. |
| Shared `tui-components` | Caller supplies content and colors; primitives own presentation and report intent. Preserve supported text/surface/selection/diff roles; caller-supplied `accent` is not permission to borrow feedback colors or raw hues. | `presentation.test.tsx` and `extended-presentation.test.tsx` cover focus, diff interaction, narrow tree rows, and adaptive output/list behavior, not integration with host theme resolution. |

The OpenSpec worktree extension has no owned terminal layout. Do not import the
upstream story registry, `StoryFooter`, internal action/formfield tokens or theme
schema to close these gaps. Check the installed plugin API when choosing an
action/focus role; if no supported equivalent exists, record the adaptation.

## Walkthrough of the delivery paths

- **Material plugin interaction:** A new keyboard mode in review enters
  `openspec-explore` → `ui-design-delivery` terminal branch. Record the host's
  scoped keymap and composer-slot pattern, base/muted/raised/selection roles,
  entry/exit and constrained layout states, the review story and assertions,
  and a PTY plan or gap. `openspec-apply-change` follows the handoff and reports
  renderer and host evidence separately. `verify-workflow` assigns the
  generalist the terminal acceptance check (and considers the accessibility
  lens for focus risk); an OpenSpec artifact review applies the same check when assigned.
  For direct work under `opencode/`, `AGENTS.md` links the same guidance and
  the direct review receives the same fields instead of OpenSpec artifacts.
- **Unrelated material web UI:** Explore and Apply load the ordinary skill,
  record product patterns and use authorized exact-worktree Browse evidence
  or a gap. No plugin story, terminal tokens or PTY requirement.
- **Established trivial or non-UI work:** A copy correction or a server-only
  refactor skips the design skill and terminal acceptance fields, not normal
  focused validation and review.

This change has no authorized actual-host PTY preview. No evidence was collected
for host keymap arbitration, theme resolution, or narrow/wide live rendering;
the local story is separate evidence only.
