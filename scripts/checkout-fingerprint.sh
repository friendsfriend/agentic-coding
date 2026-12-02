#!/usr/bin/env bash
# Reproducible checkout fingerprint for review freshness.
#
# Independent framed components:
#   1. staged tracked bytes (`git diff --cached --binary HEAD`),
#   2. unstaged working-tree tracked bytes (`git diff --binary`),
#   3. every feature-owned untracked path plus its byte size and SHA-256.
#
# Usage:
#   scripts/checkout-fingerprint.sh
#   scripts/checkout-fingerprint.sh --root /path/to/disposable/git-fixture
set -euo pipefail
if [[ ${1:-} == "--root" && -n ${2:-} ]]; then
	cd "$2"
else
	cd "$(dirname "$0")/.."
fi

staged="$(git diff --cached --binary HEAD | shasum -a 256 | awk '{print $1}')"
worktree="$(git diff --binary | shasum -a 256 | awk '{print $1}')"
untracked="$(
	git ls-files --others --exclude-standard | LC_ALL=C sort |
		while IFS= read -r file; do
			printf 'UNTRACKED %s\n' "$file"
			printf 'BYTES %s\n' "$(wc -c <"$file" | tr -d ' ')"
			printf 'SHA256 %s\n' "$(shasum -a 256 <"$file" | awk '{print $1}')"
		done | shasum -a 256 | awk '{print $1}'
)"
content="$(
	printf 'STAGED %s\nWORKTREE %s\nUNTRACKED %s\n' \
		"$staged" "$worktree" "$untracked" | shasum -a 256 | awk '{print $1}'
)"
status="$(git status --porcelain=v1 | LC_ALL=C sort | shasum -a 256 | awk '{print $1}')"

printf 'STAGED_SHA256 %s\n' "$staged"
printf 'WORKTREE_SHA256 %s\n' "$worktree"
printf 'UNTRACKED_SHA256 %s\n' "$untracked"
printf 'CONTENT_SHA256 %s\n' "$content"
printf 'STATUS_SHA256 %s\n' "$status"
