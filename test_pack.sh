#!/bin/bash
# Each package packed, installed from its tarball into an empty directory, and every CLI run there by npx. @req WEB-15
set -euo pipefail
if [ "${1:-}" = --help ] || [ "${1:-}" = -h ]; then
  echo "usage: bash lumilang-tools/test_pack.sh"
  echo "npm pack of every package (needs npm ci --prefix lumilang-tools for tsc), npm install of the tarballs in a"
  echo "fresh temporary directory, then npx lumilangcheck, lumilang-format and lumilang-lsp, and an import of each package. Exit 1 on a failure."
  exit 0
fi
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(cd "$here" && npm pack --workspaces --pack-destination "$work" --silent >/dev/null)
cd "$work"
npm init -y >/dev/null
npm install --no-audit --no-fund --silent ./*.tgz
fail() { echo "FAIL $*"; exit 1; }
cat > ok.lumi.json <<'DOC'
{"lumilang": 1, "id": "ok", "root": {"type": "label", "text": "hello"}}
DOC
printf '{"lumilang": 1, "id": "bad", "root": {"type": "label", "colour": 1}}' > bad.lumi.json
npx --no-install lumilangcheck ok.lumi.json | grep -q "^accepted" || fail "npx lumilangcheck refused a good document"
if npx --no-install lumilangcheck bad.lumi.json >/dev/null; then fail "npx lumilangcheck accepted a bad document"; fi
npx --no-install lumilang-format ok.lumi.json > fmt.lumi.json && npx --no-install lumilang-format --check fmt.lumi.json >/dev/null \
  || fail "npx lumilang-format did not lay out a document it then accepts"
npx --no-install lumilang-lsp --help | grep -q "^usage: lumilang-lsp --stdio" || fail "npx lumilang-lsp --help"
npx --no-install lumilanglib --help | grep -q "^usage: lumilanglib resolve" || fail "npx lumilanglib --help"
node --input-type=module -e '
  const fc = await import("@lumilang/check");
  const { formatJson } = await import("@lumilang/format");
  const { jsonToXml } = await import("@lumilang/xml");
  const { diagnose } = await import("@lumilang/lsp");
  const { resolve } = await import("@lumilang/check/lumilanglib");
  if (resolve({ lumilang: 1, id: "x", use: { d: "none@1" }, root: { type: "label" } }).problems[0]?.rule !== "lib-missing") throw new Error("resolve()");
  if (fc.check({ lumilang: 1, id: "x", root: { type: "label", text: "t" } }).some((f) => f.severity === "error")) throw new Error("check()");
  if (!jsonToXml(JSON.parse(formatJson("{\"id\":\"x\",\"root\":{\"type\":\"label\",\"text\":\"t\"}}"))).includes("<label")) throw new Error("xml");
  if (typeof diagnose !== "function") throw new Error("diagnose");' || fail "an installed package does not import"
echo "lumilang-tools: $(ls ./*.tgz | wc -l) tarballs installed; lumilangcheck, lumilang-format and lumilang-lsp run by npx"
