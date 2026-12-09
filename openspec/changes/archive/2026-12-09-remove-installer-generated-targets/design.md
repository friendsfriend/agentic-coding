## Context

The installer derives generic shell targets from Environment MCP package scripts before writing a fresh inventory; existing files follow a separate preservation path.

## Goals / Non-Goals

**Goals:** Register the checkout with empty targets and defaults without inspecting repository metadata for targets. Preserve existing files byte-for-byte.

**Non-Goals:** Change schemas, runtime target execution, or existing user data.

## Decisions

Remove the inference code rather than adding a flag or retaining an opt-in generator. Keep the existing checkout registration and file-preservation logic.

## Risks / Trade-offs

Fresh installations no longer offer generic actions out of the box; users add the actions they need explicitly. Existing installations require no migration.
