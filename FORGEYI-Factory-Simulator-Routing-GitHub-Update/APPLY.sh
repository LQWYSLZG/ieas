#!/usr/bin/env bash
set -euo pipefail

archive=$(realpath -- "${1:?Pass the update ZIP path}")
base=aa4951bc863cc0dc7ace6231dd3559278792ab36
expected_tree=d3251398b9c95fe71eba4d6cb8ce4dc8e813ad3f
review_branch=forgeyi/factory-simulator-routing-release
die() { printf 'Update stopped. %s\n' "$*" >&2; exit 1; }

[[ -f "$archive" ]] || die "The update ZIP is missing."
root=$(git rev-parse --show-toplevel) || die "Run this from the IEAS repository."
cd "$root"
[[ "$(git rev-parse HEAD)" == "$base" ]] || die "Expected base $base. Check your Codespace branch."
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "Preserve tracked edits before applying the release."

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
unzip -q "$archive" 'files/*' FILES.sha256 -d "$scratch"
(cd "$scratch" && sha256sum --strict --quiet -c FILES.sha256) || die "ZIP checksum verification failed."
mapfile -t files < <(cut -c67- "$scratch/FILES.sha256")
[[ ${#files[@]} -eq 33 ]] || die "Expected 33 update files."
paths=()
for entry in "${files[@]}"; do
  case "$entry" in
    files/backend/*|files/frontend/src/*) ;;
    *) die "Unexpected archive path $entry." ;;
  esac
  path=${entry#files/}
  [[ "$(realpath -m -- "$root/$path")" == "$root/$path" ]] || die "Invalid or redirected release path $path."
  [[ -f "$scratch/files/$path" && ! -L "$scratch/files/$path" ]] || die "Expected a regular update file at $path."
  if [[ -e "$path" || -L "$path" ]]; then
    git ls-files --error-unmatch -- "$path" >/dev/null 2>&1 || die "Local file would be overwritten: $path."
    [[ -f "$path" && ! -L "$path" ]] || die "Expected a regular repository file at $path."
  fi
  paths+=("$path")
done

if [[ "$(git branch --show-current)" != "$review_branch" ]]; then
  git switch --create "$review_branch"
fi
for path in "${paths[@]}"; do
  mkdir -p -- "$(dirname -- "$path")"
  cp -- "$scratch/files/$path" "$path"
done
git add -- "${paths[@]}"
git diff --cached --check
[[ "$(git write-tree)" == "$expected_tree" ]] || die "The staged tree differs from the verified release."
printf 'Staged and verified %s update files on %s.\n' "${#paths[@]}" "$review_branch"
git diff --cached --stat
