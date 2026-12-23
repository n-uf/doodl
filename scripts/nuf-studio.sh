#!/bin/sh
# The studio's layout checks for nuf's `studio` set (nuf.yaml): starts `next start` of the built apps/web on 127.0.0.1,
# runs apps/web/scripts/studio-checks against it and stops the server again. Needs a built apps/web
# (pnpm build:packages && pnpm --filter doodl-web build).
#
# Usage: sh scripts/nuf-studio.sh [--start-only | <check> ...]
#   <check> is mark-text, split, nav, phone or landscape (all of them when none is named). --start-only starts and stops
#   the server without a browser. NUF_STUDIO_PORT names the port (a free one is picked without it).
#
# What comes out: the PASS / FAIL lines and a summary, always, on stdout. The pictures depend on where they go:
#   - $NUF_OUT is set (a nuf job, whose result has to be fetched, and arrived cut when it held them all): none when all
#     checks passed, else those of the failed checks only, under $NUF_OUT/studio: JPEG, 12 at most, under 5 MB in all.
#     The summary says how many were left out.
#   - $NUF_STUDIO_OUT names a folder of your own: every picture, as PNG. It goes before $NUF_OUT.
#   - neither: none are kept.
set -eu

ROOT="$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)"
APP="$ROOT/apps/web"
NEXT="$APP/node_modules/next/dist/bin/next"

start_only=0
if [ "${1-}" = "--start-only" ]; then
  [ "$#" -eq 1 ] || { echo "nuf-studio: --start-only takes no check names" >&2; exit 2; }
  start_only=1
  shift
fi
for name in "$@"; do
  case "$name" in
    mark-text | split | nav | phone | landscape) ;;
    *)
      echo "usage: sh scripts/nuf-studio.sh [--start-only | mark-text|split|nav|phone|landscape ...]" >&2
      exit 2
      ;;
  esac
done

if [ ! -f "$APP/.next/BUILD_ID" ]; then
  echo "nuf-studio: no build in apps/web/.next: build it first (pnpm --filter doodl-web build)" >&2
  exit 1
fi

# A server already on the port would answer in place of ours, so a taken port is refused.
if [ -n "${NUF_STUDIO_PORT-}" ]; then
  PORT="$NUF_STUDIO_PORT"
  node -e 'const s = require("node:net").createServer(); s.once("error", () => process.exit(1)); s.listen(Number(process.argv[1]), "127.0.0.1", () => s.close())' "$PORT" || {
    echo "nuf-studio: port $PORT on 127.0.0.1 is taken" >&2
    exit 1
  }
else
  PORT="$(node -e 'const s = require("node:net").createServer(); s.listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')"
fi
URL="http://127.0.0.1:$PORT"

SERVER_PID=""
WORK="$(mktemp -d "${TMPDIR:-/tmp}/nuf-studio.XXXXXX")"

# TERM to the server this run started and nothing else, KILL after 5 s; its log on a failure; the exit code kept.
cleanup() {
  status=$?
  trap - EXIT
  trap '' INT TERM
  set +e
  if [ -n "$SERVER_PID" ]; then
    kill -TERM "$SERVER_PID" 2>/dev/null
    waited=0
    while [ "$waited" -lt 5 ] && kill -0 "$SERVER_PID" 2>/dev/null; do
      sleep 1
      waited=$((waited + 1))
    done
    kill -0 "$SERVER_PID" 2>/dev/null && kill -KILL "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
  if [ "$status" -ne 0 ] && [ -f "$WORK/server.log" ]; then
    echo "=== server.log ===" >&2
    cat "$WORK/server.log" >&2
  fi
  rm -rf "$WORK"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# `exec node …/next`, not pnpm: $! is the server itself.
(cd "$APP" && exec node "$NEXT" start -H 127.0.0.1 -p "$PORT") </dev/null >"$WORK/server.log" 2>&1 &
SERVER_PID=$!

# Up to 60 s, and at once when the server has exited.
tries=0
while :; do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "nuf-studio: the server exited before it answered (server.log below)" >&2
    exit 1
  fi
  if node -e 'fetch(process.argv[1], { signal: AbortSignal.timeout(5000) }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' "$URL/"; then
    break
  fi
  tries=$((tries + 1))
  if [ "$tries" -ge 60 ]; then
    echo "nuf-studio: the server did not answer on port $PORT in 60 s (server.log below)" >&2
    exit 1
  fi
  sleep 1
done

if [ "$start_only" -eq 1 ]; then
  echo "PASS server ($URL)"
  exit 0
fi

if [ -n "${NUF_STUDIO_OUT-}" ]; then
  mkdir -p "$NUF_STUDIO_OUT"
  node "$APP/scripts/studio-checks/run.mjs" "$URL" "$NUF_STUDIO_OUT" "$@" </dev/null
else
  node "$APP/scripts/studio-checks/run.mjs" --failed-only "$URL" "${NUF_OUT:-$WORK}/studio" "$@" </dev/null
fi
