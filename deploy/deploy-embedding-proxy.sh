#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <target-dir>"
  echo "Example: $0 /opt/alan/embedding-proxy"
  exit 1
fi

TARGET_DIR="$1"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

mkdir -p "${TARGET_DIR}"
rsync -a --delete "${REPO_ROOT}/embedding-proxy/" "${TARGET_DIR}/"

pushd "${TARGET_DIR}" >/dev/null
npm install
npm run build
popd >/dev/null

echo "[deploy] embedding-proxy prepared at ${TARGET_DIR}"
echo "[deploy] start with: EMBEDDING_PROXY_PORT=8098 SILICONFLOW_API_KEY=*** npm start"
