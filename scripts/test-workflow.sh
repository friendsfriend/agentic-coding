#!/usr/bin/env bash
# Checks for the remaining packages and OpenCode asset installer.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
"$root/scripts/test-stow.sh"
python3 -B "$root/scripts/test-intellij-verify.py"
bun test "$root/environment-mcp/test/install-config.test.ts"
bun test "$root/scripts/test-agent-prompts.test.ts" "$root/scripts/test-review-git.test.ts" "$root/scripts/test-intellij-mcp.test.ts"
for package in environment-mcp opencode/plugin/agent-tree opencode/plugin/events opencode/plugin/vim; do
    (
        cd "$root/$package"
        bun install --frozen-lockfile --registry https://registry.npmjs.org/
        bun run lint
        bun run type-check
        bun run test
    )
done
