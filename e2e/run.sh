#!/bin/sh
# Runs the end-to-end suites one after another against real Safari and exits non-zero if any fails.
#   sh e2e/run.sh                      all five suites
#   sh e2e/run.sh server-test.cjs      only the named ones (file names in e2e/)
# Serves e2e/pages on 127.0.0.1:8792 for the run (server-test.cjs starts its own slow page on 8793).
# DAYLIGHT_SERVER=/path/to/daylight-mcp/index.js runs the suites against an installed copy (see README.md).
D=$(cd "$(dirname "$0")" && pwd) || exit 2
[ $# -gt 0 ] || set -- cursor-test.mjs server-test.cjs native-test.cjs stall-test.cjs outside-test.cjs
if curl -s -m 2 -o /dev/null http://127.0.0.1:8792/; then
  echo "Something already answers on 127.0.0.1:8792; stop it first (the suites need e2e/pages there)." >&2
  exit 2
fi
python3 -m http.server 8792 --bind 127.0.0.1 --directory "$D/pages" >/dev/null 2>&1 &
PAGES=$!
trap 'kill "$PAGES" 2>/dev/null' EXIT
trap 'exit 130' INT TERM
i=0
until curl -sf -m 2 -o /dev/null http://127.0.0.1:8792/index.html; do
  kill -0 "$PAGES" 2>/dev/null || { echo "The page server on 127.0.0.1:8792 did not start." >&2; exit 2; }
  i=$((i + 1))
  [ "$i" -lt 50 ] || { echo "The page server on 127.0.0.1:8792 does not answer." >&2; exit 2; }
  sleep 0.1
done
failed=""
for t in "$@"; do
  echo "== $t"
  node "$D/$t" || failed="$failed $t"
done
if [ -n "$failed" ]; then
  echo "FAILED:$failed"
  exit 1
fi
echo "All suites passed."
