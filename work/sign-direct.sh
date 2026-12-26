#!/bin/bash
# Keep the Apple signing requirement stable across local Companion updates.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
app="${1:?Missing staged app}"
live="$PWD/Ante Companion.app"
pin=.local-dev/direct.requirement
fail(){ printf '%s\n' "$1" >&2; exit 1; }
[[ -d "$app" && ! "$app" -ef "$live" ]] || fail 'Only sign a staged build.'
[[ "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" == local.kodo.precision10 ]] || fail 'Unexpected bundle ID.'
ids=$(/usr/bin/security find-identity -v -p codesigning | /usr/bin/awk '/"Apple Development: / && length($2)==40 {print $2}')
id="${KODO_SIGNING_IDENTITY:-$ids}"
[[ "$id" =~ ^[A-Fa-f0-9]{40}$ ]] && /usr/bin/grep -Fxiq "$id" <<<"$ids" ||
    fail 'Choose one valid Apple Development certificate with KODO_SIGNING_IDENTITY. Ad hoc signing is disabled.'
/usr/bin/codesign --force --timestamp=none --sign "$id" "$app"
/usr/bin/codesign --verify --deep --strict --verbose=2 "$app"
requirement(){ /usr/bin/codesign -d -r- "$1" 2>&1 | /usr/bin/sed -En 's/^(# )?designated => //p'; }
rule="$(requirement "$app")"
[[ "$rule" == *'identifier "local.kodo.precision10"'* && "$rule" == *'anchor apple generic'* ]] ||
    fail 'The designated requirement does not identify this Apple-signed app.'
check_rule(){
    [[ "$rule" == "$1" ]] || fail 'Signing requirement changed. Keep the original Apple Development team and signing identity.'
    /usr/bin/codesign --verify --strict -R="$1" "$app"
}
if [[ -f "$pin" ]]; then check_rule "$(cat "$pin")"; fi
if [[ -d "$live" ]]; then
    prior="$(requirement "$live")"
    # Allow only the first migration from the original hash-bound development build.
    if [[ "$prior" != cdhash\ * ]]; then check_rule "$prior"; fi
fi
if [[ ! -e "$pin" ]]; then
    mkdir -p .local-dev
    (set -C; printf '%s\n' "$rule" >"$pin")
fi
printf 'Verified Apple Development signature and Companion identity.\n'
