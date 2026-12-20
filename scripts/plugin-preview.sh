#!/bin/bash
# Renders the pictures the app shows on its Plugins page: scripts/plugin-preview.sh [id…].
# Each is drawn from assets/plugins/<id>.html, a page of 480 × 270, by Chrome with no window,
# into plugins/<id>/preview.png at 960 × 540. With no id, every plugin that has a page is
# rendered. CLAUDE.md says what a picture is to show.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -x "$CHROME" ] || { echo "Chrome is not at $CHROME: name it with CHROME=…" >&2; exit 1; }

# A profile of its own, thrown away: Chrome with no window still wants somewhere to keep one.
PROFILE="$(mktemp -d)"
trap 'rm -rf "$PROFILE"' EXIT

if [ $# -eq 0 ]; then
  set -- $(cd "$ROOT/assets/plugins" && ls *.html | sed 's/\.html$//')
fi

for id in "$@"; do
  page="$ROOT/assets/plugins/$id.html"
  [ -f "$page" ] || { echo "No page for $id: assets/plugins/$id.html" >&2; exit 1; }
  [ -d "$ROOT/plugins/$id" ] || { echo "No plugin $id in plugins/" >&2; exit 1; }
  "$CHROME" --headless=new --user-data-dir="$PROFILE" --hide-scrollbars \
    --window-size=480,270 --force-device-scale-factor=2 \
    --screenshot="$ROOT/plugins/$id/preview.png" "file://$page" >/dev/null 2>&1
  echo "plugins/$id/preview.png"
done
