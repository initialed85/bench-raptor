#!/usr/bin/env bash
# Serve RAPTOR locally and print the URL. No build step, no npm install — this is the whole dev loop:
#
#   tools/dev.sh            # http://127.0.0.1:8765/
#   tools/dev.sh 9000       # pick a port
#   PORT=9000 tools/dev.sh
#
# The server (tools/serve.mjs) mimics the container's nginx: ES-module MIME types, no-store, gzip.
# Ctrl-C to stop.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
PORT="${1:-${PORT:-8765}}"

command -v node >/dev/null 2>&1 || { echo "node is required (no npm packages — just the runtime)" >&2; exit 1; }

cd "$ROOT"
echo "serving $ROOT on http://127.0.0.1:$PORT/  (ctrl-c to stop)"
exec node tools/serve.mjs "$PORT"
