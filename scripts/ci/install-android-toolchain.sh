#!/bin/bash
set -eu
TOOLS="${CI_PROJECT_DIR:-$PWD}/.android-tools"
JDK_DIR="$TOOLS/jdk"
SDK_DIR="$TOOLS/android-sdk"
ENV_FILE="$TOOLS/env.sh"
mkdir -p "$TOOLS"

write_env() {
  {
    printf 'export JAVA_HOME=%q\n' "$JDK_DIR"
    printf 'export ANDROID_HOME=%q\n' "$SDK_DIR"
    printf 'export ANDROID_SDK_ROOT=%q\n' "$SDK_DIR"
    printf 'export PATH=%q\n' "$JDK_DIR/bin:$SDK_DIR/cmdline-tools/latest/bin:$SDK_DIR/platform-tools:$PATH"
  } > "$ENV_FILE"
}

if command -v java >/dev/null 2>&1 && command -v sdkmanager >/dev/null 2>&1; then
  echo "Android toolchain already present:"
  java -version 2>&1 | head -1
  printenv ANDROID_HOME || printenv ANDROID_SDK_ROOT || true
  JDK_DIR="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"
  SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  if [ -n "$SDK_DIR" ]; then
    write_env
    echo "Wrote $ENV_FILE from the existing toolchain."
    exit 0
  fi
fi

if [ ! -x "$JDK_DIR/bin/java" ]; then
  echo "Downloading JDK 17 (Temurin) into $JDK_DIR"
  TMP_JDK="$(mktemp -d)"
  curl -fsSL --retry 5 --retry-delay 5 --retry-all-errors --connect-timeout 20 --max-time 600 \
    -o "$TMP_JDK/jdk.tar.gz" \
    "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse"
  mkdir -p "$JDK_DIR"
  tar -xzf "$TMP_JDK/jdk.tar.gz" -C "$JDK_DIR" --strip-components=1
  rm -rf "$TMP_JDK"
fi
export JAVA_HOME="$JDK_DIR"
export PATH="$JDK_DIR/bin:$PATH"
java -version 2>&1 | head -1

SDKMANAGER="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$SDKMANAGER" ]; then
  echo "Downloading Android command line tools into $SDK_DIR"
  TMP_SDK="$(mktemp -d)"
  curl -fsSL --retry 5 --retry-delay 5 --retry-all-errors --connect-timeout 20 --max-time 600 \
    -o "$TMP_SDK/tools.zip" \
    "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
  mkdir -p "$SDK_DIR/cmdline-tools/latest"
  unzip -q -o "$TMP_SDK/tools.zip" -d "$TMP_SDK/unpack"
  cp -a "$TMP_SDK/unpack/cmdline-tools/." "$SDK_DIR/cmdline-tools/latest/"
  rm -rf "$TMP_SDK"
fi
export ANDROID_HOME="$SDK_DIR"
export ANDROID_SDK_ROOT="$SDK_DIR"
export PATH="$SDK_DIR/cmdline-tools/latest/bin:$SDK_DIR/platform-tools:$PATH"

yes | sdkmanager --licenses >/dev/null 2>&1 || true
if ! sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"; then
  echo "API 36 packages unavailable. Falling back to API 35."
  sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"
fi

write_env
echo "Toolchain ready. Run: . $ENV_FILE"
