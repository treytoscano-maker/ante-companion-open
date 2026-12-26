#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out="$(mktemp -d "$PWD/evidence/mac-XXXXXX")"
echo "$out" > evidence/last-mac
swiftc -module-cache-path "$PWD/evidence/cache" -swift-version 5 -warnings-as-errors -parse-as-library -target arm64-apple-macos15.2 native/{Mac,Panel,Area,Capture,Companion,Shortcut,Recognition,Attachment,PasteCapsule,Projects,ReviewRoles}.swift -D KODO_TEST native/Native.swift -o evidence/fixture
app="${KODO_STAGE:-$PWD/evidence/staged}/Ante Companion.app"
if [ ! -d "$app" ]; then app="$PWD/Ante Companion.app"; fi
evidence/fixture "$app/Contents/Resources/Quick-Edit.html" "$PWD/native/test-card.png" "$out" | tee "$out/log"
