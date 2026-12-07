## 1. Diagnostics

- [x] 1.1 Capture the baseline actual MCP refusal message in an isolated local transport fixture before changing rendering.
- [x] 1.2 Derive safe actionable blocker categories from existing gates and carry them through MCP results; preserve predicates, ownership, and refusal behavior.
- [x] 1.3 Update relevant controller documentation.

## 2. Verification

- [x] 2.1 Verify actual MCP transport text, stable refusal and hidden-scope redaction with a small representative functional fixture; cover other rules at the lowest suitable boundary.
- [x] 2.2 Run focused checks, required lint, typecheck and build, and measure the complete unfiltered suite per AGENTS.md without live service execution.
