#!/usr/bin/env bash
# Fetch the Node.js that Figmod ships, into Vendor/node.
#
# The proxy runs on Node, and the app carries its own so that it needs nothing installed and no
# network. This downloads the official macOS builds for Apple silicon and Intel, checks each
# against the checksum pinned here, and joins the two executables into one universal binary.
# Each half keeps the Node.js project's own signature, so the binary is shipped as it is.
#
# To move to another release: change VERSION and both checksums, from
# https://nodejs.org/dist/<version>/SHASUMS256.txt
set -euo pipefail

VERSION="v26.15.0"
SHA_ARM64="6de622de10ad1bd66a25d6d5d9cef09aafc9b9985a79e83dfa0d52f0c93be406"
SHA_X64="4cb7bb2d4757f21159359588d340a77df31c6055af4948e0891de910474f7f06"

APP="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$APP/Vendor/node"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fetch() { # arch, checksum
  local name="node-$VERSION-darwin-$1"
  curl --fail --silent --show-error --location -o "$WORK/$name.tar.gz" "https://nodejs.org/dist/$VERSION/$name.tar.gz"
  echo "$2  $WORK/$name.tar.gz" | shasum -a 256 --check --status || { echo "checksum mismatch: $name" >&2; exit 1; }
  tar -xzf "$WORK/$name.tar.gz" -C "$WORK" "$name/bin/node"
}

fetch arm64 "$SHA_ARM64"
fetch x64 "$SHA_X64"

mkdir -p "$(dirname "$OUT")"
lipo -create "$WORK/node-$VERSION-darwin-arm64/bin/node" "$WORK/node-$VERSION-darwin-x64/bin/node" -output "$OUT"
codesign --verify --strict --arch arm64 "$OUT"
codesign --verify --strict --arch x86_64 "$OUT"
echo "Vendor/node: Node.js $VERSION, $(lipo -archs "$OUT")"
