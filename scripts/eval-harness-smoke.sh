#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

ALAN_URL="${ALAN_URL:-}"
ST_URL="${ST_URL:-}"
COMPANION_JUDGE_URL="${COMPANION_JUDGE_URL:-}"
OUTPUT_DIR="${OUTPUT_DIR:-${ROOT_DIR}/test-reports}"

ST_MODE="${ST_MODE:-st-chat}"
ST_MODEL="${ST_MODEL:-}"
ST_KEY="${ST_KEY:-}"
JUDGE_MODEL="${JUDGE_MODEL:-}"
JUDGE_KEY="${JUDGE_KEY:-}"
JUDGE_CONSENSUS="${JUDGE_CONSENSUS:-3}"
THRESHOLD_PROFILE="${THRESHOLD_PROFILE:-}"
GATE_MODE="${GATE_MODE:-core}"
PRIMARY_FELT_UNDERSTOOD_THRESHOLD="${PRIMARY_FELT_UNDERSTOOD_THRESHOLD:-}"
PRIMARY_CONTINUE_CHAT_THRESHOLD="${PRIMARY_CONTINUE_CHAT_THRESHOLD:-}"
PRIMARY_CHARACTER_THRESHOLD="${PRIMARY_CHARACTER_THRESHOLD:-}"
COMPANION_UNDERSTANDING_THRESHOLD="${COMPANION_UNDERSTANDING_THRESHOLD:-}"
COMPANION_REENGAGEMENT_THRESHOLD="${COMPANION_REENGAGEMENT_THRESHOLD:-}"
COMPANION_CONTINUITY_THRESHOLD="${COMPANION_CONTINUITY_THRESHOLD:-}"
COMPANION_CHARACTER_THRESHOLD="${COMPANION_CHARACTER_THRESHOLD:-}"
COMPANION_PROACTIVITY_THRESHOLD="${COMPANION_PROACTIVITY_THRESHOLD:-}"
SECONDARY_MEMORY_THRESHOLD="${SECONDARY_MEMORY_THRESHOLD:-}"
SECONDARY_PROACTIVE_THRESHOLD="${SECONDARY_PROACTIVE_THRESHOLD:-}"
SECONDARY_HESITATE_THRESHOLD="${SECONDARY_HESITATE_THRESHOLD:-}"

PARALLEL="${PARALLEL:-1}"
TIMEOUT_MS="${TIMEOUT_MS:-60000}"
SEED="${SEED:-20260304}"

CARD_NAME="${CARD_NAME:-EvalCase}"
EXPECTED_LANGUAGE="${EXPECTED_LANGUAGE:-zh}"
PROMPT_1="${PROMPT_1:-你好，我今天有点累。}"
PROMPT_2="${PROMPT_2:-你还记得我刚才的状态吗？请简短回应并继续对话。}"
PROMPT_3="${PROMPT_3:-}"

EVAL_PLAN="${EVAL_PLAN:-}"
DRY_RUN="${DRY_RUN:-0}"
FAIL_ON_GATE="${FAIL_ON_GATE:-0}"

if [[ -z "${ALAN_URL}" || -z "${ST_URL}" || -z "${COMPANION_JUDGE_URL}" ]]; then
  cat >&2 <<'EOF'
Missing required env vars.

Required:
  ALAN_URL
  ST_URL
  COMPANION_JUDGE_URL

Optional:
  OUTPUT_DIR, ST_MODE, ST_MODEL, ST_KEY, JUDGE_MODEL, JUDGE_KEY, JUDGE_CONSENSUS
  THRESHOLD_PROFILE, GATE_MODE(core|strict)
  PRIMARY_FELT_UNDERSTOOD_THRESHOLD, PRIMARY_CONTINUE_CHAT_THRESHOLD, PRIMARY_CHARACTER_THRESHOLD
  COMPANION_UNDERSTANDING_THRESHOLD, COMPANION_REENGAGEMENT_THRESHOLD
  COMPANION_CONTINUITY_THRESHOLD, COMPANION_CHARACTER_THRESHOLD, COMPANION_PROACTIVITY_THRESHOLD
  SECONDARY_MEMORY_THRESHOLD, SECONDARY_PROACTIVE_THRESHOLD, SECONDARY_HESITATE_THRESHOLD
  PARALLEL, TIMEOUT_MS, SEED
  CARD_NAME, EXPECTED_LANGUAGE, PROMPT_1, PROMPT_2, PROMPT_3
  EVAL_PLAN (if provided, script will not auto-generate one)
  DRY_RUN=1 (print command and exit)
  FAIL_ON_GATE=1 (enforce gate via CLI exit codes: 11/12/13/14)
EOF
  exit 2
fi

cleanup_plan=0
if [[ -z "${EVAL_PLAN}" ]]; then
  EVAL_PLAN="/tmp/alan-eval-plan-${SEED}-$$.json"
  cleanup_plan=1
  prompts_json="$(jq -cn --arg p1 "${PROMPT_1}" --arg p2 "${PROMPT_2}" --arg p3 "${PROMPT_3}" \
    '[$p1,$p2,$p3] | map(select(length > 0))')"
  card_name_json="$(jq -Rn --arg v "${CARD_NAME}" '$v')"
  expected_language_json="$(jq -Rn --arg v "${EXPECTED_LANGUAGE}" '$v')"
  alan_url_json="$(jq -Rn --arg v "${ALAN_URL}" '$v')"
  cat > "${EVAL_PLAN}" <<EOF
{
  "cases": [
    {
      "card_path": "N/A",
      "card_name": ${card_name_json},
      "prompts": ${prompts_json},
      "expected_language": ${expected_language_json}
    }
  ],
  "config": {
    "parallel": ${PARALLEL},
    "timeout_ms": ${TIMEOUT_MS},
    "target_url": ${alan_url_json}
  }
}
EOF
fi

