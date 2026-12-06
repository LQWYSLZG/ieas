#!/usr/bin/env bash
set -euo pipefail

archive=${1:?Give the path to FORGEYI-Simulator-Update.zip}
base=f0fc5e70ad3069a707e212e3643be8fa0cb8ded6
reviewed_tree=838477d00a4b45991acdd75947ce995f5cf1e521

fail() {
    printf '%s\n' "$*" >&2
    exit 1
}

for tool in git python3 node npm; do
    command -v "$tool" >/dev/null || fail "$tool is required in the Codespace."
done
node -e 'if (Number(process.versions.node.split(".")[0]) < 22) process.exit(1)' ||
    fail "Use Node.js 22 or 24 in the Codespace."
[[ -f "$archive" ]] || fail "Upload FORGEYI-Simulator-Update.zip to the root of the Codespace."
archive=$(realpath "$archive")
repo=$(git rev-parse --show-toplevel)
origin=$(git -C "$repo" config --get remote.origin.url)
case "${origin,,}" in
    https://github.com/lqwyslzg/ieas|https://github.com/lqwyslzg/ieas.git|git@github.com:lqwyslzg/ieas|git@github.com:lqwyslzg/ieas.git|ssh://git@github.com/lqwyslzg/ieas|ssh://git@github.com/lqwyslzg/ieas.git) ;;
    *) fail "Open a Codespace for LQWYSLZG/ieas before running this update." ;;
esac

git -C "$repo" fetch origin refs/heads/main
remote_main=$(git -C "$repo" rev-parse FETCH_HEAD)
if [[ "$(git -C "$repo" rev-parse "$remote_main^{tree}")" == "$reviewed_tree" ]]; then
    printf 'GitHub main already has the reviewed simulator update at %s.\n' "$remote_main"
    exit 0
fi
[[ "$remote_main" == "$base" ]] ||
    fail "GitHub main moved to $remote_main. This package applies only to $base. No files were replaced."

release_tmp=$(mktemp -d)
tree="$release_tmp/checkout"
cleanup() {
    if [[ -e "$tree/.git" ]]; then
        git -C "$repo" worktree remove --force "$tree"
    fi
    rm -rf -- "$release_tmp"
}
trap cleanup EXIT
git -C "$repo" worktree add --detach "$tree" "$base"

paths=$(python3 - "$archive" "$tree" "$release_tmp" <<'PY'
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
from zipfile import ZipFile

archive, tree, temp = (Path(arg) for arg in sys.argv[1:])
with ZipFile(archive) as bundle:
    manifest = json.loads(bundle.read("MANIFEST.json"))
    names = [item["path"] for item in manifest]
    if len(names) != 9 or len(set(names)) != len(names):
        raise ValueError("The release manifest should contain nine unique paths.")
    checked = []
    for item in manifest:
        path = PurePosixPath(item["path"])
        if path.is_absolute() or ".." in path.parts or path.parts[0] not in {"backend", "frontend"}:
            raise ValueError(f"Unexpected update path: {path}")
        data = bundle.read(f"files/{path}")
        if hashlib.sha256(data).hexdigest() != item["sha256"]:
            raise ValueError(f"Checksum failed: {path}")
        checked.append((path, data))
    for path, data in checked:
        destination = tree.joinpath(*path.parts)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(data)
        print(path)
    (temp / "verify-workflows.py").write_bytes(bundle.read("verify-workflows.py"))
PY
)
mapfile -t release_files <<< "$paths"
cd "$tree"
git add -- "${release_files[@]}"
git diff --cached --check
[[ "$(git write-tree)" == "$reviewed_tree" ]] || fail "The staged files do not match the reviewed simulator tree."
git diff --cached --stat

python3 -m venv "$release_tmp/venv"
python="$release_tmp/venv/bin/python"
"$python" -m pip install -r backend/requirements.txt
(cd backend && "$python" -m pytest -q)
(cd frontend && npm ci && npm test && npm run build)
"$python" "$release_tmp/verify-workflows.py"

git diff --quiet || fail "The test commands changed a tracked file. GitHub main was left untouched."
git commit -m "Fix simulator feed, labor, validation, and optimizer regressions"
git push origin HEAD:refs/heads/main
printf 'Published commit %s to GitHub main. Check GitHub Pages and the Render deployment for this commit.\n' "$(git rev-parse HEAD)"
