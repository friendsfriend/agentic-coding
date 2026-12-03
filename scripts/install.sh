#!/usr/bin/env bash
# Build the standalone environment server and link OpenCode assets.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
bun install --cwd "$root/environment-mcp" --frozen-lockfile
bun run --cwd "$root/environment-mcp" build
"$root/scripts/stow.sh"
mkdir -p "$HOME/.local/bin"
ln -sfn "$root/environment-mcp/dist/cli.js" "$HOME/.local/bin/environment-mcp"
echo "installed: $HOME/.local/bin/environment-mcp (requires Bun on PATH)"
echo "Keep the checkout in place; OpenCode assets are symlinked from it."
