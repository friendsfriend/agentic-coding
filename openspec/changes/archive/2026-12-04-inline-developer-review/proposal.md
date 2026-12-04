## Why

Pending review hides the implementation summary, change tree and feedback behind a launcher and modal, separating them from the session prompt. Show this workflow in the session and reserve a modal for detailed diff inspection.

## What Changes

- Mount the main pending review directly above the prompt with separate padded, bordered summary, changes and feedback sections, informed by the repository's `/git` layout.
- Give the collapsible tree visual prominence, colored file and directory totals, and indicators for files with priority hunks. Open only the selected full frozen diff in a modal.
- Keep direct general feedback and a single explicit Finish action; preserve safe confirmation, draft retention and review authority.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `developer-review`: inline review presentation and diff-only modal.

## Impact

Developer review TUI, related shared presentation if needed, documentation and local renderer tests. No `/git`, review server, RPC authority or host changes.
