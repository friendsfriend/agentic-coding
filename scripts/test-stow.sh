#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
home=$(mktemp -d)
trap 'rm -rf "$home"' EXIT

# Fresh and repeat installation link only the remaining assets.
HOME="$home" "$root/scripts/stow.sh"
asset="$home/.config/opencode/agent/openspec.md"
[[ "$(readlink "$asset")" == "$root/opencode/agent/openspec.md" ]]
[[ "$home/.config/opencode/skills/ui-design-delivery/SKILL.md" -ef "$root/opencode/skills/ui-design-delivery/SKILL.md" ]]
[[ ! -e "$home/.pi" && ! -e "$home/.config/agentic-coding" ]]
config='{"agents":{"openspec-apply":{"model":"user-provider/user-model#user-variant"}},"compaction":{"buffer":750000}}'
printf '%s\n' "$config" > "$home/.config/opencode/opencode.json"
ln -s "$root/opencode/deleted-asset.md" "$home/.config/opencode/deleted-asset.md"
ln -s "$home/user-missing.md" "$home/.config/opencode/user-link.md"
HOME="$home" "$root/scripts/stow.sh"
[[ "$(cat "$home/.config/opencode/opencode.json")" == "$config" ]]
# Linked agent definitions must not override user-owned model preferences.
for agent in "$home/.config/opencode/agent/"*.md; do
    if sed -n '1,/^---$/!{ /^---$/q; p; }' "$agent" | grep -Eq '^[[:space:]]*model:'; then
        echo "Shipped agent pins a model: $agent" >&2
        exit 1
    fi
done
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
printf 'local agent\n' > "$asset"
if HOME="$home" "$root/scripts/stow.sh" > "$home/output" 2>&1; then
    echo 'Expected a conflicting local file to be refused' >&2
    exit 1
fi
grep -q 'Refusing to overwrite local files' "$home/output"
[[ "$(cat "$asset")" == 'local agent' ]]
echo 'stow checks passed'
