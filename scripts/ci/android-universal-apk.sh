#!/usr/bin/env bash
# Convert a signed Android App Bundle into a signed universal APK with the
# upload keystore, then verify its signing certificate and ABIs.
#
# Usage:
#   scripts/ci/android-universal-apk.sh <input.aab> <output.apk>
#
# Environment:
#   ANDROID_KEYSTORE_PATH       Upload keystore (default: apps/mobile/upload-keystore.jks)
#   ANDROID_KEY_ALIAS           Key alias in the upload keystore (required unless _FILE is set)
#   ANDROID_KEY_ALIAS_FILE      File whose first line is the key alias (overrides ANDROID_KEY_ALIAS)
#   ANDROID_KEYSTORE_PASSWORD   Keystore password (required unless _FILE is set, never printed)
#   ANDROID_KEYSTORE_PASSWORD_FILE  File whose first line is the keystore password
#   ANDROID_KEY_PASSWORD        Key password (required unless _FILE is set, never printed)
#   ANDROID_KEY_PASSWORD_FILE   File whose first line is the key password
#   REQUIRE_ANDROID_ABIS        Optional comma-separated ABIs required in the APK.
#                               Defaults to every ABI present in the input AAB.
#   ANDROID_TOOLS_DIR           Tool cache directory (default: $CI_PROJECT_DIR/.android-tools)
set -euo pipefail
umask 077

BUNDLETOOL_VERSION="1.18.3"
BUNDLETOOL_SHA256="a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29"
TOOLS_DIR="${ANDROID_TOOLS_DIR:-${CI_PROJECT_DIR:-$PWD}/.android-tools}"
BUNDLETOOL_JAR="$TOOLS_DIR/bundletool-all-$BUNDLETOOL_VERSION.jar"

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

if [ "$#" -ne 2 ]; then
  fail "usage: $0 <input.aab> <output.apk>"
fi
input_aab="$1"
output_apk="$2"
[ -f "$input_aab" ] || fail "input AAB not found: $input_aab"
keystore="${ANDROID_KEYSTORE_PATH:-apps/mobile/upload-keystore.jks}"
[ -f "$keystore" ] || fail "upload keystore not found: $keystore"

read_secret_file() {
  local label="$1"
  local file="$2"
  [ -f "$file" ] || fail "$label file not found: $file"
  head -n 1 "$file"
}
if [ -n "${ANDROID_KEY_ALIAS_FILE:-}" ]; then
  ANDROID_KEY_ALIAS="$(read_secret_file ANDROID_KEY_ALIAS_FILE "$ANDROID_KEY_ALIAS_FILE")"
fi
if [ -n "${ANDROID_KEYSTORE_PASSWORD_FILE:-}" ]; then
  ANDROID_KEYSTORE_PASSWORD="$(read_secret_file ANDROID_KEYSTORE_PASSWORD_FILE "$ANDROID_KEYSTORE_PASSWORD_FILE")"
fi
if [ -n "${ANDROID_KEY_PASSWORD_FILE:-}" ]; then
  ANDROID_KEY_PASSWORD="$(read_secret_file ANDROID_KEY_PASSWORD_FILE "$ANDROID_KEY_PASSWORD_FILE")"
fi
[ -n "${ANDROID_KEY_ALIAS:-}" ] || fail "ANDROID_KEY_ALIAS or ANDROID_KEY_ALIAS_FILE is required"
[ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] || fail "ANDROID_KEYSTORE_PASSWORD or ANDROID_KEYSTORE_PASSWORD_FILE is required"
[ -n "${ANDROID_KEY_PASSWORD:-}" ] || fail "ANDROID_KEY_PASSWORD or ANDROID_KEY_PASSWORD_FILE is required"

if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then
  JAVA_BIN="$JAVA_HOME/bin/java"
else
  JAVA_BIN="$(command -v java || true)"
fi
[ -n "$JAVA_BIN" ] || fail "java is not available; source .android-tools/env.sh first"

if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/keytool" ]; then
  KEYTOOL_BIN="$JAVA_HOME/bin/keytool"
else
  KEYTOOL_BIN="$(command -v keytool || true)"
fi
[ -n "$KEYTOOL_BIN" ] || fail "keytool is not available; source .android-tools/env.sh first"

command -v unzip >/dev/null 2>&1 || fail "unzip is required"
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is required"
command -v curl >/dev/null 2>&1 || fail "curl is required"

