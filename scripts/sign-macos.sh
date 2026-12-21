#!/usr/bin/env bash
# Signs the macOS app with a Developer ID Application certificate, notarizes
# the app archive and the DMG, and staples both. Without the signing secrets
# the step says so and leaves the unsigned build as it is.
#
# Environment:
#   MACOS_CERTIFICATE_BASE64    base64 of the .p12 Developer ID certificate
#   MACOS_CERTIFICATE_PASSWORD  password of the .p12
#   MACOS_KEYCHAIN_PASSWORD     temporary keychain password
#   MACOS_APP_SIGN_IDENTITY     for example "Developer ID Application: Name (TEAMID)"
#   MACOS_NOTARY_APPLE_ID       Apple ID for notarytool
#   MACOS_NOTARY_TEAM_ID        Apple team id
#   MACOS_NOTARY_PASSWORD       app-specific password for the Apple ID
#
# Usage: scripts/sign-macos.sh APP_BUNDLE DMG ZIP
set -euo pipefail

app="${1:?app bundle path is required}"
dmg="${2:?dmg path is required}"
zip="${3:?zip path is required}"

if [ -z "${MACOS_CERTIFICATE_BASE64:-}" ]; then
  echo 'macOS signing secrets are not set; leaving the build unsigned.'
  exit 0
fi

for name in \
  MACOS_CERTIFICATE_PASSWORD \
  MACOS_KEYCHAIN_PASSWORD \
  MACOS_APP_SIGN_IDENTITY \
  MACOS_NOTARY_APPLE_ID \
  MACOS_NOTARY_TEAM_ID \
  MACOS_NOTARY_PASSWORD; do
  if [ -z "${!name:-}" ]; then
    echo "FAIL: $name is required when MACOS_CERTIFICATE_BASE64 is set." >&2
    exit 1
  fi
done

if [ ! -d "$app" ]; then
  echo "FAIL: app bundle not found: $app" >&2
  exit 1
fi

work="$(mktemp -d)"
keychain="$work/signing.keychain-db"
cleanup() {
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

cert="$work/cert.p12"
printf '%s' "$MACOS_CERTIFICATE_BASE64" | base64 --decode > "$cert"
security create-keychain -p "$MACOS_KEYCHAIN_PASSWORD" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$MACOS_KEYCHAIN_PASSWORD" "$keychain"
security import "$cert" -P "$MACOS_CERTIFICATE_PASSWORD" -A -t cert -f pkcs12 -k "$keychain"
security set-key-partition-list -S apple-tool:,apple: -k "$MACOS_KEYCHAIN_PASSWORD" "$keychain" >/dev/null
identities="$(security find-identity -v -p codesigning "$keychain" 2>/dev/null || true)"
case "$identities" in
  *"$MACOS_APP_SIGN_IDENTITY"*) ;;
  *)
    echo "FAIL: signing identity $MACOS_APP_SIGN_IDENTITY is not in the imported certificate." >&2
    printf '%s\n' "$identities" >&2
    exit 1
    ;;
esac

echo "Signing $app"
/usr/bin/codesign --force --deep --options runtime --timestamp \
  --keychain "$keychain" --sign "$MACOS_APP_SIGN_IDENTITY" "$app"
/usr/bin/codesign --verify --deep --strict --verbose=2 "$app"

notary_args=(
  --apple-id "$MACOS_NOTARY_APPLE_ID"
  --team-id "$MACOS_NOTARY_TEAM_ID"
  --password "$MACOS_NOTARY_PASSWORD"
)

echo "Notarizing the app archive $zip"
rm -f "$zip"
ditto -c -k --keepParent "$app" "$zip"
xcrun notarytool submit "$zip" "${notary_args[@]}" --wait
xcrun stapler staple "$app"
xcrun stapler validate "$app"
# Zip the stapled app again so an archived copy carries its ticket.
ditto -c -k --keepParent "$app" "$zip"

echo "Building the signed DMG $dmg"
stage="$work/dmg"
mkdir -p "$stage"
app_name="$(basename "$app")"
ditto "$app" "$stage/$app_name"
ln -s /Applications "$stage/Applications"
rm -f "$dmg"
hdiutil create -volname "NetStar Launcher" -srcfolder "$stage" -ov -format UDZO "$dmg" >/dev/null

echo "Notarizing the DMG $dmg"
xcrun notarytool submit "$dmg" "${notary_args[@]}" --wait
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"

/usr/bin/codesign --verify --deep --strict --verbose=2 "$app"
echo "Signed and notarized: $app, $dmg, $zip"
