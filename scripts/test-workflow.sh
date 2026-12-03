#!/usr/bin/env bash
# Checks for the remaining packages and OpenCode asset installer.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
"$root/scripts/test-stow.sh"
for package in environment-mcp opencode/plugin/agent-tree opencode/plugin/vim; do
    (
        cd "$root/$package"
        bun install --frozen-lockfile
        bun run lint
        bun run type-check
        bun run test
    )
done
