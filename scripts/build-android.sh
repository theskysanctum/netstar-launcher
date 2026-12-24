#!/usr/bin/env bash
# Builds NetStar Launcher and NetStar Games with the Android SDK's own tools, no Gradle: aapt2 for
# resources and the manifest, javac for the sources, d8 for the dex, zipalign and apksigner for the
# finished APKs.
#
# The APKs land in android/NetStarLauncher.apk, android/NetStarGames.apk and android/NetStarRGSX.apk.
# The SDK is looked for in ANDROID_HOME, ANDROID_SDK_ROOT, then the usual per-user location that
# Android Studio and sdkmanager install into.

set -euo pipefail
cd "$(dirname "$0")/.."

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-${LOCALAPPDATA:-$HOME/Android/Sdk}}}"
PLATFORM="$SDK/platforms/android-34/android.jar"
BUILD_ROOT="android/build"
LAUNCHER_APK="android/NetStarLauncher.apk"
GAMES_APK="android/NetStarGames.apk"
RGSX_APK="android/NetStarRGSX.apk"

# The newest installed build-tools. Build-tools 34 is the minimum this project names; newer ones are
# used when present because older d8 builds cannot read the newest class files.
BT=""
for version in 37.0.0 36.1.0 36.0.0 35.0.1 35.0.0 34.0.0; do
  if [ -d "$SDK/build-tools/$version" ]; then
    BT="$SDK/build-tools/$version"
    break
  fi
done
if [ -z "$BT" ]; then
  echo "no build-tools installed under $SDK/build-tools" >&2
  exit 1
fi
echo "build-tools $(basename "$BT")"

# Windows' tools carry .exe; Linux and macOS runners' do not.
EXE=""
if [ -e "$BT/aapt2.exe" ]; then EXE=".exe"; fi

for tool in "$BT/aapt2$EXE" "$BT/zipalign$EXE" "$BT/lib/d8.jar" "$BT/lib/apksigner.jar" "$PLATFORM"; do
  if [ ! -e "$tool" ]; then
    echo "missing $tool" >&2
    echo "install it with: sdkmanager \"build-tools;34.0.0\" \"platforms;android-34\"" >&2
    exit 1
  fi
done

# Use the JDK at JAVA_HOME when there is one, otherwise whatever is on PATH.
if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ]; then
  JAVAC="$JAVA_HOME/bin/javac"
  JAVA="$JAVA_HOME/bin/java"
  JAR="$JAVA_HOME/bin/jar"
  KEYTOOL="$JAVA_HOME/bin/keytool"
else
  JAVAC=javac
  JAVA=java
  JAR=jar
  KEYTOOL=keytool
fi

rm -rf "$BUILD_ROOT"
mkdir -p "$BUILD_ROOT"

# Release signing: each app has its own release keystore. The keystores stay outside the repository
# and CI receives them from GitHub Secrets. A build stops instead of falling back to a debug key.
sign_app() {
  local name="$1" apk="$2" out="$3" prefix="$4"
  local ks_var="${prefix}_KEYSTORE" pass_var="${prefix}_KEYSTORE_PASSWORD"
  local alias_var="${prefix}_KEY_ALIAS" key_pass_var="${prefix}_KEY_PASSWORD"
  local keystore="${!ks_var:-}" storepass="${!pass_var:-}"
  local alias="${!alias_var:-}" keypass="${!key_pass_var:-}"
  if [ -z "$keystore" ] || [ -z "$storepass" ] || [ -z "$alias" ] || [ -z "$keypass" ]; then
    echo "Missing release signing values for $name: $ks_var, $pass_var, $alias_var, $key_pass_var" >&2
    exit 1
  fi
  if [ ! -f "$keystore" ]; then
    echo "Release keystore for $name not found: $keystore" >&2
    exit 1
  fi
  "$JAVA" -jar "$BT/lib/apksigner.jar" sign \
    --ks "$keystore" --ks-pass "pass:$storepass" --key-pass "pass:$keypass" \
    --ks-key-alias "$alias" \
    --out "$apk" "$out/aligned.apk"

  "$JAVA" -jar "$BT/lib/apksigner.jar" verify "$apk" > /dev/null
  echo "[$name] signed and verified"
}

build_app() {
  local name="$1" manifest="$2" res="$3" assets="$4" srcs="$5" out="$6" apk="$7" signing_prefix="$8"
  mkdir -p "$out/gen" "$out/classes" "$out/dex"

  echo "[$name] resources"
  "$BT/aapt2$EXE" compile --dir "$res" -o "$out/res.zip"
  "$BT/aapt2$EXE" link \
    -o "$out/base.apk" \
    -I "$PLATFORM" \
    --manifest "$manifest" \
    --java "$out/gen" \
    -A "$assets" \
    --min-sdk-version 26 \
    --target-sdk-version 34 \
    "$out/res.zip"

  echo "[$name] java"
  # shellcheck disable=SC2046
  "$JAVAC" -nowarn -Xlint:-options -source 11 -target 11 -classpath "$PLATFORM" -d "$out/classes" \
    $(find $srcs "$out/gen" -name '*.java')

  echo "[$name] dex"
  # shellcheck disable=SC2046
  "$JAVA" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --lib "$PLATFORM" --min-api 26 --output "$out/dex" \
    $(find "$out/classes" -name '*.class')

  echo "[$name] package"
  cp "$out/base.apk" "$out/unsigned.apk"
  (cd "$out/dex" && "$JAR" uf ../unsigned.apk .)
  "$BT/zipalign$EXE" -f -p 4 "$out/unsigned.apk" "$out/aligned.apk"

  sign_app "$name" "$apk" "$out" "$signing_prefix"
}

build_app "NetStar Launcher" \
  "android/AndroidManifest.xml" \
  "android/res" \
  "android/assets" \
  "android/src android/shared" \
  "$BUILD_ROOT/launcher" \
  "$LAUNCHER_APK" \
  NETSTAR_LAUNCHER

build_app "NetStar Games" \
  "android/games/AndroidManifest.xml" \
  "android/games/res" \
  "android/games/assets" \
  "android/games/src android/shared" \
  "$BUILD_ROOT/games" \
  "$GAMES_APK" \
  NETSTAR_GAMES

# NetStar RGSX has its own release signing values when they are set. Without them it uses the
# NetStar Games Android key, so the two existing signing sets already build all three apps.
export NETSTAR_RGSX_KEYSTORE="${NETSTAR_RGSX_KEYSTORE:-${NETSTAR_GAMES_KEYSTORE:-}}"
export NETSTAR_RGSX_KEYSTORE_PASSWORD="${NETSTAR_RGSX_KEYSTORE_PASSWORD:-${NETSTAR_GAMES_KEYSTORE_PASSWORD:-}}"
export NETSTAR_RGSX_KEY_ALIAS="${NETSTAR_RGSX_KEY_ALIAS:-${NETSTAR_GAMES_KEY_ALIAS:-}}"
export NETSTAR_RGSX_KEY_PASSWORD="${NETSTAR_RGSX_KEY_PASSWORD:-${NETSTAR_GAMES_KEY_PASSWORD:-}}"

build_app "NetStar RGSX" \
  "android/rgsx/AndroidManifest.xml" \
  "android/rgsx/res" \
  "android/rgsx/assets" \
  "android/rgsx/src android/shared" \
  "$BUILD_ROOT/rgsx" \
  "$RGSX_APK" \
  NETSTAR_RGSX

ls -lh "$LAUNCHER_APK" "$GAMES_APK" "$RGSX_APK" | awk '{print $5, $9}'
