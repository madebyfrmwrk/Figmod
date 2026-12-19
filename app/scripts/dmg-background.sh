#!/usr/bin/env bash
# Render the installer window's background, Support/dmg-background.svg, into the image the
# release uses, Support/dmg-background.tiff: one TIFF with the picture at 1x and at 2x, which
# Finder chooses between by the display. Run it after changing the drawing. Needs rsvg-convert
# (Homebrew's librsvg).
set -euo pipefail
cd "$(dirname "$0")/../Support"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
rsvg-convert -w 666 -h 476 dmg-background.svg -o "$WORK/background.png"
rsvg-convert -w 1332 -h 952 dmg-background.svg -o "$WORK/background@2x.png"
tiffutil -cathidpicheck "$WORK/background.png" "$WORK/background@2x.png" -out dmg-background.tiff
echo "Wrote Support/dmg-background.tiff"
