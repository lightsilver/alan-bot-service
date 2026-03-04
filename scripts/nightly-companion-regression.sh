#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

MOCK_HOST="${MOCK_HOST:-127.0.0.1}"
MOCK_PORT="${MOCK_PORT:-18127}"
WORK_DIR="${WORK_DIR:-/tmp/alan-nightly-companion}"
OUT_DIR="${OUT_DIR:-${ROOT_DIR}/test-reports/nightly-companion}"
BASELINE_SUMMARY="${BASELINE_SUMMARY:-}"

rm -rf "${WORK_DIR}"
mkdir -p "${WORK_DIR}" "${OUT_DIR}"

mock_log="${WORK_DIR}/mock.log"
node test-workspace/mock-llm-server.js \
  --host "${MOCK_HOST}" \
  --port "${MOCK_PORT}" >"${mock_log}" 2>&1 &
MOCK_PID=$!

cleanup() {
  kill "${MOCK_PID}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

sleep 1

CARD_INDEX_PATH="${WORK_DIR}/card-index.json"
cat > "${CARD_INDEX_PATH}" <<EOF
{
  "entries": [
    {
      "path": "/tmp/cards/nightly-a.json",
      "name": "NightlyA",
      "format": "json",
      "size": 1024,
      "nsfw": false,
      "detected_language": "zh",
      "token_estimate": 800,
      "tags": [],
      "has_lorebook": true,
      "wi_count": 8
    },
    {
      "path": "/tmp/cards/nightly-b.json",
      "name": "NightlyB",
      "format": "json",
      "size": 1024,
      "nsfw": false,
      "detected_language": "en",
      "token_estimate": 900,
      "tags": [],
      "has_lorebook": false,
      "wi_count": 0
    }
  ],
  "metadata": {
    "scan_date": "$(date -Iseconds)",
    "scan_path": "/tmp/cards",
    "total": 2,
    "by_language": {"zh": 1, "en": 1},
    "by_format": {"json": 2},
    "errors": 0
  }
}
EOF

BASE_DIR="${WORK_DIR}/baseline"
CANDIDATE_DIR="${WORK_DIR}/candidate"
NEXT_BASELINE_DIR="${OUT_DIR}/baseline-next"
mkdir -p "${BASE_DIR}" "${CANDIDATE_DIR}" "${NEXT_BASELINE_DIR}"

run_suite() {
  local out="$1"
  node --import tsx src/testing/cli/run-alan-st-suite.ts \
    --card-index "${CARD_INDEX_PATH}" \
    --alan-url "http://${MOCK_HOST}:${MOCK_PORT}" \
    --st-url "http://${MOCK_HOST}:${MOCK_PORT}" \
    --st-mode openai-chat-completions \
    --companion-judge-url "http://${MOCK_HOST}:${MOCK_PORT}" \
    --scenario-file docs/examples/eval-scenarios.example.json \
    --max-cards 2 \
    --seed 20260304 \
    --output "${out}" \
    --gate-mode core \
    --exit-on-gate-fail
}

run_suite "${CANDIDATE_DIR}"

CANDIDATE_SUMMARY="$(ls -1dt "${CANDIDATE_DIR}"/suite-* | head -n 1)/suite.summary.json"
CANDIDATE_SUITE_DIR="$(dirname "${CANDIDATE_SUMMARY}")"

if [[ -n "${BASELINE_SUMMARY}" && -f "${BASELINE_SUMMARY}" ]]; then
  BASE_SUMMARY="${BASELINE_SUMMARY}"
  BASELINE_SOURCE="external"
else
  run_suite "${BASE_DIR}"
  BASE_SUMMARY="$(ls -1dt "${BASE_DIR}"/suite-* | head -n 1)/suite.summary.json"
  BASELINE_SOURCE="generated"
fi

node --import tsx src/testing/cli/compare-suite-baseline.ts \
  --baseline "${BASE_SUMMARY}" \
  --candidate "${CANDIDATE_SUMMARY}" \
  --gate-mode core \
  --output "${OUT_DIR}" \
  --exit-on-regression

LATEST_COMPARE_DIR="$(ls -1dt "${OUT_DIR}"/suite-compare-* | head -n 1)"
echo "[nightly] compare_dir=${LATEST_COMPARE_DIR}"
REGRESSION_AXES="$(jq -r '.regression_axes | join(",")' "${LATEST_COMPARE_DIR}/suite.compare.json")"
echo "[nightly] regression_axes=${REGRESSION_AXES}"
echo "[nightly] baseline_source=${BASELINE_SOURCE}"
echo "[nightly] baseline_summary=${BASE_SUMMARY}"
cp "${CANDIDATE_SUMMARY}" "${NEXT_BASELINE_DIR}/suite.summary.json"
if [[ -f "${CANDIDATE_SUITE_DIR}/suite.manifest.json" ]]; then
  cp "${CANDIDATE_SUITE_DIR}/suite.manifest.json" "${NEXT_BASELINE_DIR}/suite.manifest.json"
fi
