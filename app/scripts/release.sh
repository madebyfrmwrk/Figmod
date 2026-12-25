#!/usr/bin/env bash
# Make a release of Figmod, then publish it: two steps, so that the disk image can be tried
# between them.
#
#   scripts/release.sh             build the release into app/releases/: the app signed with the
#                                  Developer ID, on a notarized disk image, and the update feed
#   scripts/release.sh --publish   put the release made last on GitHub as v<version>
#
# The version is MARKETING_VERSION in project.yml and the build is CURRENT_PROJECT_VERSION,
# which Sparkle compares and which must go up with every release. What the release changes is
# written in release-notes/<version>.md, which the feed carries to the app's update window
# and the app is built with, to show on its Figmod page. Notes that begin with a heading
# ("# Expand layers, and more") are shown by the app itself after the update, under that
# headline: leave it out of a release not worth telling of. A line that is a link to a
# YouTube video and nothing else ("[Watch the video](https://youtu.be/<id>)") gives them a
# button that opens it.
#
# It needs, on the Mac it runs on:
#   - Local.xcconfig with the team's ID (see Support/Signing.xcconfig), and that team's
#     Developer ID Application certificate in the keychain
#   - a notarytool keychain profile, named by NOTARY_PROFILE (default "figmod"), made once with
#     `xcrun notarytool store-credentials`
#   - Sparkle's private key in the keychain, the one whose public half is SUPublicEDKey. The
#     keychain asks once to let generate_appcast use it
#   - Vendor/node (scripts/fetch-node.sh), XcodeGen, Python 3 (for dmgbuild, which lays out
#     the disk image and is fetched the first time), and `gh` signed in for --publish
#
# The feed is written to app/releases/appcast.xml. It is served by the website, so after
# --publish copy it to public/appcast.xml of the website's repository and deploy that: the feed
# is what tells every installed Figmod there is something to fetch, so it goes up last.
# The website also has a page for every plugin, taken from this repository: run its
# scripts/sync-plugins.mjs before deploying, so that the site shows the plugins the release has.
set -euo pipefail

APP="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP"

REPOSITORY="madebyfrmwrk/Figmod"
NOTARY_PROFILE="${NOTARY_PROFILE:-figmod}"
case "${1:-}" in
  "") PUBLISH="" ;;
  --publish) PUBLISH=1 ;;
  *) echo "usage: scripts/release.sh [--publish]" >&2; exit 2 ;;
esac

