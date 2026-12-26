#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
mkdir -p evidence/cache
# Build away from the running app. Only a verified bundle replaces the one working copy.
app="${KODO_STAGE:-evidence/staged}/Ante Companion.app"
[[ ! "$app" -ef "$PWD/Ante Companion.app" ]] || { echo "Build into staging first." >&2; exit 1; }
root="$app/Contents"
mkdir -p "$root"/{Resources,MacOS} evidence/Pica.iconset
cp native/Info.plist "$root/"
mkdir -p dist
node work/build.cjs
cp native/{Tools.html,Landscape.png,Field.png} dist/Quick-Edit.html "$root/Resources/"
cp native/Ante.png "$root/Resources/"
for size in 16 32 128 256 512;do
  sips -z "$size" "$size" native/Emblem.png --out "evidence/Pica.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" native/Emblem.png --out "evidence/Pica.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil --convert icns evidence/Pica.iconset -o "$root/Resources/Pica.icns"
base=(swiftc -module-cache-path "$PWD/evidence/cache" -swift-version 5 -warnings-as-errors -parse-as-library -target arm64-apple-macos15.2 native/{Mac,Panel,Area,Capture,Companion,Shortcut,Recognition,Attachment,PasteCapsule,Projects,ReviewRoles}.swift)
"${base[@]}" -o "$root/MacOS/Study"
bash work/sign-direct.sh "$app"
"${base[@]}" -D KODO_TEST native/Native.swift -o evidence/fixture
