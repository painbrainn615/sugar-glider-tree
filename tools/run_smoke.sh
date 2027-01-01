#!/bin/bash
# Runs the headless smoke test against (1) the repo served with python3 http.server
# and (2) the single-file build opened offline via file://.
# Usage: tools/run_smoke.sh [--http-only|--file-only] [--no-build]
# Sets up node_modules + local Chromium libs on the first run.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
cd "$REPO"
MODE="${1:-both}"
PORT="${PORT:-8080}"

# 1. Deps + Chromium (node_modules is gitignored)
if [ ! -d "$HERE/node_modules/playwright" ] || [ ! -d "$HERE/node_modules/esbuild" ] || [ ! -d "$HERE/node_modules/three" ]; then
  echo "[run_smoke] installing npm deps in tools/"
  (cd "$HERE" && npm install --no-audit --no-fund >/dev/null 2>&1) || { echo "npm install failed"; exit 1; }
fi
if ! ls "$HOME/.cache/ms-playwright"/chromium-*/chrome-linux/chrome >/dev/null 2>&1; then
  echo "[run_smoke] installing Playwright Chromium"
  (cd "$HERE" && npx playwright install chromium) || { echo "playwright install failed"; exit 1; }
fi
# Local sysroot with system libs Chromium needs (no root on this VM)
if [ ! -d "$HERE/.sysroot/root/usr/lib/x86_64-linux-gnu" ] || ! LD_LIBRARY_PATH="$HERE/.sysroot/root/usr/lib/x86_64-linux-gnu:$HERE/.sysroot/root/lib/x86_64-linux-gnu" ldd "$(ls "$HOME/.cache/ms-playwright"/chromium-*/chrome-linux/chrome | head -1)" 2>/dev/null | grep -q "libnss3"; then
  echo "[run_smoke] building local Chromium sysroot"
  bash "$HERE/sysroot.sh" || { echo "sysroot failed"; exit 1; }
fi
export LD_LIBRARY_PATH="$HERE/.sysroot/root/usr/lib/x86_64-linux-gnu:$HERE/.sysroot/root/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
# No system fonts on this VM: point fontconfig at the fonts in the local sysroot.
# (Without fonts, headless Chromium crashes in the text iterator on mouse press.)
R="$HERE/.sysroot"
if [ ! -f "$R/fonts.conf" ] || [ ! -d "$R/root/usr/share/fonts" ]; then
  mkdir -p "$R/fc-cache"
  cat > "$R/fonts.conf" <<EOF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>$R/root/usr/share/fonts</dir>
  <cachedir>$R/fc-cache</cachedir>
</fontconfig>
EOF
fi
export FONTCONFIG_FILE="$R/fonts.conf"

STATUS=0
if [ "$MODE" != "--file-only" ]; then
  if [ "${NO_SERVER:-0}" != "1" ]; then
    (cd "$REPO" && python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1) &
    SERVER_PID=$!
    trap 'kill $SERVER_PID 2>/dev/null' EXIT
    for i in $(seq 1 30); do curl -s -o /dev/null "http://127.0.0.1:$PORT/index.html" && break; sleep 0.2; done
  fi
  echo "=== HTTP smoke test: http://127.0.0.1:$PORT/ ==="
  node tests/smoke.mjs --url "http://127.0.0.1:$PORT/" --out docs/qa/http ${PREFIX:+--prefix "$PREFIX"} || STATUS=1
  [ -n "${SERVER_PID:-}" ] && kill $SERVER_PID 2>/dev/null
fi
if [ "$MODE" != "--http-only" ]; then
  if [ "$MODE" != "--file-only" ] && [ "${NO_BUILD:-0}" != "1" ]; then
    echo "=== building dist/sugar_glider_tree.html ==="
    python3 tools/build_single.py || STATUS=1
  fi
  if [ -f "$REPO/dist/sugar_glider_tree.html" ]; then
    echo "=== file:// offline smoke test: dist/sugar_glider_tree.html ==="
    node tests/smoke.mjs --file dist/sugar_glider_tree.html --offline --out docs/qa/file || STATUS=1
  else
    echo "dist/sugar_glider_tree.html missing; skipping file:// test"
    STATUS=1
  fi
fi
exit $STATUS
