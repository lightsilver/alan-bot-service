/**
 * Typed API client — all calls go through Next.js rewrites (no CORS issues).
 */

import type {
  ModelRegistry, ModelEntry,
  CardManifestEntry, CardDetail,
  PresetManifestEntry, WorldbookManifestEntry,
  ChatMessage, SessionInfo,
  DebugState,
  TriggerType,
  CoordinatorMetric,
  SimulateResponse,
  DebugTraceRecord,
  WIExplainResponse,
  FaultInjectionState,
  FaultInjectionUpdateResponse,
  FaultPresetListResponse,
  FaultPresetApplyResponse,
  DebugExportBundle,
  ProbeResult,
  ParseResult,
  ApiFormat,
  ProactiveStatus,
  ProactiveMessage,
  ReplyTestMode,
  ReplyTestModeState,
  GoalConfig,
  GoalConfigValidationResult,
  GoalRuntimeState,
  MemoryCommitment,
  MemoryExtractionProfile,
  CustomEmotionConfigResponse,
  CustomEmotionConfigItem,
} from './types';

const BASE = '';  // Same-origin via rewrites

const CLIENT_ID_KEY = 'alan_debug_client_id';

function getClientId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const generated = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `cid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return null;
  }
}

function withClientHeaders(init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers);
  const clientId = getClientId();
  if (clientId) {
    headers.set('x-alan-client-id', clientId);
  }
  return {
    ...init,
    headers,
  };
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, withClientHeaders(init));
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status}: ${body}`);
  }
  return res.json();
}

type V1Envelope<T> = {
  ok: boolean;
  data: T;
  error?: { message?: string };
};

async function v1<T>(url: string, init?: RequestInit): Promise<T> {
  const payload = await json<V1Envelope<T>>(url, init);
  if (!payload.ok) {
    throw new Error(payload.error?.message ?? 'v1 request failed');
  }
  return payload.data;
}

// ── Models ──

export async function getModels(): Promise<ModelRegistry> {
  return v1('/api/v1/models');
}

export async function parseConfig(text: string): Promise<ParseResult> {
  return v1('/api/v1/models/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
}

export async function probeProvider(data: {
  base_url: string; api_key?: string;
}): Promise<ProbeResult> {
  return v1('/api/v1/models/probe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function addModel(data: {
  label: string; base_url: string; api_key?: string; model_id: string; role: 's1' | 's2'; api_format?: ApiFormat;
}): Promise<{ status: string; model: ModelEntry }> {
  return v1('/api/v1/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function setActiveModel(role: 's1' | 's2', id: string): Promise<void> {
  await v1('/api/v1/models/active', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, id }),
  });
}

export async function deleteModel(id: string): Promise<void> {
  await v1(`/api/v1/models/${id}`, { method: 'DELETE' });
}

// ── Cards ──

export async function getCards(): Promise<{ cards: CardManifestEntry[] }> {
  return v1('/api/v1/cards');
}

export async function getCardDetail(id: string): Promise<CardDetail> {
  return v1(`/api/v1/cards/${id}`);
}

export async function uploadCard(file: File): Promise<unknown> {
  const fd = new FormData();
  fd.append('card', file);
  return v1('/api/v1/cards/upload', { method: 'POST', body: fd });
}

export async function activateCard(id: string): Promise<void> {
  await v1(`/api/v1/cards/${id}/activate`, { method: 'POST' });
}

// ── Presets ──

export async function getPresets(): Promise<{ presets: PresetManifestEntry[] }> {
  return v1('/api/v1/presets');
}

export async function uploadPreset(file: File): Promise<unknown> {
  const fd = new FormData();
  fd.append('preset', file);
  return v1('/api/v1/presets/upload', { method: 'POST', body: fd });
}

export async function activatePreset(id: string): Promise<void> {
  await v1(`/api/v1/presets/${id}/activate`, { method: 'POST' });
}

export async function enablePreset(id: string): Promise<void> {
  await v1(`/api/v1/presets/${id}/enable`, { method: 'POST' });
}

export async function disablePreset(id: string): Promise<void> {
  await v1(`/api/v1/presets/${id}/disable`, { method: 'POST' });
}

// ── Worldbooks ──

export async function getWorldbooks(): Promise<{ worldbooks: WorldbookManifestEntry[] }> {
  return v1('/api/v1/worldbooks');
}

export async function uploadWorldbook(file: File): Promise<unknown> {
  const fd = new FormData();
  fd.append('worldbook', file);
  return v1('/api/v1/worldbooks/upload', { method: 'POST', body: fd });
}

export async function activateWorldbook(id: string): Promise<void> {
  await v1(`/api/v1/worldbooks/${id}/activate`, { method: 'POST' });
}

export async function enableWorldbook(id: string): Promise<void> {
  await v1(`/api/v1/worldbooks/${id}/enable`, { method: 'POST' });
}

