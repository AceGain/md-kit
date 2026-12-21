#!/usr/bin/env bash
set -euo pipefail
: "${APPLE_CERTIFICATE:?}" "${APPLE_CERTIFICATE_PASSWORD:?}" "${APPLE_SIGNING_IDENTITY:?}"
: "${APPLE_ID:?}" "${APPLE_PASSWORD:?}" "${APPLE_TEAM_ID:?}"
umask 077
keychain="$RUNNER_TEMP/mdkit.keychain-db"
certificate="$RUNNER_TEMP/mdkit.p12"
password=$(openssl rand -hex 32)
trap 'rm -f "$certificate"; security delete-keychain "$keychain" || true' EXIT
printf '%s' "$APPLE_CERTIFICATE" | base64 -D > "$certificate"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$certificate" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "$HOME/Library/Keychains/login.keychain-db"
unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD password
# The CLI is copied as a resource and must be signed before the enclosing bundle.
codesign --force --options runtime --timestamp --sign "$APPLE_SIGNING_IDENTITY" apps/cli/dist/mdkit-cli
pnpm tauri bundle --ci --target "$TARGET" --bundles "$BUNDLES"
app="target/$TARGET/release/bundle/macos/MD Kit.app"
codesign --verify --deep --strict "$app"
xcrun stapler validate "$app"
