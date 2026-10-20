#!/usr/bin/env bash
# Move upstream.json to a display-fleet commit and say what that changes (display-fleet CI-42): the maps and catalogue boards gained and lost, then the committed files it rewrites.
#   scripts/bump-upstream.sh [DISPLAY_FLEET_SHA]   default: display-fleet main's head; run in a clean tree, then fix what stops it, run the tests and commit
# Rewrites upstream.json, library/catalogue.json and the matcher model (model.json and the blocks in index.js and board_fingerprint.py). Needs git, python3, PyYAML.
set -euo pipefail
case "${1:-}" in -h|--help) sed -n 2,4p "$0"; exit 0;; esac
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PKG=$ROOT/packages/board-fingerprint
TMP=$(mktemp -d) && trap 'rm -rf "$TMP"' EXIT
auth=()
if [ -n "${GH_PAT:-}" ]; then auth=(-c 'credential.helper=!f() { echo username=x-access-token; echo "password=$GH_PAT"; }; f'); fi
URL=https://github.com/OWNER/display-fleet.git
NEW=${1:-$(git "${auth[@]}" ls-remote "$URL" refs/heads/main | cut -f1)}
[ -f "$PKG/corpus.json" ] || bash "$ROOT/scripts/generate-board-data.sh" --pinned >/dev/null   # the maps as the current pin builds them
cp "$PKG/corpus.json" "$TMP/corpus-before.json"
python3 - "$ROOT/upstream.json" "$NEW" <<'PY'
import json, sys
path, sha = sys.argv[1:]
pins = json.load(open(path))
pins["display_fleet"] = sha
open(path, "w").write(json.dumps(pins, indent=1) + "\n")
PY
git init -q "$TMP/df.git" && git -C "$TMP/df.git" remote add origin "$URL"
GIT_LFS_SKIP_SMUDGE=1 git -C "$TMP/df.git" "${auth[@]}" fetch -q --depth 1 origin "$NEW"
mkdir "$TMP/df" && git -C "$TMP/df.git" archive "$NEW" boards tools | tar -x -C "$TMP/df"
python3 "$TMP/df/tools/boardview.py" >/dev/null
python3 "$PKG/python/build_library.py" --bundle "$TMP/df/boards/board-data.json" >/dev/null
python3 "$PKG/python/estimate_model.py" >/dev/null   # the vectors are generated from the model, so it comes first
bash "$ROOT/scripts/generate-board-data.sh" "$TMP/df" >/dev/null
python3 - "$TMP/corpus-before.json" "$PKG/corpus.json" <<'PY'
import json, sys
old, new = (json.load(open(path)) for path in sys.argv[1:])
for part in ("boards", "candidates", "refs"):
    before, after = {row["id"]: row for row in old[part]}, {row["id"]: row for row in new[part]}
    changed = sorted(i for i in before.keys() & after.keys() if before[i] != after[i])
    print(f"{part}: {len(before)} -> {len(after)}; added {sorted(after.keys() - before.keys())}; lost {sorted(before.keys() - after.keys())}; {len(changed)} changed")
PY
git -C "$ROOT" diff --stat -- upstream.json packages/board-fingerprint/library packages/board-fingerprint/model packages/board-fingerprint/index.js packages/board-fingerprint/python/board_fingerprint.py