export async function disableWorldbook(id: string): Promise<void> {
  await v1(`/api/v1/worldbooks/${id}/disable`, { method: 'POST' });
}

// ── Custom Emotions ──

export async function getCustomEmotions(): Promise<CustomEmotionConfigResponse> {
  return v1('/api/v1/custom-emotions');
}

export async function updateCustomEmotions(data: {
  custom_emotions: Record<string, CustomEmotionConfigItem>;
  profile_gains?: Record<string, number>;
}): Promise<{ status: string; updated: number }> {
  return v1('/api/v1/custom-emotions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

// ── Chat ──

export async function getChatHistory(sessionId?: string, limit = 50): Promise<{ messages: ChatMessage[] }> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (sessionId) params.set('session_id', sessionId);
  return v1(`/api/v1/chat/history?${params}`);
}

export async function getChatSessions(limit = 20): Promise<{ sessions: SessionInfo[] }> {
  return v1(`/api/v1/chat/sessions?limit=${limit}`);
}

// ── Companion ──

export async function getProactiveStatus(): Promise<ProactiveStatus> {
  return v1('/api/v1/proactive/status');
}

export async function getProactiveMessages(data?: {
  unread?: boolean;
  limit?: number;
}): Promise<{ messages: ProactiveMessage[]; total: number }> {
  const params = new URLSearchParams();
  if (typeof data?.unread === 'boolean') {
    params.set('unread', data.unread ? 'true' : 'false');
  }
  if (typeof data?.limit === 'number') {
    params.set('limit', String(data.limit));
  }
  const suffix = params.toString();
  return v1(`/api/v1/proactive/messages${suffix ? `?${suffix}` : ''}`);
}

export async function markProactiveMessageRead(id: string): Promise<void> {
  await v1(`/api/v1/proactive/messages/${id}/read`, { method: 'POST' });
}

export async function muteProactiveMessage(id: string): Promise<void> {
  await v1(`/api/v1/proactive/messages/${id}/mute`, { method: 'POST' });
}

export async function getReplyTestMode(): Promise<ReplyTestModeState> {
  return v1('/api/v1/testing/reply-mode');
}

export async function setReplyTestMode(data: {
  mode: ReplyTestMode;
  canned_text?: string;
}): Promise<ReplyTestModeState> {
  return v1('/api/v1/testing/reply-mode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function getGoalState(data?: {
  user_id?: string;
}): Promise<GoalRuntimeState> {
  const params = new URLSearchParams();
  if (data?.user_id) {
    params.set('user_id', data.user_id);
  }
  const suffix = params.toString();
  return v1(`/api/v1/goals/state${suffix ? `?${suffix}` : ''}`);
}

export async function setGoalMission(data: {
  user_id?: string;
  primary_goal_id: string;
  secondary_goal_id?: string;
}): Promise<GoalRuntimeState> {
  return v1('/api/v1/goals/mission', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function clearGoalMission(data?: {
  user_id?: string;
}): Promise<GoalRuntimeState> {
  return v1('/api/v1/goals/mission/clear', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
  });
}

export async function getGoalConfig(): Promise<{
  path: string;
  file_exists: boolean;
  config: GoalConfig;
}> {
  return v1('/api/v1/goals/config');
}

export async function updateGoalConfig(data: {
  config: GoalConfig;
}): Promise<{
  path: string;
  file_exists: boolean;
  config: GoalConfig;
}> {
  return v1('/api/v1/goals/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function validateGoalConfig(data: {
  config: GoalConfig;
}): Promise<GoalConfigValidationResult> {
  return v1('/api/v1/goals/config/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function getMemoryCommitments(data?: {
  status?: 'open' | 'done' | 'cancelled' | 'all';
  limit?: number;
}): Promise<{ commitments: MemoryCommitment[]; total: number }> {
  const params = new URLSearchParams();
  if (data?.status) params.set('status', data.status);
  if (typeof data?.limit === 'number') params.set('limit', String(data.limit));
  const suffix = params.toString();
  return v1(`/api/v1/memory/commitments${suffix ? `?${suffix}` : ''}`);
}

export async function setMemoryCommitmentStatus(
  id: number,
  status: 'open' | 'done' | 'cancelled',
): Promise<{ commitment: MemoryCommitment | null }> {
  return v1(`/api/v1/memory/commitments/${id}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function getMemoryExtractionInfo(): Promise<{
  path: string;
  file_exists: boolean;
  profile: MemoryExtractionProfile;
}> {
  return v1('/api/v1/admin/memory-extraction');
}

export async function reloadMemoryExtractionProfile(): Promise<{
  path: string;
  file_exists: boolean;
  loaded: boolean;
  source: 'file' | 'default' | 'cached';
  profile: MemoryExtractionProfile;
  message: string;
}> {
  return v1('/api/v1/admin/memory-extraction/reload', {
    method: 'POST',
  });
}

// ── Debug ──

export async function getDebugState(): Promise<DebugState> {
  return v1('/api/v1/state');
}

export async function getRecentMetrics(last = 20): Promise<{ metrics: CoordinatorMetric[]; count: number }> {
  return v1(`/api/v1/metrics?last=${last}`);
}

export async function simulateRun(data: {
  trigger: TriggerType;
  content: string;
  timestamp?: string;
}): Promise<SimulateResponse> {
  return v1('/api/v1/debug/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function getRecentTraces(last = 20): Promise<{ traces: DebugTraceRecord[]; count: number }> {
  return v1(`/api/v1/debug/traces?last=${last}`);
}

export async function getTraceById(traceId: string): Promise<DebugTraceRecord> {
  return v1(`/api/v1/debug/traces/${traceId}`);
}

export async function explainWI(data: {
  content: string;
  timestamp?: string;
  top_k?: number;
  include_disabled?: boolean;
}): Promise<WIExplainResponse> {
  return v1('/api/v1/debug/wi/explain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function getFaults(): Promise<FaultInjectionState> {
  return v1('/api/v1/debug/faults');
}

export async function setFaults(data: {
  reset?: boolean;
  enabled?: boolean;
  force_s1_degraded?: boolean;
  force_s2_degraded?: boolean;
  disable_wi?: boolean;
  extra_latency_ms?: number;
  force_decision?: 'reply' | 'hesitate' | 'suppress' | null;
  force_reply_text?: string | null;
}): Promise<FaultInjectionUpdateResponse> {
  return v1('/api/v1/debug/faults', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

export async function getFaultPresets(): Promise<FaultPresetListResponse> {
  return v1('/api/v1/debug/faults/presets');
}

export async function applyFaultPreset(id: string): Promise<FaultPresetApplyResponse> {
  return v1(`/api/v1/debug/faults/presets/${id}`, {
    method: 'POST',
  });
}

export async function exportDebugBundle(params?: {
  metrics_last?: number;
  traces_last?: number;
  sessions_limit?: number;
  messages_limit?: number;
}): Promise<DebugExportBundle> {
  const search = new URLSearchParams();
  if (params?.metrics_last) search.set('metrics_last', String(params.metrics_last));
  if (params?.traces_last) search.set('traces_last', String(params.traces_last));
  if (params?.sessions_limit) search.set('sessions_limit', String(params.sessions_limit));
  if (params?.messages_limit) search.set('messages_limit', String(params.messages_limit));
  const suffix = search.toString();
  return v1(`/api/v1/debug/export${suffix ? `?${suffix}` : ''}`);
}

// ── Streaming Chat (Alan v1 SSE) ──

export async function* streamChat(message: string): AsyncGenerator<string> {
  const res = await fetch('/api/v1/chat/messages/stream', withClientHeaders({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
    }),
  }));

  if (!res.ok || !res.body) {
    const raw = await res.text().catch(() => '');
    let serverMessage = '';
    try {
      const payload = JSON.parse(raw) as {
        error?: { message?: string };
      };
      serverMessage = payload.error?.message ?? '';
    } catch {
      serverMessage = raw.slice(0, 200);
    }

    // Fallback: if stream endpoint fails, try non-stream endpoint once.
    try {
      const fallback = await v1<{
        trace_id: string;
        decision: string;
        reply: string;
      }>('/api/v1/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      if (fallback.reply) {
        yield fallback.reply;
        return;
      }
    } catch {
      // continue to throw original stream error
    }

    throw new Error(
      `Chat failed: ${res.status}${serverMessage ? ` - ${serverMessage}` : ''}`,
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let hasDelta = false;

  const parseEvent = (rawEvent: string): {
    eventType: string;
    data: string;
  } => {
    let eventType = '';
    const dataLines: string[] = [];

    for (const line of rawEvent.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    return {
      eventType,
      data: dataLines.join('\n'),
    };
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop() ?? '';

    for (const rawEvent of events) {
      const { eventType, data } = parseEvent(rawEvent);

      if (!data) continue;

      try {
        const event = JSON.parse(data);
        if (eventType === 'delta' && event.type === 'delta' && typeof event.text === 'string') {
          hasDelta = true;
          yield event.text;
        }
        if (eventType === 'error') {
          throw new Error(event.message ?? 'Streaming failed');
        }
        if (eventType === 'done') {
          if (
            !hasDelta &&
            typeof event.reply === 'string' &&
            event.reply.length > 0
          ) {
            yield event.reply;
          }
          return;
        }
      } catch (err) {
        if (eventType === 'error' && err instanceof Error) {
          throw err;
        }
      }
    }
  }

  if (buffer.trim().length > 0) {
    const { eventType, data } = parseEvent(buffer);
    if (data) {
      try {
        const event = JSON.parse(data) as { reply?: string; type?: string };
        if (
          eventType === 'done' &&
          !hasDelta &&
          typeof event.reply === 'string' &&
          event.reply.length > 0
        ) {
          yield event.reply;
        }
      } catch {
        // ignore incomplete trailing chunk
      }
    }
  }
}
