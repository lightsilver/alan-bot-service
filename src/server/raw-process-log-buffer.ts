import { format } from 'node:util';

export type RawProcessLogScope = 'matched' | 'global';

export interface RawProcessLogEntry {
  id: number;
  timestamp: string;
  stream: 'stdout' | 'stderr';
  text: string;
  trace_id?: string;
  workspace_key?: string;
  user_id?: string;
  character_id?: string;
}

type QueryParams = {
  traceId?: string;
  workspaceKey?: string;
  userId?: string;
  characterId?: string;
  traceTimestamp?: string;
  windowMinutes?: number;
  limit?: number;
  cursor?: string;
  scope?: RawProcessLogScope;
};

const MAX_BUFFER_ENTRIES = 5000;
const DEFAULT_WINDOW_MINUTES = 30;
const pendingByStream: Record<'stdout' | 'stderr', string> = {
  stdout: '',
  stderr: '',
};

let installed = false;
let nextId = 1;
const entries: RawProcessLogEntry[] = [];

function extractIdentifier(
  text: string,
  patterns: RegExp[],
): string | undefined {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match?.[1]?.trim();
    if (value) return value;
  }
  return undefined;
}

function parseMetadata(text: string): Omit<
  RawProcessLogEntry,
  'id' | 'timestamp' | 'stream' | 'text'
> {
  return {
    trace_id: extractIdentifier(text, [
      /trace(?:_id)?[=:\s]+([a-z0-9-]{8,})/i,
      /"trace_id"\s*:\s*"([^"]+)"/i,
    ]),
    workspace_key: extractIdentifier(text, [
      /workspace(?:_key|Key)?[=:\s]+([^\s,]+)/i,
      /\bwk[=:\s]+([^\s,]+)/i,
      /"workspace_key"\s*:\s*"([^"]+)"/i,
    ]),
    user_id: extractIdentifier(text, [
      /user(?:_id|Id)?[=:\s]+([^\s,]+)/i,
      /"user_id"\s*:\s*"([^"]+)"/i,
    ]),
    character_id: extractIdentifier(text, [
      /character(?:_id|Id)?[=:\s]+([^\s,]+)/i,
      /\bchar[=:\s]+([^\s,]+)/i,
      /"character_id"\s*:\s*"([^"]+)"/i,
    ]),
  };
}

function pruneOldEntries() {
  const cutoff = Date.now() - DEFAULT_WINDOW_MINUTES * 60_000;
  while (
    entries.length > 0 &&
    (entries.length > MAX_BUFFER_ENTRIES ||
      new Date(entries[0]!.timestamp).getTime() < cutoff)
  ) {
    entries.shift();
  }
}

function appendLine(stream: 'stdout' | 'stderr', text: string) {
  const trimmed = text.replace(/\r?\n$/, '');
  if (!trimmed) return;

  entries.push({
    id: nextId++,
    timestamp: new Date().toISOString(),
    stream,
    text: trimmed,
    ...parseMetadata(trimmed),
  });
  pruneOldEntries();
}

function appendChunk(stream: 'stdout' | 'stderr', chunk: string) {
  pendingByStream[stream] += chunk;
  const parts = pendingByStream[stream].split(/\r?\n/);
  pendingByStream[stream] = parts.pop() ?? '';
  for (const line of parts) {
    appendLine(stream, line);
  }
}

function installStreamCapture(stream: 'stdout' | 'stderr') {
  const target = stream === 'stdout' ? process.stdout : process.stderr;
  const originalWrite = target.write.bind(target);
  target.write = ((chunk: unknown, ...rest: unknown[]) => {
    const text =
      typeof chunk === 'string'
        ? chunk
        : Buffer.isBuffer(chunk)
          ? chunk.toString('utf8')
          : String(chunk ?? '');
    appendChunk(stream, text);
    return originalWrite(chunk as never, ...(rest as []));
  }) as typeof target.write;
}

export function installRawProcessLogCapture() {
  if (installed) return;
  installed = true;
  installStreamCapture('stdout');
  installStreamCapture('stderr');
}

function matchesEntry(
  entry: RawProcessLogEntry,
  params: QueryParams,
  traceTime: number | null,
): boolean {
  const inTraceWindow =
    traceTime == null
      ? true
      : Math.abs(new Date(entry.timestamp).getTime() - traceTime) <=
        (params.windowMinutes ?? DEFAULT_WINDOW_MINUTES) * 60_000;

  const traceMatched =
    !!params.traceId &&
    (entry.trace_id === params.traceId || entry.text.includes(params.traceId));

  const identityMatched =
    inTraceWindow &&
    (!!params.workspaceKey
      ? entry.workspace_key === params.workspaceKey
      : false) &&
    (!!params.userId ? entry.user_id === params.userId : false) &&
    (!!params.characterId ? entry.character_id === params.characterId : false);

  if ((params.scope ?? 'matched') === 'matched') {
    return traceMatched || identityMatched;
  }

  return !traceMatched && !identityMatched;
}

export function queryRawProcessLogs(params: QueryParams): {
  items: RawProcessLogEntry[];
  nextCursor: string | null;
  hasMore: boolean;
} {
  const traceTime = params.traceTimestamp
    ? new Date(params.traceTimestamp).getTime()
    : null;
  const cutoff = Date.now() - (params.windowMinutes ?? DEFAULT_WINDOW_MINUTES) * 60_000;
  const cursorId =
    params.cursor && Number.isFinite(Number.parseInt(params.cursor, 10))
      ? Number.parseInt(params.cursor, 10)
      : null;
  const filtered = entries
    .filter((entry) => new Date(entry.timestamp).getTime() >= cutoff)
    .filter((entry) => (cursorId == null ? true : entry.id < cursorId))
    .filter((entry) => matchesEntry(entry, params, Number.isFinite(traceTime) ? traceTime : null))
    .sort((a, b) => b.id - a.id);

  const limit = Math.max(1, Math.min(params.limit ?? 100, 100));
  const page = filtered.slice(0, limit);
  const next = filtered[limit];
  return {
    items: page,
    nextCursor: next ? String(next.id) : null,
    hasMore: filtered.length > limit,
  };
}

export function appendSyntheticRawProcessLog(input: {
  stream: 'stdout' | 'stderr';
  text: string;
}) {
  appendLine(input.stream, input.text);
}

export function formatRawProcessLogLine(args: unknown[]): string {
  return format(...args);
}
