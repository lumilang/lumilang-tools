#!/usr/bin/env bash
# Write the generated files of packages/board-fingerprint (display-fleet CI-42): corpus.json, library.json and vectors/*.json.
#   scripts/generate-board-data.sh DISPLAY_FLEET_DIR   a display-fleet checkout or archive holding boards/ and tools/ (its boards are the corpus)
#   scripts/generate-board-data.sh --pinned            fetch the display-fleet commit upstream.json pins (the runner's GH_PAT reads the private repository), then as above
# Needs python3 and PyYAML. library/catalogue.json stays committed: the matcher model embedded in index.js is estimated from it, so a new catalogue is a reviewed change. @req HW-146
set -euo pipefail
case "${1:-}" in -h|--help|"") sed -n 2,5p "$0"; exit 0;; esac
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PKG=$ROOT/packages/board-fingerprint
TMP=$(mktemp -d) && trap 'rm -rf "$TMP"' EXIT
if [ "$1" = --pinned ]; then
  SHA=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["display_fleet"])' "$ROOT/upstream.json")
  auth=()
  if [ -n "${GH_PAT:-}" ]; then auth=(-c 'credential.helper=!f() { echo username=x-access-token; echo "password=$GH_PAT"; }; f'); fi
  git init -q "$TMP/df.git" && git -C "$TMP/df.git" remote add origin https://github.com/OWNER/display-fleet.git
  GIT_LFS_SKIP_SMUDGE=1 git -C "$TMP/df.git" "${auth[@]}" fetch -q --depth 1 origin "$SHA"
  mkdir "$TMP/df" && git -C "$TMP/df.git" archive "$SHA" boards tools | tar -x -C "$TMP/df"
  DF=$TMP/df
else
  DF=$(cd "$1" && pwd)
  SHA=$(git -C "$DF" rev-parse HEAD 2>/dev/null || echo unknown)
fi
# boardview.py writes the git-ignored boards/board-data.json beside the board files it names; a display-fleet before it committed that file.
if [ -f "$DF/tools/boardview.py" ]; then python3 "$DF/tools/boardview.py" >/dev/null; fi
python3 "$PKG/python/build_library.py"
# At the pin the committed catalogue is what the bundle builds; a newer display-fleet differs by design (scripts/bump-upstream.sh moves both).
if [ "$1" = --pinned ]; then python3 "$PKG/python/build_library.py" --bundle "$DF/boards/board-data.json" --check; fi
python3 "$PKG/python/build_corpus.py" --bundle "$DF/boards/board-data.json" --source "$SHA"
python3 "$PKG/python/make_vectors.py"