# A setting of project.yml, by its name. Read whole and matched here, not piped through head,
# which can cut a pipe short and fail the script under pipefail.
setting() {
  local line
  while IFS= read -r line; do
    if [[ "$line" =~ ^[[:space:]]*$1:[[:space:]]*\"?([^\"]*)\"?[[:space:]]*$ ]]; then
      echo "${BASH_REMATCH[1]}"
      return
    fi
  done < project.yml
}
VERSION="$(setting MARKETING_VERSION)"
BUILD="$(setting CURRENT_PROJECT_VERSION)"
[[ -n "$VERSION" && -n "$BUILD" ]] || { echo "No version in project.yml." >&2; exit 1; }

OUT="$APP/releases"
NAME="Figmod-$VERSION"
DMG="$OUT/$NAME.dmg"
FEED="$OUT/appcast.xml"
TAG="v$VERSION"
PREFIX="https://github.com/$REPOSITORY/releases/download/$TAG/"
NOTES="release-notes/$VERSION.md"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Whether the feed has this build: once it has, the release is made.
in_feed() { [[ -f "$FEED" ]] && grep -q "<sparkle:version>$BUILD</sparkle:version>" "$FEED"; }

# ── --publish: the release made last, on GitHub ────────────────────────────
# Nothing is built again. The tag is put on the commit this is run from, which must be on
# GitHub already and hold nothing uncommitted, so that the tag is the source of what is
# released.
if [[ -n "$PUBLISH" ]]; then
  in_feed && [[ -f "$DMG" ]] || { echo "Figmod $VERSION ($BUILD) is not made yet: run scripts/release.sh first." >&2; exit 1; }
  [[ -z "$(git status --porcelain)" ]] || { echo "There are uncommitted changes. Commit and push them first." >&2; exit 1; }
  git fetch --quiet origin
  git merge-base --is-ancestor HEAD origin/main || { echo "This commit is not on GitHub. Push it first." >&2; exit 1; }

  # What the feed names under this release's address: the disk image, and any deltas.
  FILES=()
  while IFS= read -r file; do FILES+=("$OUT/$file"); done \
    < <(grep -o "${PREFIX//./\\.}[^\"]*" "$FEED" | sed "s|^$PREFIX||" | sort -u)
  for file in "${FILES[@]}"; do [[ -f "$file" ]] || { echo "The feed names $file, which is not there." >&2; exit 1; }; done

  # The image again as Figmod.dmg, which the website's download button names: the latest's.
  cp "$DMG" "$WORK/Figmod.dmg"
  gh release create "$TAG" --repo "$REPOSITORY" --target "$(git rev-parse HEAD)" \
    --title "Figmod $VERSION" --notes-file "$NOTES" "${FILES[@]}" "$WORK/Figmod.dmg"
  echo
  echo "Published $TAG. Now copy $FEED to the website's public/appcast.xml, run its scripts/sync-plugins.mjs, and deploy it."
  exit 0
fi

# ── Before building ─────────────────────────────────────────────────────────
TEAM="$(sed -n 's/^ *DEVELOPMENT_TEAM *= *//p' Local.xcconfig 2>/dev/null)"
[[ -n "$TEAM" ]] || { echo "No DEVELOPMENT_TEAM in Local.xcconfig." >&2; exit 1; }
IDENTITIES="$(security find-identity -v -p codesigning)"
IDENTITY="$(sed -n "s/.*\"\(Developer ID Application: .*($TEAM)\)\"/\1/p" <<< "$IDENTITIES")"
IDENTITY="${IDENTITY%%$'\n'*}"
[[ -n "$IDENTITY" ]] || { echo "No Developer ID Application certificate for $TEAM in the keychain." >&2; exit 1; }
[[ -s "$NOTES" ]] || { echo "Write what this release changes in $NOTES first." >&2; exit 1; }
[[ -x Vendor/node ]] || { echo "Run scripts/fetch-node.sh first." >&2; exit 1; }
! in_feed || { echo "Build $BUILD is made already. Raise CURRENT_PROJECT_VERSION for another release." >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || echo "Note: there are uncommitted changes. Commit them before --publish."
mkdir -p "$OUT"
# What a run that stopped part of the way left of this release.
rm -f "$DMG" "$OUT/$NAME.md"

echo "Figmod $VERSION ($BUILD), signed by $IDENTITY"

# ── Build, and export signed with the Developer ID ──────────────────────────
xcodegen generate
# The archive is kept in build/, to be looked into if the export fails.
ARCHIVE="$APP/build/Figmod.xcarchive"
rm -rf "$ARCHIVE"
xcodebuild -project Figmod.xcodeproj -scheme Figmod -configuration Release \
  -derivedDataPath build -archivePath "$ARCHIVE" archive
# An archive the export can make an app of names it; one that does not is a generic archive.
/usr/libexec/PlistBuddy -c "Print :ApplicationProperties:ApplicationPath" "$ARCHIVE/Info.plist" >/dev/null 2>&1 \
  || { echo "The archive is not an app's: something besides the app was installed into it." >&2; exit 1; }
cat > "$WORK/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>developer-id</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$WORK/export.plist" -exportPath "$WORK/export"
BUNDLE="$WORK/export/Figmod.app"

# Node.js is signed again here, with the Developer ID and the entitlements its JIT needs
# (Support/node.entitlements). Its own signature asks to be debugged, which notarization
# refuses, and Xcode's export signs it with no entitlements, and then the proxy does not start.
# The app is signed again after it, so that its seal is of the Node.js it carries.
NODE="$BUNDLE/Contents/MacOS/node"
cp Vendor/node "$NODE"
codesign --force --sign "$IDENTITY" --options runtime --timestamp --entitlements Support/node.entitlements "$NODE"
codesign --force --sign "$IDENTITY" --options runtime --timestamp \
  --preserve-metadata=entitlements,requirements,flags "$BUNDLE"

# Read whole before they are matched, for the reason setting() is.
team_of() { local about; about="$(codesign -dv "$1" 2>&1)"; sed -n 's/^TeamIdentifier=//p' <<< "$about"; }
entitled() { local list; list="$(codesign -d --entitlements - --xml "$1" 2>/dev/null)"; [[ "$list" == *"<key>$2</key>"* ]]; }
[[ "$(team_of "$BUNDLE")" == "$TEAM" && "$(team_of "$NODE")" == "$TEAM" ]] \
  || { echo "The app and Node.js are not both signed by $TEAM." >&2; exit 1; }
entitled "$NODE" com.apple.security.cs.allow-jit \
  || { echo "Node.js lost its JIT entitlement. Not releasing this." >&2; exit 1; }
! entitled "$NODE" com.apple.security.get-task-allow \
  || { echo "Node.js still asks to be debugged, which notarization refuses." >&2; exit 1; }
"$NODE" -e 'process.exit(0)' || { echo "The signed Node.js does not run." >&2; exit 1; }
codesign --verify --deep --strict "$BUNDLE"

# ── The disk image, notarized ───────────────────────────────────────────────
# Laid out by dmgbuild from Support/dmg.py: the window, its background and where the icons sit.
# It is kept in build/, at the version pinned here, and set up the first time.
DMGBUILD="$APP/build/dmgbuild"
if [[ ! -x "$DMGBUILD/bin/dmgbuild" ]]; then
  python3 -m venv "$DMGBUILD"
  "$DMGBUILD/bin/pip" install --quiet "dmgbuild==2.0.0" "ds_store==1.3.4" "mac_alias==2.2.4"
fi
# Made and notarized in the work folder, and put in releases/ only once Apple has accepted it.
IMAGE="$WORK/$NAME.dmg"
"$DMGBUILD/bin/dmgbuild" -s Support/dmg.py -D app="$BUNDLE" -D background="$APP/Support/dmg-background.tiff" \
  "Figmod" "$IMAGE"
codesign --sign "$IDENTITY" --timestamp "$IMAGE"

echo "Sending the disk image to Apple to be notarized. This takes a few minutes."
ANSWER="$(xcrun notarytool submit "$IMAGE" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json)" || true
STATUS="$(plutil -extract status raw - <<< "$ANSWER" 2>/dev/null)" || STATUS=""
if [[ "$STATUS" != "Accepted" ]]; then
  echo "Notarization did not pass: ${STATUS:-no answer}." >&2
  echo "$ANSWER" >&2
  if SUBMISSION="$(plutil -extract id raw - <<< "$ANSWER" 2>/dev/null)"; then
    echo "Apple's log of what it found:" >&2
    xcrun notarytool log "$SUBMISSION" --keychain-profile "$NOTARY_PROFILE" >&2 || true
  fi
  exit 1
fi
xcrun stapler staple "$IMAGE"
spctl --assess --type open --context context:primary-signature -v "$IMAGE"
mv "$IMAGE" "$DMG"

# ── The feed ────────────────────────────────────────────────────────────────
# Sparkle's own tool signs the image, works out deltas from the releases still in the folder,
# and writes the entry, with this release's notes. The feed keeps the latest release alone, so
# every address in it is under this release's tag, where --publish puts its files.
cp "$NOTES" "$OUT/$NAME.md"
build/SourcePackages/artifacts/sparkle/Sparkle/bin/generate_appcast "$OUT" \
  --download-url-prefix "$PREFIX" \
  --link "https://figmod.dev" \
  --embed-release-notes \
  --maximum-versions 1
in_feed || { echo "The feed was not written with build $BUILD." >&2; exit 1; }

echo
echo "Made $DMG ($(du -h "$DMG" | cut -f1)), and the feed at $FEED."
echo "Open the disk image and try the app. Then commit and push, and run scripts/release.sh --publish."
