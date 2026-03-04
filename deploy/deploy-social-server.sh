#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <target-dir>"
  echo "Example: $0 /opt/alan/social-server"
  exit 1
fi

TARGET_DIR="$1"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

mkdir -p "${TARGET_DIR}"
rsync -a \
  --exclude node_modules \
  --exclude dist \
  "${REPO_ROOT}/src" "${REPO_ROOT}/package.json" "${REPO_ROOT}/package-lock.json" "${REPO_ROOT}/tsconfig.json" \
  "${TARGET_DIR}/"

pushd "${TARGET_DIR}" >/dev/null
npm install
npm run build
popd >/dev/null

echo "[deploy] social-server prepared at ${TARGET_DIR}"
echo "[deploy] start with: ALAN_SOCIAL_PORT=8099 ALAN_SOCIAL_DB=./social.db npm run social:start"
