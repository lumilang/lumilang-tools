#!/bin/bash
# @req WEB-90. The proof that the packed files work for a stranger: the four tarballs of `npm run release:pack` installed into an empty folder outside the
# repository, and everything a README promises run from there. Needs no board data, no source tree and no network but the npm registry
# (typescript and vite for the type and worker steps are installed beside, not part of the four).
#   usage: bash scripts/outsider.sh DIR_WITH_TARBALLS [--skip-vite]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tarballs=$(cd "${1:?usage: bash scripts/outsider.sh DIR_WITH_TARBALLS [--skip-vite]}" && pwd)
skip_vite=${2:-}
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
cd "$work"
echo "node $(node -v), npm $(npm -v); the folder is $work"
npm init -y >/dev/null
# The four, nothing else, in publishing order: an install of the lsp tarball alone must also work once the three it needs sit beside it.
npm install --no-audit --no-fund --silent "$tarballs"/lumilang-check-*.tgz "$tarballs"/lumilang-xml-*.tgz "$tarballs"/lumilang-format-*.tgz "$tarballs"/lumilang-lsp-*.tgz
ls node_modules/@lumilang | tr '\n' ' '; echo
[ "$(ls node_modules/@lumilang | wc -l)" = 4 ] || { echo "FAIL: node_modules/@lumilang holds more or fewer than the four"; exit 1; }
for p in check xml format lsp; do
  [ -f "node_modules/@lumilang/$p/LICENSE" ] || { echo "FAIL: no LICENSE in @lumilang/$p"; exit 1; }
  cmp -s node_modules/@lumilang/$p/LICENSE "$here/../LICENSE" || { echo "FAIL: LICENSE of @lumilang/$p differs from the repository's"; exit 1; }
  ! grep -rIl "display-fleet" node_modules/@lumilang/$p --include=*.md --include=*.js --include=*.d.ts --include=*.json --exclude=theme-contract.json --exclude=package.json >/dev/null || { echo "FAIL: @lumilang/$p names the archived repository display-fleet:"; grep -rIl "display-fleet" node_modules/@lumilang/$p --include=*.md --include=*.js --include=*.d.ts --include=*.json --exclude=theme-contract.json --exclude=package.json; exit 1; }
done
cp "$here"/outsider/*.mjs .
echo "--- commands"; node bins.mjs
echo "--- every export imports"; node imports.mjs
echo "--- language server over stdio"; node lspsession.mjs
echo "--- strict TypeScript, skipLibCheck false"
npm install --no-audit --no-fund --silent typescript@5.9.2 >/dev/null
node types.mjs && npx --no-install tsc -p tsconfig.json && echo "ok    tsc --strict: no error in the shipped types"
if [ "$skip_vite" != --skip-vite ]; then
  echo "--- the browser worker through Vite"
  npm install --no-audit --no-fund --silent vite@8.4.6 >/dev/null
  mkdir -p web && cat > web/main.js <<'JS'
import Worker from "@lumilang/lsp/worker?worker";
export const worker = new Worker();
JS
  printf '<!doctype html><script type="module" src="/main.js"></script>\n' > web/index.html
  npx --no-install vite build web --outDir ../dist --emptyOutDir 2>&1 | tee vite.log | tail -8
  # "externalized for browser compatibility" is how Vite names a node:fs import in code a browser will run: the stand-in is empty and nothing else says so
  if grep -qi "warn\|will always be undefined\|externalized" vite.log; then echo "FAIL: vite warned about the packages"; grep -i "warn\|undefined\|externalized" vite.log; exit 1; fi
  chunk=$(ls dist/assets/*.js | xargs ls -S | head -1)
  echo "worker chunk: $chunk ($(wc -c < "$chunk") B)"
  # A browser has no node:fs. Vite turns such an import into an empty stand-in without a word, and the chunk still runs in Node: look for it.
  if grep -qE "__vite-browser-external|[\"'\`]node:(fs|path|url|os|child_process|module|worker_threads)[\"'\`]" "$chunk"; then
    echo "FAIL: the worker chunk reaches for a Node-only module:"; grep -oE "__vite-browser-external[^\"']{0,40}|[\"'\`]node:[a-z_]+[\"'\`]" "$chunk" | sort | uniq -c; exit 1
  fi
  echo "ok    the worker chunk names no Node-only module"
  node workerrun.mjs "$work/$chunk"
fi
echo "outsider proof: passed on node $(node -v)"
