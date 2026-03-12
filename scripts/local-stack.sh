#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
RUN_DIR="${ROOT_DIR}/.run/local-stack"
PID_DIR="${RUN_DIR}/pids"
LOG_DIR="${RUN_DIR}/logs"

mkdir -p "${PID_DIR}" "${LOG_DIR}"

usage() {
  cat <<'USAGE'
Usage:
  scripts/local-stack.sh start [--no-dashboard]
  scripts/local-stack.sh stop
  scripts/local-stack.sh restart [--no-dashboard]
  scripts/local-stack.sh status
  scripts/local-stack.sh logs [service]

Services:
  mock-llm   (port 18080)
  social     (port 8099)
  alan       (port 7088)
  dashboard  (port 3000)
USAGE
}

pid_file() {
  local name="$1"
  printf '%s/%s.pid' "${PID_DIR}" "${name}"
}

log_file() {
  local name="$1"
  printf '%s/%s.log' "${LOG_DIR}" "${name}"
}

is_running_pid() {
  local pid="$1"
  [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null
}

read_pid() {
  local name="$1"
  local file
  file="$(pid_file "${name}")"
  if [[ -f "${file}" ]]; then
    cat "${file}"
  fi
}

port_ready() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | grep -qE "[:.]${port}[[:space:]]"
    return
  fi
  if command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | grep -qE "[:.]${port}[[:space:]]"
    return
  fi
  return 1
}

service_ports() {
  local name="$1"
  case "${name}" in
    mock-llm) echo "18080" ;;
    social) echo "8099" ;;
    alan) echo "7088" ;;
    dashboard) echo "3000" ;;
    *) echo "" ;;
  esac
}

all_ports_ready() {
  local name="$1"
  local ports
  ports="$(service_ports "${name}")"
  [[ -n "${ports}" ]] || return 1

  local p
  for p in ${ports}; do
    if ! port_ready "${p}"; then
      return 1
    fi
  done
  return 0
}

wait_port() {
  local port="$1"
  local timeout_secs="${2:-25}"
  local i
  for ((i=1; i<=timeout_secs; i++)); do
    if port_ready "${port}"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

start_service() {
  local name="$1"
  local workdir="$2"
  local command="$3"
  local check_port="${4:-}"

  local pfile lfile pid
  pfile="$(pid_file "${name}")"
  lfile="$(log_file "${name}")"

  pid="$(read_pid "${name}" || true)"
  if is_running_pid "${pid}"; then
    echo "[skip] ${name} already running (pid=${pid})"
    return 0
  fi

  if all_ports_ready "${name}"; then
    echo "[skip] ${name} already running (detected by port)"
    return 0
  fi

  rm -f "${pfile}"
  (
    cd "${workdir}"
    nohup bash -lc "${command}" >"${lfile}" 2>&1 &
    echo $! >"${pfile}"
  )

  pid="$(read_pid "${name}" || true)"
  if ! is_running_pid "${pid}"; then
    echo "[fail] ${name} failed to start"
    echo "       log: ${lfile}"
    return 1
  fi

  if [[ -n "${check_port}" ]]; then
    if ! wait_port "${check_port}" 30; then
      echo "[fail] ${name} started but port ${check_port} not ready"
      echo "       log: ${lfile}"
      return 1
    fi
  fi

  echo "[ok] ${name} started (pid=${pid})"
}

stop_service() {
  local name="$1"
  local pfile pid
  pfile="$(pid_file "${name}")"
  pid="$(read_pid "${name}" || true)"

  if ! is_running_pid "${pid}"; then
    rm -f "${pfile}"
    echo "[skip] ${name} not running"
    return 0
  fi

  kill "${pid}" 2>/dev/null || true
  sleep 1
  if is_running_pid "${pid}"; then
    kill -TERM "${pid}" 2>/dev/null || true
    sleep 1
  fi
  if is_running_pid "${pid}"; then
    kill -KILL "${pid}" 2>/dev/null || true
  fi

  rm -f "${pfile}"
  echo "[ok] ${name} stopped"
}

show_status_one() {
  local name="$1"
  local pid port_line
  pid="$(read_pid "${name}" || true)"
  if is_running_pid "${pid}"; then
    printf '%-10s running  pid=%s\n' "${name}" "${pid}"
  elif all_ports_ready "${name}"; then
    printf '%-10s running  pid=%s\n' "${name}" "(external)"
  else
    printf '%-10s stopped\n' "${name}"
  fi

  if command -v ss >/dev/null 2>&1; then
    case "${name}" in
      mock-llm)
        port_line="$(ss -ltn 2>/dev/null | grep -E ':18080\\b' || true)"
        ;;
      social)
        port_line="$(ss -ltn 2>/dev/null | grep -E ':8099\\b' || true)"
        ;;
      alan)
        port_line="$(ss -ltn 2>/dev/null | grep -E ':7088\\b' || true)"
        ;;
      dashboard)
        port_line="$(ss -ltn 2>/dev/null | grep -E ':3000\\b' || true)"
        ;;
      *)
        port_line=''
        ;;
    esac
  elif command -v netstat >/dev/null 2>&1; then
    case "${name}" in
      mock-llm)
        port_line="$(netstat -ltn 2>/dev/null | grep -E '[:.]18080[[:space:]]' || true)"
        ;;
      social)
        port_line="$(netstat -ltn 2>/dev/null | grep -E '[:.]8099[[:space:]]' || true)"
        ;;
      alan)
        port_line="$(netstat -ltn 2>/dev/null | grep -E '[:.]7088[[:space:]]' || true)"
        ;;
      dashboard)
        port_line="$(netstat -ltn 2>/dev/null | grep -E '[:.]3000[[:space:]]' || true)"
        ;;
      *)
        port_line=''
        ;;
    esac
  else
    port_line=''
  fi

  if [[ -n "${port_line}" ]]; then
    echo "  ${port_line}" | sed 's/^  */  /'
  fi
}

