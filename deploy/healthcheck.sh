#!/usr/bin/env bash
set -euo pipefail

EMBED_URL="${EMBED_URL:-http://127.0.0.1:8098}"
SOCIAL_URL="${SOCIAL_URL:-http://127.0.0.1:8099}"
ALAN_URL="${ALAN_URL:-http://127.0.0.1:7090}"

echo "[health] checking embedding proxy: ${EMBED_URL}/health"
curl --fail --silent --show-error "${EMBED_URL}/health" | jq '.'

echo "[health] checking social server: ${SOCIAL_URL}/health"
curl --fail --silent --show-error "${SOCIAL_URL}/health" | jq '.'

echo "[health] checking alan public health: ${ALAN_URL}/health"
curl --fail --silent --show-error "${ALAN_URL}/health" | jq '.'

echo "[health] checking alan api health: ${ALAN_URL}/api/v1/health"
curl --fail --silent --show-error "${ALAN_URL}/api/v1/health" | jq '.'

echo "[health] all checks passed"
