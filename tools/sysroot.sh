#!/bin/bash
# Local sysroot for headless Chromium (no root needed). Extracts the Ubuntu libs Chromium needs.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/.sysroot"
mkdir -p "$ROOT/debs" "$ROOT/root" "$ROOT/lists/partial" "$ROOT/cache/archives/partial"
APT="apt-get -o Dir::State::lists=$ROOT/lists -o Dir::Cache=$ROOT/cache -o Dir::Etc::sourcelist=/etc/apt/sources.list.d/ubuntu.sources -o Dir::Etc::sourceparts=/dev/null"
APTC="apt-cache -o Dir::State::lists=$ROOT/lists"
if [ ! -f "$ROOT/lists/lock" ] || [ -z "$(ls "$ROOT/lists" | grep Packages)" ]; then
  $APT -o APT::Get::List-Cleanup=0 update 2>&1 | tail -1
fi
cd "$ROOT/debs"
CH=$(ls /workspace/homes/*/.cache/ms-playwright/chromium-*/chrome-linux/chrome | head -1)
SYS="$ROOT/root"
export LD_LIBRARY_PATH="$SYS/usr/lib/x86_64-linux-gnu:$SYS/lib/x86_64-linux-gnu:$SYS/usr/lib/x86_64-linux-gnu/pulseaudio"
PKGS="libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libatspi2.0-0t64 libcups2t64 libdrm2 libgbm1 libasound2t64 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libx11-6 libxcb1 libxext6 libpango-1.0-0 libcairo2 libglib2.0-0t64 libdbus-1-3 libexpat1 libxshmfence1"
for i in 1 2 3; do
  ALL="$PKGS $(echo $PKGS | tr ' ' '\n' | sort -u | xargs $APTC depends --recurse --no-recommends --no-suggests --no-conflicts --no-breaks --no-replaces --no-enhances 2>/dev/null | grep -E '^[a-z0-9][a-zA-Z0-9.+-]+$' | sort -u | tr '\n' ' ')"
  (cd "$ROOT/debs" && $APT download $ALL >/dev/null 2>&1) || true
  # also refresh apt cache files location for download
  for d in "$ROOT/debs"/*.deb; do [ -f "$d" ] && dpkg-deb -x "$d" "$SYS" >/dev/null 2>&1 || true; done
  NF=$(ldd "$CH" 2>/dev/null | grep "not found" | awk '{print $1}' | sort -u)
  [ -z "$NF" ] && { echo "chromium libs OK ($(ls "$ROOT/debs" | wc -l) debs)"; exit 0; }
  echo "iter $i missing: $NF"
  NEW=""
  for so in $NF; do
    for cand in libx11-6 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxrandr2 libasound2t64 libatk1.0-0t64 libatk-bridge2.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libxcb1 libxkbcommon0 libudev1 libxss1 libx11-xcb1 libwayland-client0; do
      if $APTC show "$cand" 2>/dev/null | grep -q "Provides:.*$so" || dpkg-deb -c "$ROOT/debs/${cand}_"*.deb 2>/dev/null | grep -q "/$so$"; then NEW="$NEW $cand"; fi
    done
  done
  [ -z "$NEW" ] && { echo "unresolved: $NF"; exit 1; }
  PKGS="$NEW"
done
exit 1
