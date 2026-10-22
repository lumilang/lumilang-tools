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
corpus=$here/packages/board-fingerprint/corpus.json
# Inside a display-fleet checkout (its pre-push and CI) nothing else writes the generated files: write them from it.
[ -f "$corpus" ] || [ ! -d "$here/../boards" ] || bash "$here/scripts/generate-board-data.sh" "$here/.." >/dev/null
[ -f "$corpus" ] || { echo "run npm run generate first: board-fingerprint ships generated files"; exit 1; }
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
npx --no-install board-import --help | grep -q "^usage: board-import" || fail "npx board-import --help"
npx --no-install lumilanginterface --help | grep -q "^usage: lumilanginterface" || fail "npx lumilanginterface --help"
node --input-type=module -e '
  const fc = await import("@lumilang/check");
  const { formatJson } = await import("@lumilang/format");
  const { jsonToXml } = await import("@lumilang/xml");
  const { diagnose } = await import("@lumilang/lsp");
  const scenes = await import("@lumilang/scenes");
  await import("@lumilang/scenes/harness");
  const { resolve } = await import("@lumilang/check/lumilanglib");
  const { derive } = await import("@lumilang/theme");
  const { isSafety } = await import("@lumilang/ha-catalog");
  const bfp = await import("@lumilang/board-fingerprint");
  if (bfp.IDENTIFY_LINK_TEXT !== "What identification records" || bfp.promote([]).length !== 0 || !bfp.parseRecord({v: 2, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: {mb: 16}}).ok) throw new Error("board-fingerprint: parseRecord()");
  const { nextLine } = await import("@lumilang/board-fingerprint/setup");
  const { rankPinMaps } = await import("@lumilang/board-fingerprint/rank");
  const { railStep } = await import("@lumilang/board-fingerprint/rail");
  if (railStep({ lines: [] }).kind !== "none") throw new Error("board-fingerprint/rail: railStep()");
  const { deviceEvidence } = await import("@lumilang/board-fingerprint/device");
  if (deviceEvidence([], { id: "x" }).score !== 0) throw new Error("board-fingerprint/device: deviceEvidence()");
  const { repairCandidates } = await import("@lumilang/board-fingerprint/repair");
  if (repairCandidates(null, { id: "x" }, [], { boards: [] }).length !== 0) throw new Error("board-fingerprint/repair: repairCandidates()");
  const { default: probeCorpus } = await import("@lumilang/board-fingerprint/corpus.json", { with: { type: "json" } });
  if (!Array.isArray(rankPinMaps({ chip: "ESP32-S3", pins: {} }, probeCorpus).candidates)) throw new Error("board-fingerprint/rank: rankPinMaps()");
  if (nextLine("id=x invert=0", [{ kind: "colour.inverted", value: true, origin: "user" }]).line !== "id=x invert=1") throw new Error("board-fingerprint/setup: nextLine()");
  const { importBoard } = await import("@lumilang/board-import");
  if (importBoard(":H,GC9A01,240,240,16,SPI,1,7,6,5,4,9,8,-1,40\n#\n", { chip: "ESP32-S3" }).board?.panel?.pins?.sck !== 6) throw new Error("board-import: importBoard()");
  if (!isSafety("lock")) throw new Error("ha-catalog: isSafety()");
  if (derive().tokens?.bg !== "#181008") throw new Error("lumilang-theme: derive()");
  if (resolve({ lumilang: 1, id: "x", use: { d: "none@1" }, root: { type: "label" } }).problems[0]?.rule !== "lib-missing") throw new Error("resolve()");
  if (fc.check({ lumilang: 1, id: "x", root: { type: "label", text: "t" } }).some((f) => f.severity === "error")) throw new Error("check()");
  if (!jsonToXml(JSON.parse(formatJson("{\"id\":\"x\",\"root\":{\"type\":\"label\",\"text\":\"t\"}}"))).includes("<label")) throw new Error("xml");
  if (typeof diagnose !== "function") throw new Error("diagnose");
  const house = scenes.run("energy_house");
  if (fc.check(house.document).some((f) => f.severity === "error")) throw new Error("lumilang-scenes: energy_house is refused");
  if (!JSON.stringify(house.document).includes("_comment")) throw new Error("lumilang-scenes: no notes");
  try { scenes.run("energy_house", { beat_ms: 100 }); throw new Error("lumilang-scenes: 100 ms was accepted"); } catch (e) { if (e.code !== "param_invalid") throw e; }' || fail "an installed package does not import"
echo "lumilang-tools: $(ls ./*.tgz | wc -l) tarballs installed; lumilangcheck, lumilang-format and lumilang-lsp run by npx, lumilang-scenes generates a document lumilangcheck accepts"
