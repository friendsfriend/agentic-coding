#!/usr/bin/env bash
# Install Environment MCP and link and configure OpenCode assets.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)

repositories=()
while (($#)); do
    case "$1" in
        --repository)
            if [[ $# -lt 2 || -z "$2" || "$2" == --* || ! -d "$2" ]]; then
                echo 'Expected an existing directory after --repository.' >&2
                exit 1
            fi
            repositories+=(--repository "$2")
            shift 2
            ;;
        *) echo 'Usage: scripts/install.sh [--repository DIRECTORY]...' >&2; exit 1 ;;
    esac
done

bun=$(command -v "${BUN-bun}") || { echo 'Bun 1.4 or newer is required.' >&2; exit 1; }
bun=$(
    cd "$(dirname "$bun")"
    printf '%s/%s\n' "$(pwd -P)" "$(basename "$bun")"
)
# Bun itself provides a portable realpath on Linux and macOS.
bun=$("$bun" -e 'console.log(require("node:fs").realpathSync(process.argv[1]))' "$bun")
version=$("$bun" --version)
if [[ ! "$version" =~ ^([0-9]+)\.([0-9]+)\. || ( ${BASH_REMATCH[1]} -lt 1 || ( ${BASH_REMATCH[1]} -eq 1 && ${BASH_REMATCH[2]} -lt 4 ) ) ]]; then
    echo "Bun 1.4 or newer is required (found $version)." >&2
    exit 1
fi
export PATH="$(dirname "$bun"):$PATH"

link="$HOME/.local/bin/environment-mcp"
cli="$root/environment-mcp/dist/cli.js"
if [[ -e "$link" || -L "$link" ]]; then
    if [[ ! -L "$link" || ( "$(readlink "$link")" != "$cli" && ! "$link" -ef "$cli" ) ]]; then
        echo "Refusing to overwrite: $link" >&2
        exit 1
    fi
fi

helper="$root/environment-mcp/scripts/install-config.ts"
"$bun" "$helper" --check-repositories --bun "$bun" "${repositories[@]}"

for package in environment-mcp environment-mcp/opencode-plugin opencode/plugin/agent-tree opencode/plugin/events opencode/plugin/vim; do
    "$bun" install --cwd "$root/$package" --frozen-lockfile
done
"$bun" run --cwd "$root/environment-mcp" build
unit_status=$("$bun" "$helper" --bun "$bun" "${repositories[@]}")
read -r unit_change unit_hash <<< "$unit_status"
"$root/scripts/stow.sh"
mkdir -p "$(dirname "$link")"
[[ -L "$link" ]] || ln -s "$cli" "$link"

unit=environment-mcp.service
if [[ "$unit_change" == unsupported ]] || ! command -v systemctl >/dev/null || ! systemctl --user show-environment >/dev/null 2>&1; then
    echo 'Skipping service management: no supported systemd user manager.'
    echo 'Start the shared listener manually:'
    printf '  %s --serve --config-dir %s --state-dir %s --clients %s --port 38471\n' \
        "$link" \
        "$HOME/.config/environment-mcp" \
        "$HOME/.local/state/environment-mcp" \
        "$HOME/.config/environment-mcp/clients.json"
elif [[ "$unit_change" == changed || "$unit_change" == pending ]]; then
    systemctl --user daemon-reload
    systemctl --user enable "$unit"
    if systemctl --user is-active --quiet "$unit"; then
        systemctl --user restart "$unit"
    else
        systemctl --user start "$unit"
    fi
    "$bun" "$helper" --record-activation "$unit_hash"
else
    systemctl --user enable --now "$unit"
fi

echo "Installed: $link (requires Bun on PATH)"
echo 'Keep the checkout in place; OpenCode assets are symlinked from it.'
opencode_config="$HOME/.config/opencode/opencode.json"
if [[ ! -f "$opencode_config" ]] || ! grep -q '"orchestrator"' "$opencode_config" 2>/dev/null; then
    echo "Optional: merge $root/opencode/orchestrator.config.json into $opencode_config to enable the orchestrator agent."
fi
