#!/usr/bin/env bash
# Make a release of Figmod: the app built for release and signed with a Developer ID, on a
# notarized disk image, with the update feed's entry for it.
#
#   scripts/release.sh             build everything into app/releases/ and stop
#   scripts/release.sh --publish   then put it on GitHub as the release v<version>
#
# The version is MARKETING_VERSION in project.yml and the build is CURRENT_PROJECT_VERSION,
# which Sparkle compares and which must go up with every release. What the release changes is
# written in release-notes/<version>.md, which the feed carries to the app's update window.
#
# It needs, on the Mac it runs on:
#   - Local.xcconfig with the team's ID (see Support/Signing.xcconfig), and that team's
#     Developer ID Application certificate in the keychain
#   - a notarytool keychain profile, named by NOTARY_PROFILE (default "figmod"), made once with
#     `xcrun notarytool store-credentials`
#   - Sparkle's private key in the keychain, the one whose public half is SUPublicEDKey
#   - XcodeGen, and `gh` signed in for --publish
#
# The feed is written to app/releases/appcast.xml. It is served by the website, so copy it to
# public/appcast.xml of the website's repository and deploy that, after the release is on
# GitHub: the feed is what tells every installed Figmod there is something to fetch.
set -euo pipefail

APP="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP"

REPOSITORY="madebyfrmwrk/Figmod"
NOTARY_PROFILE="${NOTARY_PROFILE:-figmod}"
PUBLISH=""
[[ "${1:-}" == "--publish" ]] && PUBLISH=1

setting() { sed -n "s/^ *$1: *\"\{0,1\}\([^\"]*\)\"\{0,1\} *$/\1/p" project.yml | head -1; }
VERSION="$(setting MARKETING_VERSION)"
BUILD="$(setting CURRENT_PROJECT_VERSION)"
TEAM="$(sed -n 's/^ *DEVELOPMENT_TEAM *= *//p' Local.xcconfig 2>/dev/null | head -1)"
NOTES="release-notes/$VERSION.md"

[[ -n "$VERSION" && -n "$BUILD" ]] || { echo "No version in project.yml." >&2; exit 1; }
[[ -n "$TEAM" ]] || { echo "No DEVELOPMENT_TEAM in Local.xcconfig." >&2; exit 1; }
[[ -s "$NOTES" ]] || { echo "Write what this release changes in $NOTES first." >&2; exit 1; }
[[ -x Vendor/node ]] || { echo "Run scripts/fetch-node.sh first." >&2; exit 1; }

OUT="$APP/releases"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
NAME="Figmod-$VERSION"
DMG="$OUT/$NAME.dmg"
mkdir -p "$OUT"
[[ ! -e "$DMG" ]] || { echo "$DMG is there already: a release is made once. Raise the version." >&2; exit 1; }

echo "Figmod $VERSION ($BUILD)"

# ── Build, and export signed with the Developer ID ──────────────────────────
xcodegen generate
xcodebuild -project Figmod.xcodeproj -scheme Figmod -configuration Release \
  -derivedDataPath build -archivePath "$WORK/Figmod.xcarchive" archive
cat > "$WORK/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>developer-id</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$WORK/Figmod.xcarchive" \
  -exportOptionsPlist "$WORK/export.plist" -exportPath "$WORK/export"
BUNDLE="$WORK/export/Figmod.app"

# Node.js is shipped as the Node.js project signed it: signed again, it loses the entitlements
# its JIT needs and the proxy does not start. Nothing must have signed it on the way here.
team_of() { codesign -dv "$1" 2>&1 | sed -n 's/^TeamIdentifier=//p'; }
[[ "$(team_of "$BUNDLE/Contents/MacOS/node")" == "$(team_of Vendor/node)" ]] \
  || { echo "The export signed Node.js again. Not releasing this." >&2; exit 1; }
[[ "$(team_of "$BUNDLE")" == "$TEAM" ]] || { echo "The app is not signed by $TEAM." >&2; exit 1; }
codesign --verify --deep --strict "$BUNDLE"

# ── The disk image, notarized ───────────────────────────────────────────────
mkdir "$WORK/image"
cp -R "$BUNDLE" "$WORK/image/"
ln -s /Applications "$WORK/image/Applications"
hdiutil create -volname "Figmod" -srcfolder "$WORK/image" -format UDZO -ov "$DMG"
codesign --sign "Developer ID Application" --timestamp "$DMG"
xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait
xcrun stapler staple "$DMG"
spctl --assess --type open --context context:primary-signature "$DMG"

# ── The feed ────────────────────────────────────────────────────────────────
# Sparkle's own tool signs the image, works out the deltas from the releases still in the
# folder, and writes the entry. The feed keeps the latest release alone, so every address in
# it is under this release's tag, where the image and its deltas are put.
cp "$NOTES" "$OUT/$NAME.md"
build/SourcePackages/artifacts/sparkle/Sparkle/bin/generate_appcast "$OUT" \
  --download-url-prefix "https://github.com/$REPOSITORY/releases/download/v$VERSION/" \
  --link "https://figmod.dev" \
  --embed-release-notes \
  --maximum-versions 1

echo
echo "Made $DMG ($(du -h "$DMG" | cut -f1)), and the feed at $OUT/appcast.xml."

# ── On GitHub ───────────────────────────────────────────────────────────────
# The image goes up twice: by its version, which the feed names, and as Figmod.dmg, which the
# website's download button names so that it is always the latest.
if [[ -n "$PUBLISH" ]]; then
  cp "$DMG" "$WORK/Figmod.dmg"
  DELTAS=()
  while IFS= read -r delta; do DELTAS+=("$delta"); done < <(find "$OUT" -maxdepth 1 -name "*.delta")
  gh release create "v$VERSION" --repo "$REPOSITORY" --title "Figmod $VERSION" --notes-file "$NOTES" \
    "$DMG" "$WORK/Figmod.dmg" ${DELTAS[@]+"${DELTAS[@]}"}
  echo "Published. Now copy $OUT/appcast.xml to the website's public/appcast.xml and deploy it."
else
  echo "Not published. Run again with --publish once you have tried the image."
fi