start_all() {
  local with_dashboard="1"
  if [[ "${1:-}" == "--no-dashboard" ]]; then
    with_dashboard="0"
  fi

  start_service "mock-llm" "${ROOT_DIR}" "node test-workspace/mock-llm-server.js" "18080"
  start_service "social" "${ROOT_DIR}" "node --import tsx src/social/main.ts" "8099"
  start_service "alan" "${ROOT_DIR}" "ALAN_WORKSPACE_ROOT='${ROOT_DIR}/test-workspace/manual-run' ALAN_EVENT_BUS_URL='http://127.0.0.1:8099' ALAN_SERVICE_KEY='dev-local-key' node --import tsx src/server/index.ts" "7088"

  if [[ "${with_dashboard}" == "1" ]]; then
    start_service "dashboard" "${ROOT_DIR}/dashboard" "ALAN_API_BASE_URL='http://127.0.0.1:7088' ALAN_API_SERVICE_KEY='dev-local-key' npm run dev" "3000"
  else
    echo "[skip] dashboard disabled by --no-dashboard"
  fi

  echo
  echo "Stack started."
  echo "Dashboard: http://127.0.0.1:3000"
  echo "Alan API : http://127.0.0.1:7088"
  echo "Alan Key : dev-local-key"
}

stop_all() {
  stop_service "dashboard"
  stop_service "alan"
  stop_service "social"
  stop_service "mock-llm"
}

logs_all() {
  local target="${1:-all}"
  if [[ "${target}" == "all" ]]; then
    tail -n 80 \
      "$(log_file mock-llm)" \
      "$(log_file social)" \
      "$(log_file alan)" \
      "$(log_file dashboard)"
    return 0
  fi
  tail -n 120 "$(log_file "${target}")"
}

status_all() {
  show_status_one "mock-llm"
  show_status_one "social"
  show_status_one "alan"
  show_status_one "dashboard"
}

main() {
  local cmd="${1:-}"
  case "${cmd}" in
    start)
      start_all "${2:-}"
      ;;
    stop)
      stop_all
      ;;
    restart)
      stop_all
      start_all "${2:-}"
      ;;
    status)
      status_all
      ;;
    logs)
      logs_all "${2:-all}"
      ;;
    -h|--help|help|'')
      usage
      ;;
    *)
      echo "Unknown command: ${cmd}" >&2
      usage
      exit 1
      ;;
  esac
}

main "$@"
