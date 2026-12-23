#!/usr/bin/env bash
# Checks for the packages and OpenCode asset installer.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
"$root/scripts/test-stow.sh"
bun test "$root/environment-mcp/test/install-config.test.ts"
for package in environment-mcp packages/opencode; do
    (
        cd "$root/$package"
        bun install --frozen-lockfile --registry https://registry.npmjs.org/
        bun run lint
        bun run type-check
        bun run test
    )
done
