#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

link_tree() {
    local source="$1" target="$2" path relative destination linked wanted=""
    local -a asset_roots=() files=() conflicts=()

    for relative in agent skills plugins plugin/openspec-worktree; do
        [[ -d "$source/$relative" ]] && asset_roots+=("$source/$relative")
    done

    if ((${#asset_roots[@]} > 0)); then
        while IFS= read -r -d '' path; do
            files+=("$path")
            wanted+="$path"$'\n'
        done < <(
            find "${asset_roots[@]}" \
                \( -name node_modules -o -name .git -o -name dist -o -name test \) -prune -o \
                \( -type f -o -type l \) \
                ! -name README.md ! -name AGENTS.md ! -name package.json ! -name bun.lock \
                ! -name bunfig.toml ! -name biome.json ! -name tsconfig.json \
                ! -name .gitignore ! -name .npmrc -print0
        )
    fi

    while IFS= read -r -d '' path; do
        linked=$(readlink "$path" || true)
        [[ "$linked" == "$source"/* ]] || continue
        if [[ ! -e "$path" ]]; then
            rm "$path"
        elif [[ ! -d "$path" ]]; then
            case $'\n'"$wanted" in
                *$'\n'"$linked"$'\n'*) ;;
                *) rm "$path" ;;
            esac
        fi
    done < <(find "$target" -type l -print0 2>/dev/null || true)

    for path in "${files[@]}"; do
        relative=${path#"$source"/}
        destination="$target/$relative"
        if [[ -e "$destination" || -L "$destination" ]]; then
            [[ "$destination" -ef "$path" ]] || conflicts+=("$destination")
        fi
    done

    ((${#conflicts[@]} == 0)) || { printf 'Refusing to overwrite local files:\n%s\n' "${conflicts[@]}" >&2; return 1; }

    for path in "${files[@]}"; do
        relative=${path#"$source"/}
        destination="$target/$relative"
        mkdir -p "$(dirname "$destination")"
        [[ -e "$destination" || -L "$destination" ]] || ln -s "$path" "$destination"
    done
}

mkdir -p "$HOME/.config/opencode"
link_tree "$root/opencode" "$HOME/.config/opencode"