find_apksigner() {
  if [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME/build-tools" ]; then
    local newest
    newest="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1 || true)"
    if [ -n "$newest" ] && [ -x "$newest/apksigner" ]; then
      printf '%s\n' "$newest/apksigner"
      return 0
    fi
  fi
  command -v apksigner 2>/dev/null || true
}
APKSIGNER_BIN="$(find_apksigner)"
[ -n "$APKSIGNER_BIN" ] || fail "apksigner is not available; install Android build-tools and source .android-tools/env.sh"

ensure_bundletool() {
  if [ -f "$BUNDLETOOL_JAR" ] && printf '%s  %s\n' "$BUNDLETOOL_SHA256" "$BUNDLETOOL_JAR" | sha256sum -c - >/dev/null 2>&1; then
    echo "bundletool $BUNDLETOOL_VERSION verified in $BUNDLETOOL_JAR"
    return 0
  fi
  mkdir -p "$TOOLS_DIR"
  local tmp
  tmp="$(mktemp "$TOOLS_DIR/.bundletool-all-$BUNDLETOOL_VERSION.XXXXXX")"
  echo "Downloading bundletool $BUNDLETOOL_VERSION"
  if ! curl -fsSL --retry 5 --retry-delay 5 --retry-all-errors --connect-timeout 20 --max-time 300 \
    -o "$tmp" "https://github.com/google/bundletool/releases/download/$BUNDLETOOL_VERSION/bundletool-all-$BUNDLETOOL_VERSION.jar"; then
    rm -f "$tmp"
    fail "failed to download bundletool $BUNDLETOOL_VERSION"
  fi
  if ! printf '%s  %s\n' "$BUNDLETOOL_SHA256" "$tmp" | sha256sum -c - >/dev/null 2>&1; then
    rm -f "$tmp"
    fail "bundletool $BUNDLETOOL_VERSION checksum mismatch"
  fi
  mv "$tmp" "$BUNDLETOOL_JAR"
  echo "bundletool $BUNDLETOOL_VERSION downloaded and checksum verified"
}

extract_abis() {
  # APKs store native libraries at lib/<abi>/, while AAB module files live at
  # <module>/lib/<abi>/ (normally base/lib/<abi>/). Accept both layouts.
  unzip -Z1 "$1" | sed -n -E 's|^([^/]+/)?lib/([^/]+)/.*|\2|p' | sort -u
}

ensure_bundletool

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/openbot-android-apk.XXXXXX")"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

printf '%s\n' "$ANDROID_KEYSTORE_PASSWORD" > "$tmp_dir/keystore.pass"
printf '%s\n' "$ANDROID_KEY_PASSWORD" > "$tmp_dir/key.pass"
chmod 600 "$tmp_dir/keystore.pass" "$tmp_dir/key.pass"

aab_abis="$(extract_abis "$input_aab")"
[ -n "$aab_abis" ] || fail "input AAB has no lib/<abi>/ entries"
if [ -n "${REQUIRE_ANDROID_ABIS:-}" ]; then
  expected_abis="$(printf '%s' "$REQUIRE_ANDROID_ABIS" | tr ',' '\n' | sed '/^$/d' | sort -u)"
else
  expected_abis="$aab_abis"
fi
[ -n "$expected_abis" ] || fail "REQUIRE_ANDROID_ABIS is empty"
for abi in $expected_abis; do
  if ! grep -qx "$abi" <<<"$aab_abis"; then
    fail "input AAB is missing required ABI: $abi (found: $(printf '%s' "$aab_abis" | tr '\n' ' '))"
  fi
done

echo "Building universal APK from $(basename "$input_aab") with bundletool $BUNDLETOOL_VERSION"
"$JAVA_BIN" -jar "$BUNDLETOOL_JAR" build-apks \
  --mode=universal \
  --bundle="$input_aab" \
  --output="$tmp_dir/app.apks" \
  --ks="$keystore" \
  --ks-key-alias="$ANDROID_KEY_ALIAS" \
  --ks-pass="file:$tmp_dir/keystore.pass" \
  --key-pass="file:$tmp_dir/key.pass" \
  --overwrite

unzip -p "$tmp_dir/app.apks" universal.apk > "$tmp_dir/universal.apk"
[ -s "$tmp_dir/universal.apk" ] || fail "bundletool did not produce universal.apk"

aab_cert_raw="$("$KEYTOOL_BIN" -printcert -jarfile "$input_aab")" || fail "unable to read signing certificate from input AAB"
aab_cert="$(printf '%s\n' "$aab_cert_raw" | sed -n 's/.*SHA256:[[:space:]]*//p' | head -n 1 | tr -d ':\r ' | tr '[:upper:]' '[:lower:]')"
[ "${#aab_cert}" -eq 64 ] || fail "could not parse AAB signing certificate SHA-256"

apksigner_out="$("$APKSIGNER_BIN" verify --print-certs "$tmp_dir/universal.apk")" || fail "apksigner verification failed for generated APK"
apk_certs="$(printf '%s\n' "$apksigner_out" | grep 'certificate SHA-256 digest: ' | grep -v '^Source Stamp' | awk '{print $NF}' | tr '[:upper:]' '[:lower:]' | sort -u || true)"
apk_cert_count="$(printf '%s\n' "$apk_certs" | sed '/^$/d' | wc -l | tr -d ' ')"
[ "$apk_cert_count" -eq 1 ] || fail "expected exactly one APK signer certificate, found $apk_cert_count"
apk_cert="$(printf '%s\n' "$apk_certs" | sed '/^$/d' | head -n 1)"
[ "$apk_cert" = "$aab_cert" ] || fail "APK signing certificate $apk_cert does not match AAB signing certificate $aab_cert"

apk_abis="$(extract_abis "$tmp_dir/universal.apk")"
missing_abis=""
for abi in $expected_abis; do
  if ! grep -qx "$abi" <<<"$apk_abis"; then
    missing_abis="${missing_abis}${missing_abis:+, }$abi"
  fi
done
[ -z "$missing_abis" ] || fail "universal APK is missing required ABI(s): $missing_abis (found: $(printf '%s' "$apk_abis" | tr '\n' ' '))"

aab_sha="$(sha256sum "$input_aab" | awk '{print $1}')"
apk_sha="$(sha256sum "$tmp_dir/universal.apk" | awk '{print $1}')"

mkdir -p "$(dirname "$output_apk")"
mv "$tmp_dir/universal.apk" "$output_apk"

echo "AAB: $input_aab"
echo "AAB SHA-256: $aab_sha"
echo "AAB signing certificate SHA-256: $aab_cert"
echo "APK: $output_apk"
echo "APK SHA-256: $apk_sha"
echo "APK signing certificate SHA-256: $apk_cert"
echo "Signing certificate check: OK (APK matches AAB)"
echo "Required ABIs present: $(printf '%s' "$expected_abis" | tr '\n' ' ' | sed 's/ $//')"
