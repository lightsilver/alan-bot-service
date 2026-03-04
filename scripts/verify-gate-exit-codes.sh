#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

MOCK_PORT="${MOCK_PORT:-18123}"
MOCK_HOST="${MOCK_HOST:-127.0.0.1}"
OUT_DIR="${OUT_DIR:-/tmp/eval-exit-code-check}"
LOG_DIR="${LOG_DIR:-/tmp}"

mkdir -p "${LOG_DIR}"
rm -rf "${OUT_DIR}"

mock_log="${LOG_DIR}/eval-exit-mock-${MOCK_PORT}.log"
node test-workspace/mock-llm-server.js \
  --host "${MOCK_HOST}" \
  --port "${MOCK_PORT}" >"${mock_log}" 2>&1 &
MOCK_PID=$!

cleanup() {
  kill "${MOCK_PID}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

sleep 1

run_case() {
  local name="$1"
  local expected="$2"
  shift 2
  local case_log="${LOG_DIR}/eval-gate-${name}.log"

  set +e
  ALAN_URL="http://${MOCK_HOST}:${MOCK_PORT}" \
  ST_URL="http://${MOCK_HOST}:${MOCK_PORT}" \
  ST_MODE="openai-chat-completions" \
  COMPANION_JUDGE_URL="http://${MOCK_HOST}:${MOCK_PORT}" \
  JUDGE_CONSENSUS=1 \
  OUTPUT_DIR="${OUT_DIR}" \
  FAIL_ON_GATE=1 \
  "$@" \
  bash scripts/eval-harness-smoke.sh >"${case_log}" 2>&1
  local code=$?
  set -e

  echo "[verify] ${name}: exit=${code}, expected=${expected}"
  if [[ "${code}" -ne "${expected}" ]]; then
    echo "[verify] ${name} mismatch. tail log:" >&2
    tail -n 40 "${case_log}" >&2 || true
    exit 1
  fi
}

run_case pass 0 env \
  PRIMARY_FELT_UNDERSTOOD_THRESHOLD=0 \
  PRIMARY_CONTINUE_CHAT_THRESHOLD=0 \
  PRIMARY_CHARACTER_THRESHOLD=0 \
  SECONDARY_MEMORY_THRESHOLD=0 \
  SECONDARY_PROACTIVE_THRESHOLD=-0.1 \
  SECONDARY_HESITATE_THRESHOLD=-0.1

run_case primary_fail 11 env \
  PRIMARY_FELT_UNDERSTOOD_THRESHOLD=0.1 \
  PRIMARY_CONTINUE_CHAT_THRESHOLD=0 \
  PRIMARY_CHARACTER_THRESHOLD=0 \
  SECONDARY_MEMORY_THRESHOLD=0 \
  SECONDARY_PROACTIVE_THRESHOLD=-0.1 \
  SECONDARY_HESITATE_THRESHOLD=-0.1

run_case secondary_fail 12 env \
  PRIMARY_FELT_UNDERSTOOD_THRESHOLD=0 \
  PRIMARY_CONTINUE_CHAT_THRESHOLD=0 \
  PRIMARY_CHARACTER_THRESHOLD=0 \
  SECONDARY_MEMORY_THRESHOLD=0.1 \
  SECONDARY_PROACTIVE_THRESHOLD=-0.1 \
  SECONDARY_HESITATE_THRESHOLD=-0.1

run_case both_fail 13 env \
  PRIMARY_FELT_UNDERSTOOD_THRESHOLD=0.1 \
  PRIMARY_CONTINUE_CHAT_THRESHOLD=0 \
  PRIMARY_CHARACTER_THRESHOLD=0 \
  SECONDARY_MEMORY_THRESHOLD=0.1 \
  SECONDARY_PROACTIVE_THRESHOLD=-0.1 \
  SECONDARY_HESITATE_THRESHOLD=-0.1

run_case strict_full_fail 14 env \
  GATE_MODE=strict \
  PRIMARY_FELT_UNDERSTOOD_THRESHOLD=0 \
  PRIMARY_CONTINUE_CHAT_THRESHOLD=0 \
  PRIMARY_CHARACTER_THRESHOLD=0 \
  SECONDARY_MEMORY_THRESHOLD=0 \
  SECONDARY_PROACTIVE_THRESHOLD=-0.1 \
  SECONDARY_HESITATE_THRESHOLD=-0.1

echo "[verify] all gate exit codes passed"
