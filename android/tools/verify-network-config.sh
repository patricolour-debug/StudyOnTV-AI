#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

debug_manifest="app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml"
release_manifest="app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml"

test -f "$debug_manifest"
test -f "$release_manifest"
grep -q 'android:usesCleartextTraffic="true"' "$debug_manifest"
grep -q 'android:usesCleartextTraffic="false"' "$release_manifest"
if grep -q 'android:networkSecurityConfig' "$release_manifest"; then
    echo "release manifest unexpectedly references a debug network security config" >&2
    exit 1
fi
echo "R1 manifest check passed: debug=true, release=false, release has no networkSecurityConfig"
