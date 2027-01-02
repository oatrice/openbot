#!/usr/bin/env bash
set -euo pipefail

COUNT="${1:-3}"
APP_PATH="${HOME}/Applications/OpenBot-oat.app"
BASE_DIR="${HOME}/Library/Application Support"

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
