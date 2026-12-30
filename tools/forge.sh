#!/bin/sh
# Runs forge from npm, with the JavaScript compiler unless FOUNDRY_SOLC is already set.
cd "$(dirname "$0")/.."
export FOUNDRY_SOLC="${FOUNDRY_SOLC:-./tools/solc.cjs}"
exec "node_modules/@foundry-rs/forge-$(node -p "process.platform+'-'+({x64:'amd64'}[process.arch]||process.arch)")/bin/forge" "$@"
