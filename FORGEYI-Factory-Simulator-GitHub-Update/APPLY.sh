#!/usr/bin/env bash
set -euo pipefail

archive=${1:?Pass the release ZIP path}
base=a88517af0daf6cac74a67cefea1d332ef8465baf
expected_tree=185233085494762419c34a4e79507ab7b05faaac
die() { printf 'Update stopped: %s\n' "$*" >&2; exit 1; }

[[ -f "$archive" ]] || die "Release ZIP not found."
archive=$(realpath -- "$archive")
root=$(git rev-parse --show-toplevel) || die "Run this from the IEAS repository."
cd "$root"
[[ "$(git rev-parse HEAD)" == "$base" ]] || die "Expected baseline $base. Check START-HERE.md."
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "Commit or stash tracked changes first."

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
unzip -q "$archive" 'files/*' FILES.sha256 -d "$scratch"
(cd "$scratch" && sha256sum --strict --quiet -c FILES.sha256) || die "ZIP checksum verification failed."
mapfile -t files < <(cut -c67- "$scratch/FILES.sha256")
[[ ${#files[@]} -eq 32 ]] || die "Expected 32 release files."
paths=()
for entry in "${files[@]}"; do
  case "$entry" in
    files/backend/*|files/frontend/src/*) ;;
    *) die "Unexpected archive path $entry." ;;
  esac
  path=${entry#files/}
  [[ "$path" != *../* && "$path" != */.. ]] || die "Invalid release path."
  if [[ -e "$path" || -L "$path" ]]; then
    git ls-files --error-unmatch -- "$path" >/dev/null 2>&1 || die "Local file would be overwritten: $path."
    [[ -f "$path" && ! -L "$path" ]] || die "Expected a regular file at $path."
  fi
  paths+=("$path")
done

for path in "${paths[@]}"; do
  mkdir -p -- "$(dirname -- "$path")"
  cp -- "$scratch/files/$path" "$path"
done
git add -- "${paths[@]}"
[[ "$(git write-tree)" == "$expected_tree" ]] || die "The staged tree differs from the verified candidate. Inspect git status before committing."
printf 'Staged and verified all %s release files. Review with git diff --cached --stat.\n' "${#paths[@]}"
