export interface DebugTraceLogEntry {
  timestamp: string;
  level: string;
  trace_id: string;
  stage: string;
  message: string;
  data?: Record<string, unknown>;
}

const MAX_TRACE_LOG_ENTRIES = 4000;
const traceLogBuffer: DebugTraceLogEntry[] = [];

function trimBuffer() {
  if (traceLogBuffer.length <= MAX_TRACE_LOG_ENTRIES) return;
  traceLogBuffer.splice(0, traceLogBuffer.length - MAX_TRACE_LOG_ENTRIES);
}

export function pushDebugTraceLog(entry: DebugTraceLogEntry): void {
  traceLogBuffer.push(entry);
  trimBuffer();
}

export function listDebugTraceLogs(traceId: string): DebugTraceLogEntry[] {
  return traceLogBuffer.filter((entry) => entry.trace_id === traceId);
}
