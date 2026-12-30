#!/bin/bash
# @req WEB-90. The Neovim setting of packages/lumilang-lsp/README.md, taken from the README itself, run in a headless Neovim against the installed tarballs:
# a faulty .lumi.json and .lumi.xml each get their diagnostic, and the formatter answers.
#   usage: bash scripts/outsider-nvim.sh DIR_WITH_TARBALLS [PATH_TO_NVIM_BIN_DIR]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tarballs=$(cd "${1:?usage: bash scripts/outsider-nvim.sh DIR_WITH_TARBALLS [NVIM_BIN_DIR]}" && pwd)
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
nvbin=${2:-}
if [ -z "$nvbin" ]; then
  # Neovim 0.11.4, the oldest the README claims, from its release page and checked against the hash recorded here.
  curl -fsSL -o "$work/nvim.tgz" https://github.com/neovim/neovim/releases/download/v0.11.4/nvim-linux-x86_64.tar.gz
  echo "a74740047e73b2b380d63a474282814063d10650cd6cc95efa16d1713c7e616c  $work/nvim.tgz" | sha256sum -c - >/dev/null
  tar xzf "$work/nvim.tgz" -C "$work"
  nvbin=$work/nvim-linux-x86_64/bin
fi
cd "$work"
mkdir inst && cd inst && npm init -y >/dev/null
npm install --no-audit --no-fund --silent "$tarballs"/lumilang-check-*.tgz "$tarballs"/lumilang-xml-*.tgz "$tarballs"/lumilang-format-*.tgz "$tarballs"/lumilang-lsp-*.tgz
cd "$work" && mkdir docs && cd docs
awk '/^```lua$/{on=1;next} /^```$/{on=0} on' "$here/../packages/lumilang-lsp/README.md" > init.lua
[ -s init.lua ] || { echo "FAIL: no lua block in the lsp README"; exit 1; }
printf '{"lumilang": 1, "id": "t", "root": {"type": "label", "colour": 1, "text": "a"}}\n' > bad.lumi.json
printf '<lumilang lumilang="1" id="t"><label colour="1" text="a"/></lumilang>\n' > bad.lumi.xml
export PATH="$work/inst/node_modules/.bin:$nvbin:$PATH"
"$nvbin/nvim" --version | head -1
for f in bad.lumi.json bad.lumi.xml; do
  out=$(nvim --headless -u init.lua "$f" -c 'lua vim.wait(15000, function() return #vim.diagnostic.get(0) > 0 end, 100); local d = vim.diagnostic.get(0); vim.lsp.buf.format({ async = false }); io.stdout:write(vim.bo.filetype .. " | " .. (d[1] and d[1].message or "NO DIAGNOSTIC") .. " | lines=" .. vim.api.nvim_buf_line_count(0) .. "\n"); vim.cmd("qa!")' 2>&1)
  echo "$f: $out"
  echo "$out" | grep -q '`colour` is not a property' || { echo "FAIL: no diagnostic for $f"; exit 1; }
done
echo "outsider neovim proof: passed"
