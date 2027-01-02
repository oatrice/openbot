#!/usr/bin/env bash
set -euo pipefail

APP_PATH="${HOME}/Applications/OpenBot-oat.app"
BASE_DIR="${HOME}/Library/Application Support"
DOWNLOADS_DIR="${HOME}/Downloads"
COUNT=3
ZIP_PATH=""
DO_UPDATE=false
USE_LATEST_ZIP=false

usage() {
  cat <<EOF
Usage:
  ./open-instances.sh [count]
  ./open-instances.sh --update <path-to-zip> [count]
  ./open-instances.sh --update-latest [count]
  ./open-instances.sh --help

Options:
  count                    Number of instances to launch (default: 3)
  --update <path-to-zip>   Close running OpenBot-oat instances, install zip to
                           ~/Applications/OpenBot-oat.app, clear quarantine,
                           then launch instances
  --update-latest          Same as --update using the newest
                           OpenBot-*-oat.*-arm64.zip in ~/Downloads
  --help                   Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --update)
      if [[ $# -lt 2 ]]; then
        echo "Missing zip path for --update" >&2
        usage >&2
        exit 1
      fi
      DO_UPDATE=true
      ZIP_PATH="$2"
      shift 2
      ;;
    --update-latest)
      DO_UPDATE=true
      USE_LATEST_ZIP=true
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      if [[ "$1" =~ ^[0-9]+$ ]] && [[ "$1" -ge 1 ]]; then
        COUNT="$1"
        shift
      else
        echo "Unknown argument: $1" >&2
        usage >&2
        exit 1
      fi
      ;;
  esac
done

update_app() {
  local zip="$1"
  if [[ ! -f "${zip}" ]]; then
    echo "Zip file not found: ${zip}" >&2
    exit 1
  fi

  pkill -f "${APP_PATH}/Contents/MacOS/OpenBot" >/dev/null 2>&1 || true
  sleep 1

  local tmpdir
  tmpdir=$(mktemp -d)
  trap 'rm -rf "${tmpdir}"' RETURN

  ditto -x -k "${zip}" "${tmpdir}"
  if [[ ! -d "${tmpdir}/OpenBot.app" ]]; then
    echo "OpenBot.app not found inside ${zip}" >&2
    exit 1
  fi

  rm -rf "${APP_PATH}"
  mv "${tmpdir}/OpenBot.app" "${APP_PATH}"
  xattr -cr "${APP_PATH}"

  local version
  version=$(defaults read "${APP_PATH}/Contents/Info.plist" CFBundleShortVersionString)
  echo "Updated ${APP_PATH} to version ${version}"
}

if [[ "${DO_UPDATE}" == true ]]; then
  if [[ "${USE_LATEST_ZIP}" == true ]]; then
    ZIP_PATH=$(ls -t "${DOWNLOADS_DIR}"/OpenBot-*-oat.*-arm64.zip 2>/dev/null | head -n 1 || true)
    if [[ -z "${ZIP_PATH}" ]]; then
      echo "No OpenBot-*-oat.*-arm64.zip found in ${DOWNLOADS_DIR}" >&2
      exit 1
    fi
    echo "Using latest zip: ${ZIP_PATH}"
  fi
  update_app "${ZIP_PATH}"
fi

if [[ ! -d "${APP_PATH}" ]]; then
  echo "OpenBot-oat app not found at ${APP_PATH}" >&2
  exit 1
fi

for i in $(seq 1 "${COUNT}"); do
  if [[ "${i}" -eq 1 ]]; then
    PROFILE="OpenBot-rc1-copy"
  else
    PROFILE="OpenBot-rc1-copy${i}"
  fi
  DATA_DIR="${BASE_DIR}/${PROFILE}"
  mkdir -p "${DATA_DIR}"
  if pgrep -f "${APP_PATH}/Contents/MacOS/OpenBot --user-data-dir=${DATA_DIR}" >/dev/null 2>&1; then
    echo "Instance ${i} already running with userData: ${DATA_DIR}"
  else
    open -n -a "${APP_PATH}" --args --user-data-dir="${DATA_DIR}"
    echo "Started instance ${i} with userData: ${DATA_DIR}"
  fi
done