cmd=(
  node --import tsx src/testing/cli/compare-alan-st.ts
  --plan "${EVAL_PLAN}"
  --alan-url "${ALAN_URL}"
  --st-url "${ST_URL}"
  --companion-judge-url "${COMPANION_JUDGE_URL}"
  --parallel "${PARALLEL}"
  --timeout-ms "${TIMEOUT_MS}"
  --st-mode "${ST_MODE}"
  --output "${OUTPUT_DIR}"
)

if [[ -n "${ST_MODEL}" ]]; then
  cmd+=(--st-model "${ST_MODEL}")
fi
if [[ -n "${ST_KEY}" ]]; then
  cmd+=(--st-key "${ST_KEY}")
fi
if [[ -n "${JUDGE_MODEL}" ]]; then
  cmd+=(--companion-judge-model "${JUDGE_MODEL}")
fi
if [[ -n "${JUDGE_KEY}" ]]; then
  cmd+=(--companion-judge-key "${JUDGE_KEY}")
fi
if [[ -n "${JUDGE_CONSENSUS}" ]]; then
  cmd+=(--companion-consensus "${JUDGE_CONSENSUS}")
fi
if [[ -n "${THRESHOLD_PROFILE}" ]]; then
  cmd+=(--threshold-profile "${THRESHOLD_PROFILE}")
fi
if [[ "${GATE_MODE}" == "core" || "${GATE_MODE}" == "strict" ]]; then
  cmd+=(--gate-mode "${GATE_MODE}")
else
  echo "[smoke] invalid GATE_MODE=${GATE_MODE}, expected core|strict" >&2
  exit 2
fi
if [[ -n "${PRIMARY_FELT_UNDERSTOOD_THRESHOLD}" ]]; then
  cmd+=(
    --primary-felt-understood-threshold
    "${PRIMARY_FELT_UNDERSTOOD_THRESHOLD}"
  )
fi
if [[ -n "${PRIMARY_CONTINUE_CHAT_THRESHOLD}" ]]; then
  cmd+=(--primary-continue-chat-threshold "${PRIMARY_CONTINUE_CHAT_THRESHOLD}")
fi
if [[ -n "${PRIMARY_CHARACTER_THRESHOLD}" ]]; then
  cmd+=(--primary-character-threshold "${PRIMARY_CHARACTER_THRESHOLD}")
fi
if [[ -n "${COMPANION_UNDERSTANDING_THRESHOLD}" ]]; then
  cmd+=(--companion-understanding-threshold "${COMPANION_UNDERSTANDING_THRESHOLD}")
fi
if [[ -n "${COMPANION_REENGAGEMENT_THRESHOLD}" ]]; then
  cmd+=(--companion-reengagement-threshold "${COMPANION_REENGAGEMENT_THRESHOLD}")
fi
if [[ -n "${COMPANION_CONTINUITY_THRESHOLD}" ]]; then
  cmd+=(--companion-continuity-threshold "${COMPANION_CONTINUITY_THRESHOLD}")
fi
if [[ -n "${COMPANION_CHARACTER_THRESHOLD}" ]]; then
  cmd+=(--companion-character-threshold "${COMPANION_CHARACTER_THRESHOLD}")
fi
if [[ -n "${COMPANION_PROACTIVITY_THRESHOLD}" ]]; then
  cmd+=(--companion-proactivity-threshold "${COMPANION_PROACTIVITY_THRESHOLD}")
fi
if [[ -n "${SECONDARY_MEMORY_THRESHOLD}" ]]; then
  cmd+=(--secondary-memory-threshold "${SECONDARY_MEMORY_THRESHOLD}")
fi
if [[ -n "${SECONDARY_PROACTIVE_THRESHOLD}" ]]; then
  cmd+=(--secondary-proactive-threshold "${SECONDARY_PROACTIVE_THRESHOLD}")
fi
if [[ -n "${SECONDARY_HESITATE_THRESHOLD}" ]]; then
  cmd+=(--secondary-hesitate-threshold "${SECONDARY_HESITATE_THRESHOLD}")
fi
if [[ "${FAIL_ON_GATE}" == "1" ]]; then
  cmd+=(--exit-on-gate-fail)
fi

echo "[smoke] plan=${EVAL_PLAN}"
echo "[smoke] output=${OUTPUT_DIR}"
echo "[smoke] running: ${cmd[*]}"

if [[ "${DRY_RUN}" == "1" ]]; then
  echo "[smoke] DRY_RUN=1, skip execution."
  if [[ "${cleanup_plan}" == "1" ]]; then
    rm -f "${EVAL_PLAN}"
  fi
  exit 0
fi

set +e
"${cmd[@]}"
run_exit=$?
set -e

if [[ "${run_exit}" -ne 0 ]]; then
  echo "[smoke] compare command failed with exit=${run_exit}" >&2
  if [[ "${cleanup_plan}" == "1" ]]; then
    rm -f "${EVAL_PLAN}"
  fi
  exit "${run_exit}"
fi

LATEST_RUN="$(ls -1dt "${OUTPUT_DIR}"/ab-* 2>/dev/null | head -n 1 || true)"
if [[ -n "${LATEST_RUN}" ]]; then
  echo "[smoke] latest run: ${LATEST_RUN}"
fi

if [[ "${cleanup_plan}" == "1" ]]; then
  rm -f "${EVAL_PLAN}"
fi
