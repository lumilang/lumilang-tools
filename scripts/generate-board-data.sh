#!/usr/bin/env bash
# Write the generated files of packages/board-fingerprint (display-fleet CI-42): corpus.json, library.json, firmware-drives.json, model/corpus-pins.json and vectors/*.json.
#   scripts/generate-board-data.sh FIRMWARE_DIR   a lumilang-firmware checkout or archive holding boards/ and tools/ (its boards are the corpus)
#   scripts/generate-board-data.sh --fetch DIR         only fetch the pinned lumilang-firmware into DIR (scripts/bump-upstream.sh)
#   scripts/generate-board-data.sh --pinned            fetch the lumilang-firmware commit upstream.json pins (LUMILANG_READ_TOKEN reads the private repository), then as above
# Needs python3, PyYAML and cc (the hardware-support manifest compiles board_io's classifier). library/catalogue.json stays committed: the matcher model embedded in index.js is estimated from it, so a new catalogue is a reviewed change. @req HW-146
set -euo pipefail
case "${1:-}" in -h|--help|"") sed -n 2,7p "$0"; exit 0;; esac
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PKG=$ROOT/packages/board-fingerprint
TMP=$(mktemp -d) && trap 'rm -rf "$TMP"' EXIT
fetch_pinned() {   # the lumilang-firmware commit upstream.json pins, as much of it as the generators read, into $1
  local sha; sha=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["lumilang_firmware"])' "$ROOT/upstream.json")
  auth=()
  if [ -n "${LUMILANG_READ_TOKEN:-}" ]; then auth=(-c 'credential.helper=!f() { echo username=x-access-token; echo "password=$LUMILANG_READ_TOKEN"; }; f'); fi
  git init -q "$TMP/df.git" && git -C "$TMP/df.git" remote add origin https://github.com/lumilang/lumilang-firmware.git
  GIT_LFS_SKIP_SMUDGE=1 git -C "$TMP/df.git" "${auth[@]}" fetch -q --depth 1 origin "$sha"
  mkdir -p "$1" && git -C "$TMP/df.git" archive "$sha" .gitmodules boards tools components plugin/targets.json panel/main ":(glob)panel/sdkconfig.*" probe .github/workflows-src/020-probe .github/workflows-src/030-panel | tar -x -C "$1"
  # The generators read this package at lumilang-firmware's path for its tools submodule, named in its .gitmodules.
  local tools; tools=$(git config -f "$1/.gitmodules" --get-regexp '^submodule\..*\.path$' | awk '$2 ~ /-tools$/ {print $2; exit}')
  [ -n "$tools" ] || { echo "lumilang-firmware $sha names no tools submodule in .gitmodules" >&2; exit 1; }
  ln -s "$ROOT" "$1/$tools"
  SHA=$sha
}
if [ "$1" = --fetch ]; then fetch_pinned "${2:?--fetch DIR}"; exit 0; fi
if [ "$1" = --pinned ]; then
  fetch_pinned "$TMP/df"
  DF=$TMP/df
else
  DF=$(cd "$1" && pwd)
  SHA=$(git -C "$DF" rev-parse HEAD 2>/dev/null || echo unknown)
fi
# boardview.py writes the git-ignored boards/board-data.json beside the board files it names; a firmware before it committed that file.
if [ -f "$DF/tools/boardview.py" ]; then python3 "$DF/tools/boardview.py" >/dev/null; fi
python3 "$PKG/python/build_library.py"
# At the pin the committed catalogue is what the bundle builds; a newer firmware differs by design (scripts/bump-upstream.sh moves both).
if [ "$1" = --pinned ]; then python3 "$PKG/python/build_library.py" --bundle "$DF/boards/board-data.json" --check; fi
python3 "$PKG/python/build_corpus.py" --bundle "$DF/boards/board-data.json" --source "$SHA"
python3 "$PKG/python/estimate_model.py" --corpus "$DF/boards/reference"   # the committed model is checked against it (estimate_model.py --check)
# Which chips drive each (bus, controller) of the corpus and of the cases in vectors/inputs/drives_pairs.json, asked of lumilang-firmware's hardware-support manifest (SRV-95).
python3 - "$PKG" "$TMP/pairs.json" <<'PY'
import json, sys
package, out = sys.argv[1:]
pairs = {(each["bus"], each["controller"]) for each in json.load(open(package + "/corpus.json"))["candidates"]}
pairs |= {tuple(each) for each in json.load(open(package + "/vectors/inputs/drives_pairs.json"))}
json.dump(sorted(pairs), open(out, "w"))
PY
python3 "$DF/tools/hwsupport.py" drives "$TMP/pairs.json" "$PKG/firmware-drives.json"
python3 "$PKG/python/make_vectors.py"
