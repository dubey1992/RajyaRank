#!/usr/bin/env bash
# Checks an APK before it goes on the website (SEC-14, SEC-12).
#
#   scripts/check-apk.sh build/app/outputs/flutter-apk/app-release.apk
#
# 1. Every phone type the APK installs on must have the app inside. Android
#    picks one lib/<type> folder, so a folder with only a plugin in it installs
#    and then crashes on opening. That is what v1.1.1 did on 32-bit phones.
# 2. A release must run on 32-bit phones (armeabi-v7a) and 64-bit (arm64-v8a).
# 3. A release must be signed with RajyaRank's own key, or phones refuse it as
#    an update.
#
# --any-key skips check 3. CI uses it, because it doesn't have the release key.
set -euo pipefail

# The fingerprint of the certificate, which every copy of the app shows. Not a secret.
RELEASE_CERT=788510e79c1d97a4a0f822aea30cc0a1fd2edc873c141cba7129b62fd958ea2e

any_key=false
if [ "${1:-}" = "--any-key" ]; then any_key=true; shift; fi
apk=${1:?Usage: check-apk.sh [--any-key] <file.apk>}
[ -f "$apk" ] || { echo "No such file: $apk"; exit 2; }

failed=false
problem() { echo "PROBLEM: $1"; failed=true; }

# jar comes with Java, so this also works in Git Bash on Windows, without unzip.
if command -v unzip >/dev/null; then files=$(unzip -Z1 "$apk"); else files=$(jar tf "$apk"); fi
has() { grep -qxF "$1" <<<"$files"; }

# A debug build keeps the app's own code here instead of in libapp.so.
debug=false
if has assets/flutter_assets/kernel_blob.bin; then debug=true; fi

types=$(sed -n 's#^lib/\([^/]*\)/.*#\1#p' <<<"$files" | sort -u)
[ -n "$types" ] || problem "the APK has no lib folder"
for type in $types; do
  missing=""
  has "lib/$type/libflutter.so" || missing="libflutter.so"
  if ! $debug && ! has "lib/$type/libapp.so"; then missing="$missing libapp.so"; fi
  if [ -n "$missing" ]; then problem "$type has no $missing: these phones install the app and it crashes"; else echo "OK: $type has the app"; fi
done
if ! $debug; then
  for type in armeabi-v7a arm64-v8a; do
    grep -qx "$type" <<<"$types" || problem "$type is missing: these phones can't install the app"
  done
fi

if $any_key; then
  echo "Skipped: whose key signed it (--any-key)"
else
  sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-${LOCALAPPDATA:-$HOME}/Android/Sdk}}
  signer=$(command -v apksigner || ls -d "$sdk"/build-tools/*/apksigner "$sdk"/build-tools/*/apksigner.bat 2>/dev/null | sort -V | tail -1 || true)
  if [ -z "$signer" ]; then
    problem "can't find apksigner, so the signature isn't checked. Set ANDROID_HOME to the Android SDK folder"
  elif ! certs=$("$signer" verify --print-certs "$apk" 2>&1); then
    problem "the signature isn't valid"
  else
    cert=$(sed -n 's/.*certificate SHA-256 digest: *\([0-9a-f]*\).*/\1/p' <<<"$certs" | head -1)
    echo "Signing certificate SHA-256: $cert"
    if [ "$cert" = "$RELEASE_CERT" ]; then echo "OK: signed with RajyaRank's release key"; else problem "not signed with RajyaRank's release key"; fi
  fi
fi

if $failed; then echo "Don't publish this APK."; exit 1; fi
echo "All checks passed."
