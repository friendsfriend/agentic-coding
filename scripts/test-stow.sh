#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
home=$(mktemp -d)
trap 'rm -rf "$home"' EXIT

# Fresh and repeat installation link only the remaining assets.
HOME="$home" "$root/scripts/stow.sh"
asset="$home/.config/opencode/command/openspec.md"
[[ "$(readlink "$asset")" == "$root/opencode/command/openspec.md" ]]
[[ ! -e "$home/.pi" && ! -e "$home/.config/agentic-coding" ]]
printf 'user configuration\n' > "$home/.config/opencode/opencode.json"
ln -s "$root/opencode/deleted-asset.md" "$home/.config/opencode/deleted-asset.md"
ln -s "$home/user-missing.md" "$home/.config/opencode/user-link.md"
HOME="$home" "$root/scripts/stow.sh"
[[ "$(cat "$home/.config/opencode/opencode.json")" == 'user configuration' ]]
[[ ! -L "$home/.config/opencode/deleted-asset.md" ]]
[[ -L "$home/.config/opencode/user-link.md" ]]

# Existing directory symlinks from the documented manual installation are valid.
skill="$home/.config/opencode/skills/openspec-workflow"
rm "$skill/SKILL.md"
rmdir "$skill"
ln -s "$root/opencode/skills/openspec-workflow" "$skill"
HOME="$home" "$root/scripts/stow.sh"
[[ "$skill/SKILL.md" -ef "$root/opencode/skills/openspec-workflow/SKILL.md" ]]

# User-owned conflicts are refused, not overwritten.
rm "$asset"
printf 'local command\n' > "$asset"
if HOME="$home" "$root/scripts/stow.sh" > "$home/output" 2>&1; then
    echo 'Expected a conflicting local file to be refused' >&2
    exit 1
fi
grep -q 'Refusing to overwrite local files' "$home/output"
[[ "$(cat "$asset")" == 'local command' ]]
echo 'stow checks passed'
