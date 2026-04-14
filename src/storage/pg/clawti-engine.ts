/**
 * AlanBotEngine — Lightweight multi-tenant PG product adapter for soulvai2/clawti.
 *
 * Follows the SoulvaiEngine pattern but reads from the configured PG schema:
 * - Card data from `clawti.alan_profile` (JSONB card_data)
 * - Chat history from `clawti.vibe_message` via joins
 * - Emotion from `clawti.alan_emotion`
 * - WI entries from `clawti.alan_wi_entry`
 * - Structured memory from `clawti.alan_memory_*` tables
 *
 * Workspace locking via pg_advisory_lock(hashtext(workspace_key)).
 * Temp workspace dirs cleaned up after each run.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import type {
  AlanConfig,
  MonetizationEventSubtype,
  SocialNotificationDeliveryScope,
  SocialNotificationVisibility,
  SystemEventSubtype,
} from '../../types/actions.js';
import type {
  CoordinatorEvent,
  ActionList,
  PipelineRunHooks,
} from '../../coordinator/types.js';
import {
  buildBehaviorRuntimePromptContext,
  buildFullPathContextSnapshot,
} from '../../coordinator/full-path-context.js';
import type { EmotionSnapshot } from '../../types/index.js';
import {
  resolveDebugCapabilityLevel,
  resolveDebugRunKind,
  type FullPathEvidenceSnapshot,
} from '../../types/debug.js';
import { buildFieldAuditReport, formatFieldAuditLogLines } from '../../server/field-audit.js';
import { Pipeline } from '../../coordinator/pipeline.js';
import { makeEmotionState } from '../../emotion/calculator.js';
import { DEFAULT_FAULTS } from '../../storage/faults.js';
import type { FaultInjectionState } from '../../storage/faults.js';
import { buildEmotionBaseline } from '../../card-import/index.js';
import { ClawtiChatHistoryPgStoreAsync } from './clawti-chat-history-pg.js';
import type { ChatMessage } from './clawti-chat-history-pg.js';
import { ClawtiEmotionStatePgStoreAsync } from './clawti-emotion-pg.js';
import { ClawtiWIStorePgSync } from './clawti-wi-pg.js';
import { ClawtiStructuredMemoryPgStore } from './clawti-memory-pg.js';
import {
  loadClawtiWorkspaceProfile,
  prepareClawtiCardData,
  type PreparedClawtiWorkspaceProfile,
} from './clawti-card-data-pg.js';
import { clawtiQuery, getClawtiPool } from './clawti-pool.js';
import type { Action } from '../../types/actions.js';
import type { CommitmentMemory, StructuredMemorySnapshot } from '../../memory/types.js';
import { ActionDispatcher } from '../../action/dispatcher.js';
import { DeliveryAdapter } from '../../action/adapters/delivery.js';
import type { DeliveryPayload } from '../../action/adapters/delivery.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { DomainProfile } from '../../behavior/state/types.js';
import type { RuntimeStateIdentity } from '../../behavior/state/store.js';
import { bootstrapRuntimeStateFromPackage } from '../../behavior/state/bootstrap-from-package.js';
import { resolveWorkspaceBackedControlPlaneArtifacts } from '../../behavior/runtime/workspace-backed-store.js';
import {
  runBehaviorPublicLifeBridge as runBehaviorPublicLifeBridgeImpl,
  type BehaviorPublicLifeBridgeInput,
} from '../../server/behavior-public-life-bridge.js';
import { buildPlazaReadModelFromStore } from '../../public-life/plaza-read-from-store.js';
import { buildPublicPresenceSummaryFromStore } from '../../public-profile/presence-summary.js';
import { attachLatestAnchorToPublicShadow } from '../../public-profile/shadow-summary.js';
import { generatePublicProfile } from '../../public-profile/generator.js';
import type { PublicProfile } from '../../public-profile/types.js';
import { resolvePublicProfileBootstrapSource } from '../../public-profile/source.js';
import { createPgBackedRuntimeStateStore } from './behavior-state-pg.js';
import { createPgPublicLifeStore } from './public-life-pg-store.js';
import { buildControlPlaneDebugSummaryFromBootstrap } from '../../control-plane/debug.js';
import { buildControlPlaneArtifactBundle, materializePackageForBootstrap } from '../../control-plane/bootstrap.js';
import {
  persistClawtiChatTurn,
  persistClawtiProactiveTurn,
} from './clawti-chat-persistence.js';
import { ClawtiFaultInjectionPgStore } from './clawti-faults-pg.js';
import {
  appendCollectiveEvent,
  loadCollectiveSnapshot,
} from './collective-state-pg.js';
import { WorkspaceSerialQueue } from './workspace-serial-queue.js';
import {
  getClawtiTraceById,
  listClawtiMetrics,
  listClawtiTraces,
  persistClawtiObservability,
} from './clawti-observability-pg.js';
import { TraceWriter } from '../traces.js';
import {
  buildReplyModeFaultState,
  buildReplyModePayload,
  type FaultPreset,
  type ReplyTestMode,
} from '../../server/routes/shared/fault-injection.js';
import { decideBehaviorKernelEntry } from '../../behavior/entry-guard.js';
import { resolveFailurePolicy } from '../../behavior/failure-policy/index.js';
import { runBehaviorKernelLimitedEntry, runBehaviorKernelLimitedProactiveEntry } from '../../server/behavior-kernel-limited-entry.js';
import { enforceLimitedReply } from '../../server/behavior-kernel-limited-reply.js';
import {
  buildLimitedS2System2Config,
  runLimitedS2Execution,
} from '../../server/behavior-kernel-limited-s2-execution.js';
import {
  beginDeliveryAttempt,
  commitDeliveryAttempt,
} from '../../behavior/delivery/commit.js';
import {
  resolveGoalUserId,
  GoalRuntimeStore as FileGoalRuntimeStore,
  type GoalAuditQuery,
  type GoalConfig,
  type GoalSwapResult,
  type GoalUserState,
} from '../../goals/runtime.js';
import {
  type ProactiveEvaluateInput,
  type ProactiveEvaluateResult,
  type ProactivePolicyTemplate,
  type ProactivePolicyAuditEntry,
  type ProactiveRuntimePolicy,
} from '../../server/engine.js';
import type { ProactiveMessage, ProactiveStatus } from '../../server/routes/proactive.js';
import { mapLegacySystem1ToBehaviorInterpretation } from '../../server/behavior-kernel-limited-s1-adapter.js';
import {
  buildKernelCognitiveModifierAudit,
  buildKernelDeliveryAudit,
  buildKernelFailurePolicyAudit,
  buildKernelMediaBlueprintAudit,
  buildKernelOwnershipAudit,
  buildKernelRetellingAudit,
  buildKernelS1Audit,
  buildKernelToolBlueprintAudit,
} from '../../server/behavior-kernel-audit-helpers.js';
import { materializeCognitiveModifierProposals } from '../../behavior/state/cognitive-modifier-proposals.js';
import { buildRetellingContextSummary } from '../../server/behavior-kernel-retelling-context.js';
import { recordLimitedRetellingHookConsumption } from '../../server/behavior-kernel-limited-retelling-hook-flow.js';
import { buildBehaviorTraceStageEnvelope } from '../../server/behavior-trace-stage-envelope.js';
import {
  applyUnansweredBudgetSuppression,
  enqueueClawtiProactiveMessage,
  evaluateClawtiProactiveNow,
  getClawtiProactivePolicy,
  getClawtiProactivePolicyAudit,
  getClawtiProactivePolicyInfo,
  getClawtiProactiveRuntimeState,
  getClawtiProactiveStatus,
  listClawtiProactiveMessages,
  listClawtiProactivePolicyTemplates,
  markClawtiProactiveRead,
  muteClawtiProactiveMessage,
  recordClawtiProactiveSendState,
  resetClawtiProactivePolicy,
  resetClawtiUnansweredProactiveBudget,
  setClawtiProactiveLastTriggerAt,
  setClawtiProactiveTyping,
  updateClawtiProactivePolicy,
  applyClawtiProactivePolicyTemplate,
} from './proactive-pg.js';
import type { ProactiveRuntimeState as PgProactiveRuntimeState } from './proactive-pg.js';
import {
  flushGoalWorkspace,
  goalConfigPath,
  hydrateGoalWorkspace,
  readGoalConfigFromFile,
  saveGoalConfig,
  validateGoalConfig,
  withPgBackedGoalRuntimeStore,
} from './goals-pg.js';
import type {
  CharacterPackageClass,
  ExternalAgentIdentity,
} from '../../character-compilation/types.js';
import { buildDomainPolicyAudit, resolveDomainPolicy, type CreatorConsentRuntimeInput } from '../../behavior/domain-policy/index.js';
import { runTimeSync } from '../../behavior/time-sync/index.js';
import { preFilter } from '../../wi-engine/pre-filter.js';
import { buildWIDirectory } from '../../wi-engine/directory.js';
import type { System1Config } from '../../coordinator/system1/client.js';
import { callSystem1WithRecovery } from '../../coordinator/system1/retry.js';

type CommitmentAutoCloseStore = Pick<
  ClawtiStructuredMemoryPgStore,
  'autoCloseCommitmentFromUserMessage' | 'addEpisode'
>;

type UpdateMemoryStore = Pick<ClawtiStructuredMemoryPgStore, 'ingest'>;

/**
 * Resolve the current proactive stage from a character's stage ladder given turn count.
 * Returns the matching stage, or null if no stage matches.
 */
function resolveProactiveStage(
  stages: import('../../card-import/mapper.js').ProactiveStage[],
  turnCount: number,
): import('../../card-import/mapper.js').ProactiveStage | null {
  for (const stage of stages) {
    if (turnCount >= stage.minTurns && (stage.maxTurns === null || turnCount <= stage.maxTurns)) {
      return stage;
    }
  }
  return null;
}

function resolveCreatorConsentRuntimeInput(metadata: Record<string, unknown> | undefined): CreatorConsentRuntimeInput | null {
  const raw = metadata?.creator_consent;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const consent = raw as Record<string, unknown>;
  if (typeof consent.proactive_intimacy_allowed !== 'boolean' || typeof consent.explicit_content_allowed !== 'boolean') {
    return null;
  }
  return {
    proactive_intimacy_allowed: consent.proactive_intimacy_allowed,
    explicit_content_allowed: consent.explicit_content_allowed,
    allowed_intimacy_modes: Array.isArray(consent.allowed_intimacy_modes)
      ? consent.allowed_intimacy_modes.filter((item): item is string => typeof item === 'string')
      : undefined,
    forbidden_tones: Array.isArray(consent.forbidden_tones)
      ? consent.forbidden_tones.filter((item): item is string => typeof item === 'string')
      : undefined,
    persona_fidelity_lock: consent.persona_fidelity_lock === true,
  };
}

function mergeFailureAudit(validationErrors: string[], auditReason: string | null): string[] {
  if (!auditReason) return validationErrors;
  return [...new Set([...validationErrors, auditReason])];
}

function makeInternalOnlySystem1Output(
  triggerType: 'system_event' | 'social_notification' | 'monetization_event' | 'user_message' = 'system_event',
): import('../../types/index.js').System1Output {
  return {
    event_classification: { type: triggerType, importance: 0.3 },
    emotional_interpretation: {},
    cognitive_projection: '',
    wi_expansion: [],
    impulse_narrative: '',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function makeNeutralImpulse(): import('../../types/index.js').ImpulseResult {
  return {
    value: 0,
    components: {
      base_impulse: 0,
      emotion_urgency: 0,
      suppression_pressure: 0,
      memory_pressure: 0,
      time_pressure: 0,
      event_importance: 0,
      user_message_increment: 0,
    },
    fire_threshold: 1,
    fired: false,
  };
}

function isInternalOnlyMode(mode: string): mode is 'scheduler_only' | 'state_only' | 's1_only' {
  return mode === 'scheduler_only' || mode === 'state_only' || mode === 's1_only';
}

function readFileOr(filePath: string, fallback: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return fallback;
  }
}

function resolveSystemEventSubtype(metadata: Record<string, unknown> | undefined): SystemEventSubtype {
  const raw = metadata?.system_event_subtype;
  if (raw === 'context_refresh' || raw === 'admin_command') {
    return raw;
  }
  return 'state_update';
}

function resolveSocialNotificationAudit(metadata: Record<string, unknown> | undefined): {
  visibility: SocialNotificationVisibility;
  delivery_scope: SocialNotificationDeliveryScope;
} {
  return {
    visibility: metadata?.social_notification_visibility === 'visible' ? 'visible' : 'internal',
    delivery_scope: metadata?.social_notification_delivery_scope === 'minimal' ? 'minimal' : 'single',
  };
}

function resolveMonetizationEventSubtype(metadata: Record<string, unknown> | undefined): MonetizationEventSubtype {
  const raw = metadata?.monetization_event_subtype;
  if (
    raw === 'subscription_change'
    || raw === 'gift_received'
    || raw === 'tip_received'
    || raw === 'purchase_completed'
  ) {
    return raw;
  }
  return 'purchase_completed';
}

function applySingleReplyDeliveryScope(
  result: ActionList,
  deliveryScope: 'single' | SocialNotificationDeliveryScope,
): void {
  let replyKept = false;
  const nextActions: Action[] = result.actions.flatMap<Action>((action) => {
    if (action.type !== 'reply') {
      return [action];
    }
    if (replyKept) {
      return [];
    }
    replyKept = true;
    return [{ ...action, delivery_mode: deliveryScope }];
  });
  if (!replyKept && typeof result.reply === 'string' && result.reply.trim().length > 0) {
    nextActions.unshift({
      type: 'reply',
      content: result.reply,
      delivery_mode: deliveryScope,
    });
    replyKept = true;
  }
  result.actions = nextActions;
  result.delivery_mode = replyKept ? deliveryScope : undefined;
  if (replyKept) {
    const replyAction = nextActions.find((action) => action.type === 'reply');
    if (replyAction && 'content' in replyAction) {
      result.reply = replyAction.content;
    }
  }
}

function applySocialNotificationDeliveryScope(
  result: ActionList,
  deliveryScope: SocialNotificationDeliveryScope,
): void {
  applySingleReplyDeliveryScope(result, deliveryScope);
}

function applyMonetizationEventDeliveryScope(result: ActionList): void {
  applySingleReplyDeliveryScope(result, 'single');
}

function resolveLimitedCandidateReply(input: {
  resultReply?: string;
  limitedReply?: string;
  limitedEligible: boolean;
  faultState: FaultInjectionState;
}): string | undefined {
  if (input.faultState.enabled && input.faultState.force_reply_text) {
    return input.resultReply;
  }
  return input.limitedEligible ? input.limitedReply : input.resultReply;
}

async function runInternalOnlySystem1(input: {
  config: AlanConfig;
  workspacePath: string;
  trigger: 'system_event' | 'social_notification';
  content: string;
  wiEntries: ReturnType<ClawtiWIStorePgSync['getAllEntries']>;
  emotionState: import('../../types/index.js').EmotionState | undefined;
}): Promise<import('../../types/index.js').System1Output | null> {
  const wiDirectory = buildWIDirectory(input.wiEntries);
  const previousImpulse = readFileOr(path.join(input.workspacePath, 'IMPULSE.md'), '') || null;
  const system1Config: System1Config = {
    baseUrl: input.config.system1_base_url,
    model: input.config.system1_model,
    apiKey: input.config.s1_api_key,
    apiFormat: input.config.system1_api_format,
    timeoutMs: input.config.s1_timeout_ms,
  };
  const result = await callSystem1WithRecovery({
    characterFilter: readFileOr(path.join(input.workspacePath, 'IDENTITY.md'), ''),
    emotionState: input.emotionState ?? makeEmotionState(0.5),
    eventContent: input.content,
    triggerType: input.trigger,
    wiDirectory,
    language: input.config.character_language,
    previousImpulse,
    oldImpulse: previousImpulse,
    customEmotions: [],
  }, system1Config, input.trigger);
  return result.output;
}

export function maybeCloseCommitmentFromEvent(
  memoryStore: CommitmentAutoCloseStore,
  event: CoordinatorEvent,
): CommitmentMemory | null {
  if (event.trigger !== 'user_message') {
    return null;
  }
  const closed = memoryStore.autoCloseCommitmentFromUserMessage(
    event.content,
    { nowIso: event.timestamp },
  );
  if (!closed) {
    return null;
  }
  memoryStore.addEpisode(
    `Commitment closed by user confirmation: ${closed.content}`,
    {
      salience: 0.7,
      tags: ['commitment', 'closure'],
      source: 'commitment_auto_close',
      createdAt: event.timestamp,
    },
  );
  return closed;
}

export function ingestUpdateMemoryActions(
  memoryStore: UpdateMemoryStore,
  actions: Action[],
  timestamp: string,
): number {
  let count = 0;
  for (const action of actions) {
    if (action.type !== 'update_memory') continue;
    const content = action.content.trim();
    if (!content) continue;
    memoryStore.ingest(content, {
      timestamp,
      source: 'update_memory_action',
    });
    count += 1;
  }
  return count;
}

/** In-memory TTL cache entry */
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

function readCacheTtlMs(envName: string, fallbackMs: number): number {
  const raw = Number(process.env[envName] ?? fallbackMs);
  return Number.isFinite(raw) && raw > 0 ? raw : fallbackMs;
}

function resolveResponseLanguage(
  event: CoordinatorEvent,
  fallback: AlanConfig['character_language'],
): AlanConfig['character_language'] {
  const raw = event.metadata?.response_locale;
  if (typeof raw !== 'string') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  if (normalized === 'ja' || normalized.startsWith('ja-')) return 'ja';
  return fallback;
}

const PROACTIVE_EMPTY_REPLY_MAX_ATTEMPTS = 3;

/** TTL for semi-static data: card data, WI entries */
const STATIC_CACHE_TTL_MS = readCacheTtlMs('CLAWTI_STATIC_CACHE_TTL_MS', 15 * 60 * 1000);
/** TTL for hot runtime data: emotion, chat history, structured memory */
const RUNTIME_CACHE_TTL_MS = readCacheTtlMs('CLAWTI_RUNTIME_CACHE_TTL_MS', 3 * 60 * 1000);
const MIN_PROACTIVE_EXPRESSIVENESS = readCacheTtlMs(
  'CLAWTI_MIN_PROACTIVE_EXPRESSIVENESS',
  50,
);


function hasInlinePhotoMarkup(content: string): boolean {
  return /!\[[^\]]*\]\([^)]+\)/.test(content);
}

function summarizeProactiveEpisode(content: string): string {
  const normalized = content
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '[shared photo]')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length === 0) {
    return 'Proactively reached out to reopen contact with the user.';
  }
  return normalized.slice(0, 280);
}

function resolveGuestBootstrapProactiveReply(responseLocale: string | undefined): string {
  const normalized = responseLocale?.trim().toLowerCase();
  if (normalized === 'ja' || normalized?.startsWith('ja-')) {
    return 'ふと思い出してた。';
  }
  if (normalized === 'en' || normalized?.startsWith('en-')) {
    return 'You crossed my mind.';
  }
  return '刚刚想起你了。';
}

function buildStructuredProactiveRichPayload(input: {
  content: string;
  triggerType?: string;
}): {
  kind: 'proactive_share';
  triggerType?: string;
  shareLabel?: string;
  narrative?: string;
  replyHint?: string;
  image?: {
    url: string;
    alt?: string;
  };
} | undefined {
  const match = input.content.match(/!\[([^\]]*)\]\(([^)]+)\)/);
  if (!match) return undefined;
  const alt = match[1]?.trim();
  const url = match[2]?.trim();
  if (!url) return undefined;
  const isZh = /[\u4e00-\u9fff]/u.test(input.content);
  return {
    kind: 'proactive_share',
    triggerType: input.triggerType,
    shareLabel: isZh ? '她想和你分享这一刻' : 'Shared with you',
    narrative: isZh
      ? '她不是单纯发图，而是想借这一幕和你展开话题。'
      : 'This is a lived moment she is using to open the conversation.',
    replyHint: isZh
      ? '你可以顺着这张照片问她刚才经历了什么。'
      : 'You can ask her what this moment was like.',
    image: {
      url,
      alt: alt || undefined,
    },
  };
}

function asJsonObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function clampPercentage(value: number | undefined, fallback: number): number {
  const normalized = value ?? fallback;
  return Math.max(0, Math.min(100, normalized));
}

function attachPgClientErrorGuard(
  client: Partial<{
    on: (event: 'error', listener: (err: Error) => void) => void;
    off: (event: 'error', listener: (err: Error) => void) => void;
  }>,
  label: string,
): () => void {
  const onError = (err: Error) => {
    console.warn(`[clawti-pg] client error on ${label}: ${err.message}`);
  };
  if (typeof client.on !== 'function' || typeof client.off !== 'function') {
    return () => undefined;
  }
  const on = client.on.bind(client);
  const off = client.off.bind(client);
  on('error', onError);
  return () => {
    off('error', onError);
  };
}

export class AlanBotEngine {
  private workspaceRoot: string;
  private workspaceQueue = new WorkspaceSerialQueue();

  /** Cached card data per workspace_key + locale (rarely changes) */
  private cardDataCache = new Map<string, CacheEntry<{
    cardData: import('../../card-import/mapper.js').CardData;
    soul: string;
    identity: string;
    preset: Record<string, unknown> | null;
    domainProfile?: DomainProfile;
  }>>();

  /** Cached WI entries per workspace_key + locale (rarely changes) */
  private wiCache = new Map<string, CacheEntry<import('../../types/actions.js').WIEntry[]>>();

  /** Cached emotion snapshot per workspace_key */
  private emotionCache = new Map<string, CacheEntry<EmotionSnapshot | null>>();

  /** Cached chat history query result per workspace_key + user */
  private chatHistoryCache = new Map<string, CacheEntry<ChatMessage[]>>();

  /** Cached structured memory snapshot per workspace_key */
  private structuredMemoryCache = new Map<string, CacheEntry<StructuredMemorySnapshot>>();

  /** Cached fault injection state per workspace_key */
  private faultCache = new Map<string, CacheEntry<FaultInjectionState>>();

  private normalizeRunContext(
    userIdOrContext?: string | {
      userId?: string;
      characterId?: string;
      sessionId?: string;
      domainProfile?: DomainProfile;
    },
  ): {
    userId?: string;
    characterId?: string;
    sessionId?: string;
    domainProfile?: DomainProfile;
  } {
    if (typeof userIdOrContext === 'string') {
      return { userId: userIdOrContext };
    }
    return userIdOrContext ?? {};
  }

  constructor(private baseConfig: AlanConfig) {
    this.workspaceRoot = path.join(os.tmpdir(), 'alan-clawti-workspaces');
    fs.mkdirSync(this.workspaceRoot, { recursive: true });
  }

  private encodeWorkspaceSegment(value: string, label: string): string {
    const normalized = value.trim();
    if (!normalized) {
      throw new Error(`Invalid ${label}: empty`);
    }
    return encodeURIComponent(normalized);
  }

  private resolveWorkspacePath(
    workspaceKey: string,
    userId?: string,
    requestKey?: string,
  ): string {
    const segments = [this.encodeWorkspaceSegment(workspaceKey, 'workspace_key')];
    if (userId?.trim()) {
      segments.push(this.encodeWorkspaceSegment(userId, 'user_id'));
    }
    if (requestKey?.trim()) {
      segments.push(this.encodeWorkspaceSegment(requestKey, 'request_key'));
    }
    const workspacePath = path.join(this.workspaceRoot, ...segments);
    const resolved = path.resolve(workspacePath);
    if (!resolved.startsWith(path.resolve(this.workspaceRoot))) {
      throw new Error('workspace_key escapes workspace root');
    }
    return workspacePath;
  }

  private resolvePrivateStateScopeKey(
    workspaceKey: string,
    userId?: string,
  ): string {
    const normalizedUserId = userId?.trim();
    if (!normalizedUserId) return workspaceKey;
    return `${workspaceKey}::user:${encodeURIComponent(normalizedUserId)}`;
  }

  private normalizeStaticLocale(locale?: string | null): string {
    const normalized = locale?.trim().toLowerCase();
    if (!normalized) return 'source';
    const [language] = normalized.split(/[-_]/);
    return language || 'source';
  }

  private resolveLocalizedStaticCacheKey(
    workspaceKey: string,
    locale?: string | null,
  ): string {
    return `${workspaceKey}::locale:${this.normalizeStaticLocale(locale)}`;
  }

  private async withWorkspaceLease<T>(
    input: string | {
      workspaceKey: string;
      userId?: string;
      requestKey?: string;
      runtimeLocale?: string;
    },
    handler: (workspacePath: string) => Promise<T>,
  ): Promise<T> {
    const workspaceKey = typeof input === 'string'
      ? input
      : input.workspaceKey;
    const userId = typeof input === 'string'
      ? undefined
      : input.userId;
    const requestKey = typeof input === 'string'
      ? undefined
      : input.requestKey;
    const runtimeLocale = typeof input === 'string'
      ? undefined
      : input.runtimeLocale;
    const executionScopeKey = this.resolvePrivateStateScopeKey(workspaceKey, userId);
    return this.workspaceQueue.run(executionScopeKey, async () => {
      const workspacePath = this.resolveWorkspacePath(
        workspaceKey,
        userId,
        requestKey,
      );
      const pool = getClawtiPool();
      const lockClient = await pool.connect();
      const detachErrorGuard = attachPgClientErrorGuard(
        lockClient as unknown as {
          on: (event: 'error', listener: (err: Error) => void) => void;
          off: (event: 'error', listener: (err: Error) => void) => void;
        },
        `workspace-lease:${executionScopeKey}`,
      );

      let lockAcquired = false;
      try {
        try {
          const lockResult = await lockClient.query(
            'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
            [executionScopeKey],
          );
          lockAcquired = !!lockResult.rows[0]?.acquired;
        } catch {
          // Pooler may not support advisory locks; continue without them.
        }
        if (!lockAcquired) {
          console.warn(
            `[clawti-engine] advisory lock not acquired for ${executionScopeKey}, proceeding with in-process serialization only`,
          );
        }

        fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
        await this.ensureWorkspacePackageFiles(
          workspaceKey,
          workspacePath,
          runtimeLocale,
        );
        return await handler(workspacePath);
      } finally {
        try {
          fs.rmSync(workspacePath, { recursive: true, force: true });
        } catch {
          // Non-fatal cleanup failure
        }
        if (lockAcquired) {
          try {
            await lockClient.query(
              'SELECT pg_advisory_unlock(hashtext($1))',
              [executionScopeKey],
            );
          } catch {
            // Lock is released when the session ends.
          }
        }
        detachErrorGuard();
        lockClient.release();
      }
    });
  }

  private async ensureWorkspacePackageFiles(
    workspaceKey: string,
    workspacePath: string,
    locale?: string,
  ): Promise<void> {
    const now = Date.now();
    const cacheKey = this.resolveLocalizedStaticCacheKey(workspaceKey, locale);
    const cachedCard = this.cardDataCache.get(cacheKey);
    if (cachedCard && cachedCard.expiresAt > now) {
      const internalDir = path.join(workspacePath, 'internal');
      fs.mkdirSync(internalDir, { recursive: true });
      fs.writeFileSync(
        path.join(internalDir, 'card-data.json'),
        JSON.stringify(cachedCard.data.cardData, null, 2),
        'utf-8',
      );
      fs.writeFileSync(
        path.join(workspacePath, 'SOUL.md'),
        cachedCard.data.soul,
        'utf-8',
      );
      fs.writeFileSync(
        path.join(workspacePath, 'IDENTITY.md'),
        cachedCard.data.identity,
        'utf-8',
      );
      if (cachedCard.data.preset) {
        fs.writeFileSync(
          path.join(internalDir, 'preset.json'),
          JSON.stringify(cachedCard.data.preset, null, 2),
          'utf-8',
        );
      }
      return;
    }

    const prepared = await prepareClawtiCardData(workspacePath, workspaceKey, locale);
    if (prepared) {
      this.cardDataCache.set(cacheKey, {
        data: prepared,
        expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
      });
      return;
    }

    try {
      const cardJson = fs.readFileSync(
        path.join(workspacePath, 'internal', 'card-data.json'),
        'utf-8',
      );
      const soul = fs.readFileSync(path.join(workspacePath, 'SOUL.md'), 'utf-8');
      const identity = fs.readFileSync(
        path.join(workspacePath, 'IDENTITY.md'),
        'utf-8',
      );
      const presetPath = path.join(workspacePath, 'internal', 'preset.json');
      const preset = fs.existsSync(presetPath)
        ? JSON.parse(fs.readFileSync(presetPath, 'utf-8')) as Record<string, unknown>
        : null;
      const fallbackPrepared: PreparedClawtiWorkspaceProfile = {
        cardData: JSON.parse(cardJson),
        soul,
        identity,
        preset,
      };
      this.cardDataCache.set(cacheKey, {
        data: fallbackPrepared,
        expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
      });
    } catch {
      // Missing package files will be surfaced later by compilation/bootstrap paths.
    }
  }

  private resolveBehaviorIdentity(input: {
    workspaceKey: string;
    characterId: string;
    userId: string;
    sessionId: string;
    domainProfile: DomainProfile;
  }): RuntimeStateIdentity {
    return {
      tenant_id: input.workspaceKey,
      character_id: input.characterId,
      user_id: input.userId,
      session_id: input.sessionId,
      domain_profile: input.domainProfile,
    };
  }

  private goalScope(input: {
    workspaceKey: string;
    workspacePath: string;
  }) {
    return {
      workspaceKey: input.workspaceKey,
      workspacePath: input.workspacePath,
    };
  }

  private createBehaviorRuntimeStore(input: {
    workspaceKey: string;
    workspacePath: string;
    characterId: string;
  }) {
    const bootstrapConfig = this.resolveWorkspaceBootstrapConfig({
      workspaceKey: input.workspaceKey,
    });
    return createPgBackedRuntimeStateStore({
      workspaceKey: input.workspaceKey,
      workspacePath: input.workspacePath,
      bootstrap: async (identity) => {
        const resolved = await resolveWorkspaceBackedControlPlaneArtifacts({
          identity,
          workspace_path: input.workspacePath,
          package_class: bootstrapConfig.packageClass ?? 'standard_character',
          external_agent_identity: bootstrapConfig.externalAgentIdentity,
          resolveActivationInputs: async () => ({
            relationship_seed: 'safe_default',
            boundary_profile: 'safe_default',
          }),
        });
        return bootstrapRuntimeStateFromPackage({
          identity,
          pkg: resolved.pkg,
          goal_stack: {
            domain_goals: ['maintain_engagement'],
            character_goals: [],
            turn_goals: [],
          },
        });
      },
    });
  }

  private async buildPublicProfile(input: {
    workspaceKey: string;
    workspacePath: string;
    characterId: string;
  }): Promise<PublicProfile> {
    const publicProfileConfig = this.resolveWorkspaceBootstrapConfig({
      workspaceKey: input.workspaceKey,
    });
    const bootstrap = resolvePublicProfileBootstrapSource({
      workspace_path: input.workspacePath,
      tenant_id: input.workspaceKey,
      character_id: input.characterId,
      public_profile_package_class: publicProfileConfig.packageClass,
      public_profile_domain_profile: publicProfileConfig.domainProfile,
      public_profile_external_agent_identity: publicProfileConfig.externalAgentIdentity,
    });

    return generatePublicProfile(materializePackageForBootstrap({
      bootstrap_source: bootstrap,
      pkg_input: {
        workspace_path: bootstrap.package_source.workspace_path,
        tenant_id: bootstrap.package_source.tenant_id,
        character_id: bootstrap.package_source.character_id,
        source_id: bootstrap.package_source.source_id,
        package_class: bootstrap.package_source.package_class,
        policy_runtime_domain_profile:
          bootstrap.policy_resolution.runtime_domain_profile,
        external_agent_identity:
          bootstrap.package_source.external_agent_identity,
      },
    }));
  }

  private getPreparedWorkspaceProfile(
    workspaceKey: string,
    locale?: string,
  ): PreparedClawtiWorkspaceProfile | null {
    const exact = this.cardDataCache.get(
      this.resolveLocalizedStaticCacheKey(workspaceKey, locale),
    )?.data;
    if (exact) return exact;
    const source = this.cardDataCache.get(
      this.resolveLocalizedStaticCacheKey(workspaceKey),
    )?.data;
    if (source) return source;

    for (const [key, entry] of this.cardDataCache.entries()) {
      if (key.startsWith(`${workspaceKey}::locale:`)) {
        return entry.data;
      }
    }
    return null;
  }

  private resolveWorkspaceBootstrapConfig(input: {
    workspaceKey: string;
    locale?: string;
  }): {
    packageClass: CharacterPackageClass | undefined;
    domainProfile: DomainProfile | undefined;
    externalAgentIdentity: ExternalAgentIdentity | undefined;
  } {
    const profile = this.getPreparedWorkspaceProfile(
      input.workspaceKey,
      input.locale,
    );
    return {
      packageClass:
        profile?.publicProfilePackageClass
        ?? this.baseConfig.public_profile_package_class,
      domainProfile:
        profile?.domainProfile
        ?? this.baseConfig.public_profile_domain_profile,
      externalAgentIdentity:
        profile?.publicProfileExternalAgentIdentity
        ?? this.baseConfig.public_profile_external_agent_identity,
    };
  }

  private async persistChatTurn(input: {
    workspaceKey: string;
    userId: string;
    sessionId: string;
    sessionTimeoutHours: number;
    userMessage: string;
    userTimestamp: string;
    assistantMessage?: string | null;
    assistantTimestamp?: string | null;
    assistantModel?: string | null;
    assistantDisplaySegments?: unknown[] | null;
    inputTokens?: number | null;
    outputTokens?: number | null;
    traceId?: string | null;
  }): Promise<string> {
    const client = await getClawtiPool().connect();
    const detachErrorGuard = attachPgClientErrorGuard(
      client as unknown as {
        on: (event: 'error', listener: (err: Error) => void) => void;
        off: (event: 'error', listener: (err: Error) => void) => void;
      },
      `persist-chat:${input.workspaceKey}`,
    );
    try {
      await client.query('BEGIN');
      const resolvedSessionId = await persistClawtiChatTurn(client, {
        workspaceKey: input.workspaceKey,
        userId: input.userId,
        sessionId: input.sessionId,
        sessionTimeoutHours: input.sessionTimeoutHours,
        userMessage: input.userMessage,
        userTimestamp: input.userTimestamp,
        assistantMessage: input.assistantMessage,
        assistantTimestamp: input.assistantTimestamp,
        assistantModel: input.assistantModel,
        assistantDisplaySegments: input.assistantDisplaySegments,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        traceId: input.traceId,
      });
      await client.query('COMMIT');
      return resolvedSessionId;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure after original transaction error.
      }
      throw err;
    } finally {
      detachErrorGuard();
      client.release();
    }
  }

  private async persistProactiveTurn(input: {
    workspaceKey: string;
    userId: string;
    sessionId: string;
    sessionTimeoutHours: number;
    proactiveMessage: string;
    proactiveTimestamp: string;
    proactiveModel?: string | null;
    proactiveDisplaySegments?: unknown[] | null;
    traceId?: string | null;
  }): Promise<string> {
    const client = await getClawtiPool().connect();
    const detachErrorGuard = attachPgClientErrorGuard(
      client as unknown as {
        on: (event: 'error', listener: (err: Error) => void) => void;
        off: (event: 'error', listener: (err: Error) => void) => void;
      },
      `persist-proactive:${input.workspaceKey}`,
    );
    try {
      await client.query('BEGIN');
      const resolvedSessionId = await persistClawtiProactiveTurn(client, {
        workspaceKey: input.workspaceKey,
        userId: input.userId,
        sessionId: input.sessionId,
        sessionTimeoutHours: input.sessionTimeoutHours,
        proactiveMessage: input.proactiveMessage,
        proactiveTimestamp: input.proactiveTimestamp,
        proactiveModel: input.proactiveModel,
        proactiveDisplaySegments: input.proactiveDisplaySegments,
        traceId: input.traceId,
      });
      await client.query('COMMIT');
      return resolvedSessionId;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure after original transaction error.
      }
      throw err;
    } finally {
      detachErrorGuard();
      client.release();
    }
  }

  private async loadFaultStore(
    workspaceKey: string,
    userId?: string,
  ): Promise<ClawtiFaultInjectionPgStore> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(workspaceKey, userId);
    const store = new ClawtiFaultInjectionPgStore(stateScopeKey);
    const cached = this.faultCache.get(stateScopeKey);
    if (cached && cached.expiresAt > Date.now()) {
      store.prime(cached.data);
      return store;
    }
    const state = await store.preload();
    this.faultCache.set(stateScopeKey, {
      data: state,
      expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
    });
    return store;
  }

  private setFaultCache(stateScopeKey: string, state: FaultInjectionState): void {
    this.faultCache.set(stateScopeKey, {
      data: state,
      expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
    });
  }

  private async withStructuredMemoryStore<T>(
    workspaceKey: string,
    handler: (store: ClawtiStructuredMemoryPgStore) => Promise<T> | T,
  ): Promise<T> {
    return this.workspaceQueue.run(workspaceKey, async () => {
      const store = new ClawtiStructuredMemoryPgStore(workspaceKey);
      await store.preload();
      return handler(store);
    });
  }

  /**
   * Run the pipeline for a specific workspace.
   * Acquires pg_advisory_lock, creates PG stores, runs pipeline, flushes state.
   */
  /**
   * Run the pipeline for a specific workspace.
   * @param workspaceKey - canonical workspace key (UUID)
   * @param event - coordinator event (user message)
   * @param userId - optional owner user ID for chat history isolation
   */
  async run(
    workspaceKey: string,
    event: CoordinatorEvent,
    userIdOrContext?: string | {
      userId?: string;
      characterId?: string;
      sessionId?: string;
      domainProfile?: DomainProfile;
    },
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    const runContext = this.normalizeRunContext(userIdOrContext);
    return this.withWorkspaceLease(
      {
        workspaceKey,
        userId: runContext.userId,
        requestKey: randomUUID(),
        runtimeLocale: resolveResponseLanguage(
          event,
          this.baseConfig.character_language,
        ),
      },
      async (workspacePath) => this.runPipeline(
        workspaceKey,
        workspacePath,
        event,
        runContext,
        hooks,
      ),
    );
  }

  private async runPipeline(
    workspaceKey: string,
    workspacePath: string,
    event: CoordinatorEvent,
    runContext: {
      userId?: string;
      characterId?: string;
      sessionId?: string;
      domainProfile?: DomainProfile;
    },
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    const runKind = resolveDebugRunKind(event.metadata);
    const debugCapabilityLevel = resolveDebugCapabilityLevel(this.baseConfig.debug_mode);
    // 1. Prepare workspace directory
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });

    // 2. Build per-request config
    const config: AlanConfig = {
      ...this.baseConfig,
      workspace_path: workspacePath,
      agent_id: workspaceKey,
      character_language: resolveResponseLanguage(
        event,
        this.baseConfig.character_language,
      ),
    };
    const runtimeLocale = config.character_language ?? this.baseConfig.character_language;
    const resolvedGoalUserId = runContext.userId?.trim()
      || resolveGoalUserId(event.metadata);
    const goalScope = this.goalScope({ workspaceKey, workspacePath });
    let goalStore: FileGoalRuntimeStore | null = null;
    let goalStateBefore: Awaited<ReturnType<FileGoalRuntimeStore['getActiveProactiveInfluence']>> | null = null;
    if (resolvedGoalUserId) {
      await hydrateGoalWorkspace(goalScope);
      goalStore = new FileGoalRuntimeStore(workspacePath);
      goalStateBefore = goalStore.getActiveProactiveInfluence(
        resolvedGoalUserId,
        config.character_language ?? 'en',
      );
    }

    // 3. Create PG stores (all using clawti schema)
    const emotionStore = new ClawtiEmotionStatePgStoreAsync();
    const chatHistory = new ClawtiChatHistoryPgStoreAsync();
    const wiStore = new ClawtiWIStorePgSync(workspaceKey, runtimeLocale);
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      workspaceKey,
      runContext.userId,
    );
    const structuredMemoryStore = new ClawtiStructuredMemoryPgStore(stateScopeKey);
    const faultStore = new ClawtiFaultInjectionPgStore(stateScopeKey);

    // 4. Preload stores — use cached card data + WI entries when warm
    const preloadStart = Date.now();
    const now = Date.now();
    const cardCacheKey = this.resolveLocalizedStaticCacheKey(
      workspaceKey,
      runtimeLocale,
    );
    const wiCacheKey = this.resolveLocalizedStaticCacheKey(
      workspaceKey,
      runtimeLocale,
    );
    const cachedCard = this.cardDataCache.get(cardCacheKey);
    const cachedWI = this.wiCache.get(wiCacheKey);
    const debugHistorySource =
      event.metadata?.admin_debug_mirror === true ? 'admin_debug' : 'product';
    const productHistorySessionId =
      debugHistorySource === 'product' &&
      typeof runContext.sessionId === 'string' &&
      runContext.sessionId.trim().length > 0
        ? runContext.sessionId.trim()
        : undefined;
    const debugHistorySessionId =
      debugHistorySource === 'admin_debug' &&
      typeof event.metadata?.session_id === 'string' &&
      event.metadata.session_id.trim().length > 0
        ? event.metadata.session_id.trim()
        : undefined;
    const historyCacheKey =
      debugHistorySource === 'admin_debug'
        ? `${workspaceKey}:${runContext.userId ?? 'anon'}:admin_debug:${debugHistorySessionId ?? 'none'}`
        : `${workspaceKey}:${runContext.userId ?? 'anon'}:product:${productHistorySessionId ?? 'latest'}`;
    const preloadHistorySessionId =
      debugHistorySource === 'admin_debug'
        ? debugHistorySessionId
        : productHistorySessionId;
    const cachedEmotion = this.emotionCache.get(stateScopeKey);
    const cachedHistory = this.chatHistoryCache.get(historyCacheKey);
    const cachedStructuredMemory = this.structuredMemoryCache.get(stateScopeKey);
    const cachedFaults = this.faultCache.get(stateScopeKey);
    const cardCacheHit = cachedCard && cachedCard.expiresAt > now;
    const wiCacheHit = cachedWI && cachedWI.expiresAt > now;
    const emotionCacheHit = cachedEmotion && cachedEmotion.expiresAt > now;
    const historyCacheHit = cachedHistory && cachedHistory.expiresAt > now;
    const structuredMemoryCacheHit =
      cachedStructuredMemory && cachedStructuredMemory.expiresAt > now;
    const faultsCacheHit = cachedFaults && cachedFaults.expiresAt > now;

    // Card data and WI entries are required. Runtime state can degrade to empty.
    const requiredPreloadTasks: Promise<unknown>[] = [];
    const optionalPreloadTasks: Array<{
      key: 'emotion' | 'history' | 'memory' | 'faults';
      task: Promise<unknown>;
    }> = [];

    if (emotionCacheHit) {
      emotionStore.setCacheDirectly(stateScopeKey, cachedEmotion.data);
    } else {
      optionalPreloadTasks.push({
        key: 'emotion',
        task: emotionStore.preload(stateScopeKey),
      });
    }

    if (historyCacheHit) {
      chatHistory.setCacheDirectly(workspaceKey, cachedHistory.data);
    } else {
      optionalPreloadTasks.push({
        key: 'history',
        task: chatHistory.preload(
          workspaceKey,
          runContext.userId,
          this.baseConfig.history_limit ?? 50,
          {
            sessionId: preloadHistorySessionId,
            historySource: debugHistorySource,
          },
        ),
      });
    }

    if (structuredMemoryCacheHit) {
      structuredMemoryStore.primeFromSnapshot(cachedStructuredMemory.data);
    } else {
      optionalPreloadTasks.push({
        key: 'memory',
        task: structuredMemoryStore.preload(),
      });
    }

    if (faultsCacheHit) {
      faultStore.prime(cachedFaults.data);
    } else {
      optionalPreloadTasks.push({
        key: 'faults',
        task: faultStore.preload(),
      });
    }

    if (!wiCacheHit) {
      requiredPreloadTasks.push(wiStore.preload());
    }
    let preparedCardProfile: PreparedClawtiWorkspaceProfile | null = null;
    let cardPreloadPromise: Promise<PreparedClawtiWorkspaceProfile | null> | null = null;
    if (!cardCacheHit) {
      cardPreloadPromise = prepareClawtiCardData(
        workspacePath,
        workspaceKey,
        runtimeLocale,
      );
      requiredPreloadTasks.push(cardPreloadPromise);
    }

    // Run ALL preload tasks in one batch — required and optional together.
    // Previously these were two sequential awaits, adding an extra PG roundtrip.
    const allPreloadTasks = [
      ...requiredPreloadTasks,
      ...optionalPreloadTasks.map((entry) => entry.task),
    ];
    const allResults = await Promise.allSettled(allPreloadTasks);
    // Required tasks are the first N entries
    for (let i = 0; i < requiredPreloadTasks.length; i++) {
      if (allResults[i].status === 'rejected') {
        throw (allResults[i] as PromiseRejectedResult).reason;
      }
    }
    if (cardPreloadPromise) {
      preparedCardProfile = await cardPreloadPromise;
    }
    // Optional tasks follow after required tasks in the results array
    const optionalPreloadResults = allResults.slice(requiredPreloadTasks.length);
    const optionalPreloadSucceeded = new Set<
      'emotion' | 'history' | 'memory' | 'faults'
    >();
    optionalPreloadResults.forEach((result, index) => {
      const entry = optionalPreloadTasks[index];
      if (result.status === 'fulfilled') {
        optionalPreloadSucceeded.add(entry.key);
        return;
      }
      console.warn(
        `[clawti-engine] optional preload "${entry.key}" skipped: ${
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason)
        }`,
      );
    });

    if (!emotionCacheHit && optionalPreloadSucceeded.has('emotion')) {
      this.emotionCache.set(stateScopeKey, {
        data: emotionStore.getCachedSnapshot(stateScopeKey),
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    if (!historyCacheHit && optionalPreloadSucceeded.has('history')) {
      this.chatHistoryCache.set(historyCacheKey, {
        data: chatHistory.getCachedMessages(workspaceKey),
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    if (!structuredMemoryCacheHit && optionalPreloadSucceeded.has('memory')) {
      this.structuredMemoryCache.set(stateScopeKey, {
        data: structuredMemoryStore.exportSnapshot(),
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    if (!faultsCacheHit && optionalPreloadSucceeded.has('faults')) {
      this.setFaultCache(stateScopeKey, faultStore.get());
    }

    // Apply cached WI entries if cache hit (skip PG query)
    if (wiCacheHit) {
      wiStore.setCacheDirectly(cachedWI.data);
    } else {
      // Cache the freshly loaded WI entries
      this.wiCache.set(wiCacheKey, {
        data: wiStore.getAllEntries(),
        expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
      });
    }

    // Apply cached card data if cache hit (write files from cache)
    if (cardCacheHit) {
      const internalDir = path.join(workspacePath, 'internal');
      fs.mkdirSync(internalDir, { recursive: true });
      fs.writeFileSync(
        path.join(internalDir, 'card-data.json'),
        JSON.stringify(cachedCard.data.cardData, null, 2),
        'utf-8',
      );
      fs.writeFileSync(path.join(workspacePath, 'SOUL.md'), cachedCard.data.soul, 'utf-8');
      fs.writeFileSync(path.join(workspacePath, 'IDENTITY.md'), cachedCard.data.identity, 'utf-8');
      if (cachedCard.data.preset) {
        fs.writeFileSync(
          path.join(internalDir, 'preset.json'),
          JSON.stringify(cachedCard.data.preset, null, 2),
          'utf-8',
        );
      }
    } else {
      if (preparedCardProfile) {
        this.cardDataCache.set(cardCacheKey, {
          data: preparedCardProfile,
          expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
        });
      } else {
        // Cache the freshly loaded card data by reading back from files
        try {
          const cardJson = fs.readFileSync(path.join(workspacePath, 'internal', 'card-data.json'), 'utf-8');
          const soul = fs.readFileSync(path.join(workspacePath, 'SOUL.md'), 'utf-8');
          const identity = fs.readFileSync(path.join(workspacePath, 'IDENTITY.md'), 'utf-8');
          const presetPath = path.join(workspacePath, 'internal', 'preset.json');
          const preset = fs.existsSync(presetPath)
            ? JSON.parse(fs.readFileSync(presetPath, 'utf-8')) as Record<string, unknown>
            : null;
          this.cardDataCache.set(cardCacheKey, {
            data: { cardData: JSON.parse(cardJson), soul, identity, preset },
            expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
          });
        } catch {
          // Card data not available — non-fatal
        }
      }
    }

    const preparedWorkspaceProfile =
      this.cardDataCache.get(cardCacheKey)?.data ?? preparedCardProfile;
    const effectiveDomainProfile = runContext.domainProfile
      ?? preparedWorkspaceProfile?.domainProfile
      ?? 'companion_safe';

    const cacheInfo =
      `card:${cardCacheHit ? 'hit' : 'miss'} ` +
      `wi:${wiCacheHit ? 'hit' : 'miss'} ` +
      `emotion:${emotionCacheHit ? 'hit' : 'miss'} ` +
      `history:${historyCacheHit ? 'hit' : 'miss'} ` +
      `memory:${structuredMemoryCacheHit ? 'hit' : 'miss'} ` +
      `faults:${faultsCacheHit ? 'hit' : 'miss'}`;
    console.info(`[clawti-engine] preload: ${Date.now() - preloadStart}ms (${cacheInfo})`);

    // 5. Initialize emotion state if first interaction
    if (!emotionStore.read(stateScopeKey)) {
      const now = new Date().toISOString();
      const defaultState = buildEmotionBaseline(
        preparedWorkspaceProfile?.cardData?.behavioral_engine,
      );
      emotionStore.write(stateScopeKey, {
        current: defaultState,
        baseline: defaultState,
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        memory_pools: { attachment_pool: 0, stress_pool: 0 },
        custom_state: {},
        last_interaction: now,
        session_start: now,
      });
      await emotionStore.flush(stateScopeKey, emotionStore.read(stateScopeKey)!);
    }
    const previousLastInteraction = emotionStore.read(stateScopeKey)?.last_interaction ?? null;
    const faultState = faultStore.get();
    const sessionIdForKernel = runContext.sessionId?.trim()
      || chatHistory.getOrCreateSession(
        previousLastInteraction,
        config.session_timeout_hours,
      );
    const proactiveRuntimeState = event.trigger === 'proactive_authorized' && runContext.userId && runContext.characterId
      ? await this.createBehaviorRuntimeStore({
        workspaceKey,
        workspacePath,
        characterId: runContext.characterId,
      }).getOrCreateState({
        tenant_id: workspaceKey,
        character_id: runContext.characterId,
        user_id: runContext.userId,
        session_id: sessionIdForKernel,
        domain_profile: effectiveDomainProfile,
      })
      : null;
    const creatorConsentRuntime = resolveCreatorConsentRuntimeInput(event.metadata);
    const domainPolicy = resolveDomainPolicy({
      domain_profile: effectiveDomainProfile,
      creator_consent: creatorConsentRuntime,
    });
    const domainPolicyAudit = buildDomainPolicyAudit({
      policy: domainPolicy,
      trigger: event.trigger,
    });
    const triggerDetails = event.trigger === 'system_event'
      ? {
          system_event: {
            subtype: resolveSystemEventSubtype(event.metadata),
          },
        }
      : event.trigger === 'social_notification'
        ? {
            social_notification: resolveSocialNotificationAudit(event.metadata),
          }
        : event.trigger === 'monetization_event'
          ? {
              monetization_event: {
                subtype: resolveMonetizationEventSubtype(event.metadata),
              },
            }
        : undefined;
    const kernelEntry = decideBehaviorKernelEntry({
      mode: config.behavior_kernel_entry_mode ?? 'off',
      public_life_side_effects_mode:
        config.behavior_public_life_side_effects_mode ?? 'inherit',
      trigger: event.trigger === 'heartbeat'
        ? 'heartbeat'
        : event.trigger as Parameters<typeof decideBehaviorKernelEntry>[0]['trigger'],
      runtime_state_available: Boolean(runContext.userId && runContext.characterId),
      planner_contract_available: event.trigger === 'proactive_authorized'
        ? typeof runBehaviorKernelLimitedProactiveEntry === 'function'
        : typeof runBehaviorKernelLimitedEntry === 'function',
      s2_execution_available: !(faultState.enabled && faultState.force_s2_degraded),
      policy_allows_entry: !(
        faultState.enabled
        && faultState.force_decision !== null
        && faultState.force_decision !== 'reply'
      ),
      state_integrity_safe: Boolean(runContext.userId) && (event.trigger !== 'user_message' || event.content.trim().length > 0),
      execution_reliability_safe: !(
        faultState.enabled
        && (faultState.force_s1_degraded || faultState.force_s2_degraded)
      ),
      proactive: event.trigger === 'proactive_authorized'
        ? {
          authorization_present:
            typeof event.metadata?.proactive_trigger === 'string'
            && typeof event.metadata?.proactive_reason === 'string'
            && typeof event.metadata?.proactive_confidence === 'number',
          runtime_policy_authorized: !domainPolicyAudit.boundary_blocked,
          consent_allowed: !domainPolicy.boundary_policy.require_creator_consent || creatorConsentRuntime !== null,
          await_stack_clear: !(
            proactiveRuntimeState?.await_contract.status === 'active'
            && proactiveRuntimeState.await_contract.target === 'user'
          ),
        }
        : undefined,
      domain_policy: domainPolicyAudit,
      trigger_details: triggerDetails,
    });
    const enrichedEvent: CoordinatorEvent = {
      ...event,
      metadata: {
        ...(event.metadata ?? {}),
        ...(goalStateBefore
          ? {
              goal_user_id: resolvedGoalUserId,
              goal_primary: goalStateBefore.primary_goal_id,
              goal_secondary: goalStateBefore.secondary_goal_id,
              goal_source: goalStateBefore.source,
              goal_primary_hint: goalStateBefore.primary_prompt_hint,
              goal_secondary_hint: goalStateBefore.secondary_prompt_hint,
            }
          : {}),
        kernel_entry: kernelEntry,
      },
    };
    // Create the runtime store once and reuse for pre-state, limited entry, and
    // post-state reads. Previously each created a new store + separate PG query.
    const sharedRuntimeStore = runContext.userId && runContext.characterId
      ? this.createBehaviorRuntimeStore({
          workspaceKey,
          workspacePath,
          characterId: runContext.characterId,
        })
      : null;

    let tracePreEventState: RuntimeState | null = null;
    if (
      kernelEntry.accepted
      && kernelEntry.capabilities?.state_update_allowed === true
      && sharedRuntimeStore
    ) {
      try {
        tracePreEventState = structuredClone(await sharedRuntimeStore.getOrCreateState({
          tenant_id: workspaceKey,
          character_id: runContext.characterId!,
          user_id: runContext.userId!,
          session_id: sessionIdForKernel,
          domain_profile: effectiveDomainProfile,
        }));
      } catch {
        tracePreEventState = null;
      }
    }
    if (kernelEntry.entry_mode === 'full' && tracePreEventState) {
      const requestOverlay = event.metadata?.request_behavior_overlay as Record<string, unknown> | undefined;
      const snapshot = buildFullPathContextSnapshot({
        requestOverlay: requestOverlay
          ? {
              relationship: requestOverlay.relationship as Record<string, unknown> | undefined,
              installed_skills: Array.isArray(requestOverlay.installed_skills)
                ? requestOverlay.installed_skills as string[]
                : [],
              active_scenario: (requestOverlay.active_scenario as Record<string, unknown> | null) ?? null,
              emotion_dials: (event.metadata?.emotion_dials as Record<string, unknown> | null) ?? null,
            }
          : undefined,
        runtimeState: tracePreEventState,
      });
      const behaviorRuntimeContext = buildBehaviorRuntimePromptContext(
        snapshot,
        (config.character_language ?? 'en') as 'zh' | 'en' | 'ja',
      );
      const promptLineCount = behaviorRuntimeContext
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .length;
      console.info(
        `[clawti-engine] full-path-context-built workspace=${workspaceKey} character=${runContext.characterId ?? 'unknown'} ` +
        `skills=${snapshot.request_overlay.installed_skills.length} ` +
        `scenario=${snapshot.request_overlay.active_scenario ? '1' : '0'} ` +
        `cognitive_modifiers=${snapshot.cognitive_modifiers.length} ` +
        `adult_domain=${snapshot.domain_extensions?.creator_adult ? '1' : '0'} ` +
        `prompt_lines=${promptLineCount}`,
      );
      enrichedEvent.metadata = {
        ...enrichedEvent.metadata,
        __prompt_runtime_supplement: behaviorRuntimeContext,
        __behavior_runtime_context: behaviorRuntimeContext,
        __full_path_context_snapshot: snapshot,
      };
    }
    if (kernelEntry.accepted === false) {
      const emotionSnapshot = emotionStore.read(stateScopeKey) ?? {
        current: makeEmotionState(0.5),
        baseline: makeEmotionState(0.5),
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        memory_pools: { attachment_pool: 0, stress_pool: 0 },
        custom_state: {},
        last_interaction: enrichedEvent.timestamp,
        session_start: enrichedEvent.timestamp,
      };

      return {
        trace_id: randomUUID(),
        decision: 'suppress',
        actions: [],
        reply: undefined,
        segments: [],
        delivery_mode: 'single',
        metrics: {
          timestamp: enrichedEvent.timestamp,
          trigger: enrichedEvent.trigger,
          duration_ms: 0,
          system1_ms: 0,
          system2_ms: 0,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: [],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
          degraded: false,
        },
        impulse: makeNeutralImpulse(),
        emotion: emotionSnapshot,
        system1: makeInternalOnlySystem1Output(
          enrichedEvent.trigger === 'social_notification'
            ? 'social_notification'
            : enrichedEvent.trigger === 'monetization_event'
              ? 'monetization_event'
              : enrichedEvent.trigger === 'fact_sync'
                ? 'system_event'
                : enrichedEvent.trigger === 'system_event'
                  ? 'system_event'
                  : 'user_message'
        ),
        kernel_entry: {
          ...kernelEntry,
          run_kind: runKind,
          debug_capability_level: debugCapabilityLevel,
          trigger_class: enrichedEvent.trigger,
          delivery_audit: buildKernelDeliveryAudit('dropped_before_delivery'),
        },
      };
    }

    const collectiveSnapshot = await loadCollectiveSnapshot(workspaceKey);

    // 6. Create Pipeline with PG stores (duck typing via `as any`)
    const pipeline = new Pipeline(
      config,
      wiStore as any,
      chatHistory as any,
      faultStore as any,
      structuredMemoryStore as any,
    );

    // 7. Write emotion_state.md and IMPULSE.md for Pipeline to read
    const currentSnapshot = emotionStore.read(stateScopeKey)!;
    this.writeEmotionStateMd(workspacePath, currentSnapshot);
    if (currentSnapshot.impulse_text) {
      fs.writeFileSync(path.join(workspacePath, 'IMPULSE.md'), currentSnapshot.impulse_text, 'utf-8');
    }

    // 8. Auto-close commitments from user message (before pipeline)
    maybeCloseCommitmentFromEvent(structuredMemoryStore, enrichedEvent);

    if (
      runContext.userId
      && (enrichedEvent.trigger === 'user_message' || enrichedEvent.trigger === 'direct_message')
    ) {
      await resetClawtiUnansweredProactiveBudget({
        workspace_key: workspaceKey,
        user_id: runContext.userId,
        timestamp: enrichedEvent.timestamp,
      });
    }

    if (isInternalOnlyMode(kernelEntry.entry_mode)) {
      const runtimeStore = runContext.userId && runContext.characterId
        ? this.createBehaviorRuntimeStore({
            workspaceKey,
            workspacePath,
            characterId: runContext.characterId,
          })
        : null;
      const triggerClass = enrichedEvent.trigger;
      const emotionSnapshot = emotionStore.read(stateScopeKey) ?? {
        current: makeEmotionState(0.5),
        baseline: makeEmotionState(0.5),
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        memory_pools: { attachment_pool: 0, stress_pool: 0 },
        custom_state: {},
        last_interaction: enrichedEvent.timestamp,
        session_start: enrichedEvent.timestamp,
      };
      let nextKernelEntry: typeof kernelEntry = {
        ...kernelEntry,
        run_kind: runKind,
        debug_capability_level: debugCapabilityLevel,
        trigger_class: triggerClass,
        system_event_subtype: kernelEntry.system_event_subtype,
        social_notification_audit: kernelEntry.social_notification_audit,
        monetization_event_subtype: kernelEntry.monetization_event_subtype,
        monetization_event_audit: kernelEntry.monetization_event_audit,
        delivery_audit: buildKernelDeliveryAudit('not_attempted'),
        ownership_audit: buildKernelOwnershipAudit(['time_sync'], true),
        failure_policy: null,
      };
      let system1Output = makeInternalOnlySystem1Output(
        triggerClass === 'social_notification'
          ? 'social_notification'
          : triggerClass === 'monetization_event'
            ? 'monetization_event'
            : 'system_event',
      );

      if (runtimeStore && runContext.userId && runContext.characterId) {
        try {
          const state = await runtimeStore.getOrCreateState({
            tenant_id: workspaceKey,
            character_id: runContext.characterId,
            user_id: runContext.userId,
            session_id: sessionIdForKernel,
            domain_profile: effectiveDomainProfile,
          });
          const synced = runTimeSync(state, { now: enrichedEvent.timestamp });
          await runtimeStore.saveState(synced.next_state);
        } catch {
          const failureDecision = resolveFailurePolicy({
            trigger: kernelEntry.entry_mode === 'scheduler_only'
            ? (triggerClass === 'heartbeat' ? 'heartbeat_tick' : 'cron')
            : triggerClass === 'fact_sync'
                ? 'fact_sync'
                : triggerClass === 'system_event'
                  ? 'system_event'
                  : triggerClass === 'social_notification'
                    ? 'social_notification'
                    : 'monetization_event',
            failure_node: 'TIME_SYNC_FAILED',
          });
          nextKernelEntry = {
            ...nextKernelEntry,
            failure_policy: buildKernelFailurePolicyAudit('TIME_SYNC_FAILED', failureDecision, 'time_sync'),
          };
        }
      }

      if (kernelEntry.entry_mode === 's1_only') {
        const system1StartedAt = Date.now();
        const resolvedSystem1 = await runInternalOnlySystem1({
          config,
          workspacePath,
          trigger: triggerClass === 'social_notification' ? 'social_notification' : 'system_event',
          content: enrichedEvent.content,
          wiEntries: wiStore.getAllEntries(),
          emotionState: emotionSnapshot.current,
        });
        if (resolvedSystem1) {
          system1Output = resolvedSystem1;
          const interpretation = mapLegacySystem1ToBehaviorInterpretation({
            trigger: triggerClass === 'social_notification' ? 'social_notification' : 'system_event',
            system1: resolvedSystem1,
            domain_policy: domainPolicy,
            eventContent: enrichedEvent.content,
          });
          nextKernelEntry = {
            ...nextKernelEntry,
            s1_audit: buildKernelS1Audit(interpretation, false),
          };
        } else {
          const failureDecision = resolveFailurePolicy({
            trigger: triggerClass === 'social_notification' ? 'social_notification' : 'system_event',
            failure_node: 'S1_TRANSPORT_FAILED',
            recovery_exhausted: true,
          });
          nextKernelEntry = {
            ...nextKernelEntry,
            failure_policy: buildKernelFailurePolicyAudit('S1_TRANSPORT_FAILED', failureDecision, 's1'),
          };
        }
        const system1Ms = Date.now() - system1StartedAt;
        return {
          trace_id: randomUUID(),
          decision: 'suppress',
          actions: [],
          metrics: {
            timestamp: enrichedEvent.timestamp,
            trigger: enrichedEvent.trigger,
            duration_ms: system1Ms,
            system1_ms: system1Ms,
            system2_ms: 0,
            emotion_delta: {},
            wi_activated: 0,
            wi_total: 0,
            actions: [],
            token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
            degraded: false,
          },
          impulse: makeNeutralImpulse(),
          emotion: emotionSnapshot,
          system1: system1Output,
          kernel_entry: nextKernelEntry,
        };
      }

      return {
        trace_id: randomUUID(),
        decision: 'suppress',
        actions: [],
        metrics: {
          timestamp: enrichedEvent.timestamp,
          trigger: enrichedEvent.trigger,
          duration_ms: 0,
          system1_ms: 0,
          system2_ms: 0,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: [],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
          degraded: false,
        },
        impulse: makeNeutralImpulse(),
        emotion: emotionSnapshot,
        system1: system1Output,
        kernel_entry: nextKernelEntry,
      };
    }

    // 9. Run the pipeline
    const pipelineStart = Date.now();
    const shouldExposeRawSystem2Chunks = !(
      hooks?.onSystem2Chunk
      && kernelEntry.accepted === true
      && kernelEntry.entry_mode === 'limited'
      && (
        enrichedEvent.trigger === 'user_message'
        || enrichedEvent.trigger === 'direct_message'
        || enrichedEvent.trigger === 'proactive_authorized'
      )
    );
    const result = await pipeline.run(
      enrichedEvent,
      shouldExposeRawSystem2Chunks ? hooks : undefined,
    );
    console.info(`[clawti-engine] pipeline.run: ${Date.now() - pipelineStart}ms`);
    result.kernel_entry = {
      ...kernelEntry,
      run_kind: runKind,
      debug_capability_level: debugCapabilityLevel,
      trigger_class: enrichedEvent.trigger,
    };
    if (
      enrichedEvent.trigger === 'social_notification'
      && result.kernel_entry?.accepted === true
      && result.kernel_entry.social_notification_audit?.visibility === 'visible'
    ) {
      applySocialNotificationDeliveryScope(
        result,
        result.kernel_entry.social_notification_audit.delivery_scope === 'none'
          ? 'single'
          : result.kernel_entry.social_notification_audit.delivery_scope,
      );
    }
    if (
      enrichedEvent.trigger === 'monetization_event'
      && result.kernel_entry?.accepted === true
      && result.kernel_entry.monetization_event_audit?.delivery_scope === 'single'
    ) {
      applyMonetizationEventDeliveryScope(result);
    }
    if (
      enrichedEvent.trigger === 'proactive_authorized'
      && result.kernel_entry?.accepted === false
      && result.kernel_entry.reject_reasons.includes('policy_blocked')
    ) {
      result.reply = undefined;
      result.actions = [];
    }

    const runtimeStore = runContext.characterId
      ? this.createBehaviorRuntimeStore({
          workspaceKey,
          workspacePath,
          characterId: runContext.characterId,
        })
      : null;
    let limitedDeliveryAttempt: ReturnType<typeof beginDeliveryAttempt> | null = null;
    let proactiveRetellingConsumption: { hook: any; retelling_hook_consumed: boolean } | null = null;
    if (
      result.kernel_entry?.accepted === true
      && result.kernel_entry.entry_mode === 'limited'
      && result.kernel_entry.capabilities?.state_update_allowed === true
      && runtimeStore
      && runContext.userId
      && runContext.characterId
      && (enrichedEvent.trigger === 'user_message' || enrichedEvent.trigger === 'direct_message')
    ) {
      const reactiveInterpretation = mapLegacySystem1ToBehaviorInterpretation({
        trigger: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
        system1: result.system1,
        eventContent: enrichedEvent.content,
      });
      const domainProfileForKernel = effectiveDomainProfile;
      const limitedPlan = await runBehaviorKernelLimitedEntry({
        runtimeStore,
        publicLifeStore: createPgPublicLifeStore({
          workspaceKey,
        }),
        tenant_id: workspaceKey,
        character_id: runContext.characterId,
        user_id: runContext.userId,
        session_id: sessionIdForKernel,
        domain_profile: domainProfileForKernel,
        event: {
          type: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
          content: enrichedEvent.content,
          timestamp: enrichedEvent.timestamp,
          runtime_relationship_context:
            enrichedEvent.metadata?.relationship_context
            && typeof enrichedEvent.metadata.relationship_context === 'object'
            && !Array.isArray(enrichedEvent.metadata.relationship_context)
              ? {
                  ...(enrichedEvent.metadata.relationship_context as Record<string, unknown>),
                }
              : undefined,
        },
        system1: result.system1,
        domain_policy: domainPolicy,
      });
      if (limitedPlan.status === 'drop') {
        result.reply = undefined;
        result.actions = [];
        result.kernel_entry = {
          ...result.kernel_entry,
          domain_policy: result.kernel_entry?.domain_policy
            ? {
                ...result.kernel_entry.domain_policy,
                boundary_blocked: true,
                boundary_reason: limitedPlan.boundary_reason,
              }
            : result.kernel_entry?.domain_policy,
          s1_audit: buildKernelS1Audit(reactiveInterpretation, result.metrics?.degraded === true),
          failure_policy: buildKernelFailurePolicyAudit('PRECHECK_FAILED', {
            strategy: 'DROP_AND_AUDIT',
            surface_structured_error: false,
            mark_degraded: false,
            continue_without_tool_result: false,
            audit_reason: 'hard_boundary_violation',
            allow_safe_template_fallback: false,
            allow_graceful_degraded_continue: false,
            cleanup: {
              prevent_ghost_await_contract: true,
              prevent_false_last_character_message_at: true,
              prevent_normal_s2_path: true,
              discard_staged_tool_result_context: true,
            },
          }, 'planner'),
          delivery_audit: buildKernelDeliveryAudit('dropped_before_delivery'),
          ownership_audit: buildKernelOwnershipAudit(limitedPlan.ownership_stages, true),
          limited_reply_enforcement: 'dropped',
          limited_reply_validation_errors: ['HARD_BOUNDARY_VIOLATION'],
          limited_s2_attempted: false,
          limited_s2_act_eligible: false,
          limited_s2_source: 'dropped',
        };
      } else {
        const normalizedCognitiveModifiers = materializeCognitiveModifierProposals(
          limitedPlan.plan.cognitive_modifier_proposals,
        );
        const normalizedPlan = {
          ...limitedPlan.plan,
          cognitive_modifier_proposals: normalizedCognitiveModifiers.accepted.map((item) => ({
            tag: item.tag,
            intensity: item.intensity,
            ttl_hours: item.ttl_hours,
            rationale: item.rationale,
          })),
        };
        const retellingContext = buildRetellingContextSummary({
          plan: normalizedPlan,
          decision_basis: limitedPlan.decision_basis,
          hook: limitedPlan.pending_retelling_hook,
        });
        const limitedS2 = await runLimitedS2Execution({
          state: limitedPlan.base_state,
          plan: normalizedPlan,
          situation_summary: `Latest user message: ${enrichedEvent.content}`,
          interpretation: reactiveInterpretation,
          domain_policy: domainPolicy,
          retelling_context: retellingContext,
          behavior_profile:
            ((preparedWorkspaceProfile?.cardData ?? null) as Record<string, unknown> | null)?.behavior_profile as Record<string, unknown> | undefined,
          cognitive_projection: result.system1?.cognitive_projection || undefined,
          system2Config: buildLimitedS2System2Config(config),
        });
        const candidateReply = resolveLimitedCandidateReply({
          resultReply: result.reply,
          limitedReply: limitedS2.reply,
          limitedEligible: limitedS2.eligible,
          faultState,
        });
        const candidateActions = candidateReply
          ? result.actions.map((action) =>
              action.type === 'reply'
                ? { ...action, content: candidateReply }
                : action,
            )
          : result.actions;
        const reactiveFailurePolicy = limitedS2.failure_reason
          ? resolveFailurePolicy({
              trigger: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
              failure_node: limitedS2.failure_reason,
              safe_template_fallback_enabled: true,
              safe_to_retry: false,
            })
          : null;
        const enforced = faultState.enabled && faultState.force_reply_text
          ? {
              reply: candidateReply,
              actions: candidateActions,
              enforcement: 'validated_passthrough' as const,
              validation_errors: [],
              limited_s2_attempted: limitedS2.attempted,
              limited_s2_act_eligible: limitedS2.eligible,
              limited_s2_source: 'generated' as const,
            }
          : enforceLimitedReply({
              reply: candidateReply,
              actions: candidateActions,
              plan: normalizedPlan,
              language: config.character_language,
              limited_s2_attempted: limitedS2.attempted,
              limited_s2_act_eligible: limitedS2.eligible,
              enforce_planner_delivery_style: limitedS2.eligible,
              on_failure: reactiveFailurePolicy?.allow_safe_template_fallback ? 'fallback' : undefined,
            });
        const reactiveEnforcementPolicy = reactiveFailurePolicy ?? (
          enforced.enforcement === 'safe_fallback' && enforced.validation_errors.length > 0
            ? resolveFailurePolicy({
                trigger: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
                failure_node: 'S2_CONSTRAINT_VIOLATION',
                safe_template_fallback_enabled: true,
                safe_to_retry: false,
              })
            : null
        );
        result.reply = enforced.reply;
        result.actions = enforced.actions;
        result.kernel_entry = {
          ...result.kernel_entry,
          s1_audit: buildKernelS1Audit(reactiveInterpretation, result.metrics?.degraded === true),
          failure_policy: reactiveEnforcementPolicy
            ? buildKernelFailurePolicyAudit(
                limitedS2.failure_reason ?? 'S2_CONSTRAINT_VIOLATION',
                reactiveEnforcementPolicy,
                's2',
              )
            : null,
          delivery_audit: buildKernelDeliveryAudit('not_attempted'),
          ownership_audit: buildKernelOwnershipAudit(limitedPlan.ownership_stages, true),
          tool_blueprint_audit: buildKernelToolBlueprintAudit(normalizedPlan),
          media_blueprint_audit: buildKernelMediaBlueprintAudit(normalizedPlan, false),
          cognitive_modifier_audit: buildKernelCognitiveModifierAudit(normalizedCognitiveModifiers),
          retelling_audit: retellingContext ? buildKernelRetellingAudit(retellingContext) : undefined,
          limited_reply_enforcement: enforced.enforcement,
          limited_reply_validation_errors: enforced.validation_errors,
          limited_s2_attempted: enforced.limited_s2_attempted,
          limited_s2_act_eligible: enforced.limited_s2_act_eligible,
          limited_s2_source: enforced.limited_s2_source,
        };

        const finalReplyText = typeof result.reply === 'string' && result.reply.trim().length > 0
          ? result.reply
          : (() => {
              const replyAction = result.actions.find((action) => action.type === 'reply');
              return replyAction && 'content' in replyAction ? replyAction.content : '';
            })();
        if (finalReplyText.trim().length > 0) {
          limitedDeliveryAttempt = beginDeliveryAttempt({
            state: limitedPlan.base_state,
            plan: normalizedPlan,
            created_at: enrichedEvent.timestamp,
            message_text: finalReplyText,
          });
        }
      }
    } else if (
      result.kernel_entry?.accepted === true
      && result.kernel_entry.entry_mode === 'limited'
      && result.kernel_entry.capabilities?.state_update_allowed === true
      && runtimeStore
      && runContext.userId
      && runContext.characterId
      && enrichedEvent.trigger === 'proactive_authorized'
    ) {
      const domainProfileForKernel = effectiveDomainProfile;
      const proactiveResult = await runBehaviorKernelLimitedProactiveEntry({
        runtimeStore,
        publicLifeStore: createPgPublicLifeStore({
          workspaceKey,
        }),
        tenant_id: workspaceKey,
        character_id: runContext.characterId,
        user_id: runContext.userId,
        session_id: sessionIdForKernel,
        domain_profile: domainProfileForKernel,
        event: {
          type: 'proactive_authorized',
          timestamp: enrichedEvent.timestamp,
        },
        interpretation: mapLegacySystem1ToBehaviorInterpretation({
          trigger: 'proactive_authorized',
          system1: result.system1,
          domain_policy: domainPolicy,
        }),
        domain_policy: domainPolicy,
      });
      if (proactiveResult.status === 'drop') {
        const hardBoundaryDrop = proactiveResult.drop_reason === 'HARD_BOUNDARY_VIOLATION';
        const plannerFailurePolicy = hardBoundaryDrop
          ? {
              strategy: 'DROP_AND_AUDIT' as const,
              surface_structured_error: false,
              mark_degraded: false,
              continue_without_tool_result: false,
              audit_reason: 'hard_boundary_violation',
              allow_safe_template_fallback: false,
              allow_graceful_degraded_continue: false,
              cleanup: {
                prevent_ghost_await_contract: true,
                prevent_false_last_character_message_at: true,
                prevent_normal_s2_path: true,
                discard_staged_tool_result_context: true,
              },
            }
          : resolveFailurePolicy({
              trigger: 'proactive_authorized',
              failure_node: 'PLANNER_FAILED',
            });
        result.reply = undefined;
        result.actions = [];
        result.kernel_entry = {
          ...result.kernel_entry,
          domain_policy: hardBoundaryDrop && result.kernel_entry?.domain_policy
            ? {
                ...result.kernel_entry.domain_policy,
                boundary_blocked: true,
                boundary_reason: proactiveResult.boundary_reason,
              }
            : result.kernel_entry?.domain_policy,
          s1_audit: buildKernelS1Audit(
            mapLegacySystem1ToBehaviorInterpretation({
              trigger: 'proactive_authorized',
              system1: result.system1,
              eventContent: enrichedEvent.content,
            }),
            result.metrics?.degraded === true,
          ),
          failure_policy: buildKernelFailurePolicyAudit(
            hardBoundaryDrop ? 'PRECHECK_FAILED' : 'PLANNER_FAILED',
            plannerFailurePolicy,
            'planner',
          ),
          delivery_audit: buildKernelDeliveryAudit('dropped_before_delivery'),
          ownership_audit: buildKernelOwnershipAudit(proactiveResult.ownership_stages, true),
          tool_blueprint_audit: proactiveResult.attempted_act_type
            ? buildKernelToolBlueprintAudit({
                tool_orchestration_blueprint: {
                  tool_needed: false,
                  tool_family: null,
                  goal_alignment: null,
                  user_visible: false,
                  blocking: false,
                },
              })
            : undefined,
          media_blueprint_audit: proactiveResult.attempted_act_type
            ? buildKernelMediaBlueprintAudit({
                media_payload_blueprint: {
                  enabled: false,
                  artifact_type: 'image',
                  delivery_presentation: 'in_character_message',
                  source_mode: 'asset_library',
                  artifact_intent: 'none',
                  caption_required: false,
                },
              }, false)
            : undefined,
          limited_reply_enforcement: 'dropped',
          limited_reply_validation_errors: mergeFailureAudit(
            [proactiveResult.drop_reason],
            plannerFailurePolicy.audit_reason,
          ),
          limited_s2_attempted: false,
          limited_s2_act_eligible: false,
          limited_s2_source: 'dropped',
        };
      } else {
        const limitedPlan = proactiveResult;
        const proactiveInterpretation = mapLegacySystem1ToBehaviorInterpretation({
          trigger: 'proactive_authorized',
          system1: result.system1,
          eventContent: enrichedEvent.content,
        });
        proactiveRetellingConsumption = {
          hook: proactiveResult.pending_retelling_hook,
          retelling_hook_consumed: proactiveResult.retelling_hook_consumption_pending,
        };
        const normalizedCognitiveModifiers = materializeCognitiveModifierProposals(
          limitedPlan.plan.cognitive_modifier_proposals,
        );
        const normalizedPlan = {
          ...limitedPlan.plan,
          cognitive_modifier_proposals: normalizedCognitiveModifiers.accepted.map((item) => ({
            tag: item.tag,
            intensity: item.intensity,
            ttl_hours: item.ttl_hours,
            rationale: item.rationale,
          })),
        };
        const retellingContext = buildRetellingContextSummary({
          plan: normalizedPlan,
          decision_basis: limitedPlan.decision_basis,
          hook: limitedPlan.pending_retelling_hook,
        });
        const limitedS2 = await runLimitedS2Execution({
          state: limitedPlan.base_state,
          plan: normalizedPlan,
          situation_summary: `Authorized proactive send: ${String(enrichedEvent.metadata?.proactive_trigger ?? 'unknown')}; reason: ${String(enrichedEvent.metadata?.proactive_reason ?? enrichedEvent.content)}`,
          interpretation: proactiveInterpretation,
          domain_policy: domainPolicy,
          retelling_context: retellingContext,
          behavior_profile:
            ((preparedWorkspaceProfile?.cardData ?? null) as Record<string, unknown> | null)?.behavior_profile as Record<string, unknown> | undefined,
          cognitive_projection: result.system1?.cognitive_projection || undefined,
          system2Config: buildLimitedS2System2Config(config),
        });
        const candidateReply = resolveLimitedCandidateReply({
          resultReply: result.reply,
          limitedReply: limitedS2.reply,
          limitedEligible: limitedS2.eligible,
          faultState,
        });
        const candidateActions = candidateReply
          ? result.actions.map((action) =>
              action.type === 'reply'
                ? { ...action, content: candidateReply }
                : action,
            )
          : result.actions;
        const allowGuestBootstrapSafeTemplate = enrichedEvent.metadata?.bootstrap_mode === 'guest_light';
        const proactiveFailurePolicy = limitedS2.failure_reason
          ? resolveFailurePolicy({
              trigger: 'proactive_authorized',
              failure_node: limitedS2.failure_reason,
              safe_template_fallback_enabled: allowGuestBootstrapSafeTemplate,
              safe_to_retry: false,
            })
          : null;
        const proactiveFailureNode = limitedS2.failure_reason ?? 'S2_CONSTRAINT_VIOLATION';
        const enforced = faultState.enabled && faultState.force_reply_text
          ? {
              reply: candidateReply,
              actions: candidateActions,
              enforcement: 'validated_passthrough' as const,
              validation_errors: [],
              limited_s2_attempted: limitedS2.attempted,
              limited_s2_act_eligible: limitedS2.eligible,
              limited_s2_source: 'generated' as const,
            }
          : enforceLimitedReply({
              reply: candidateReply,
              actions: candidateActions,
              plan: normalizedPlan,
              language: config.character_language,
              limited_s2_attempted: limitedS2.attempted,
              limited_s2_act_eligible: limitedS2.eligible,
              enforce_planner_delivery_style: limitedS2.eligible,
              on_failure: proactiveFailurePolicy?.allow_safe_template_fallback ? 'fallback' : 'drop',
            });
        const proactiveEnforcementPolicy = proactiveFailurePolicy ?? (
          enforced.enforcement === 'dropped' && enforced.validation_errors.length > 0
            ? resolveFailurePolicy({
                trigger: 'proactive_authorized',
                failure_node: 'S2_CONSTRAINT_VIOLATION',
                safe_template_fallback_enabled: true,
                safe_to_retry: false,
              })
            : null
        );
        result.reply = enforced.reply;
        result.actions = enforced.actions;
        result.kernel_entry = {
          ...result.kernel_entry,
          s1_audit: buildKernelS1Audit(proactiveInterpretation, result.metrics?.degraded === true),
          failure_policy: proactiveEnforcementPolicy
            ? buildKernelFailurePolicyAudit(proactiveFailureNode, proactiveEnforcementPolicy, 's2')
            : null,
          delivery_audit: buildKernelDeliveryAudit(
            enforced.enforcement === 'dropped' ? 'dropped_before_delivery' : 'not_attempted',
          ),
          ownership_audit: buildKernelOwnershipAudit(limitedPlan.ownership_stages, true),
          tool_blueprint_audit: buildKernelToolBlueprintAudit(normalizedPlan),
          media_blueprint_audit: buildKernelMediaBlueprintAudit(normalizedPlan, false),
          cognitive_modifier_audit: buildKernelCognitiveModifierAudit(normalizedCognitiveModifiers),
          retelling_audit: retellingContext ? buildKernelRetellingAudit(retellingContext) : undefined,
          limited_reply_enforcement: enforced.enforcement,
          limited_reply_validation_errors: mergeFailureAudit(
            enforced.validation_errors,
            proactiveEnforcementPolicy?.audit_reason ?? null,
          ),
          limited_s2_attempted: enforced.limited_s2_attempted,
          limited_s2_act_eligible: enforced.limited_s2_act_eligible,
          limited_s2_source: enforced.limited_s2_source,
        };

        const finalReplyText = typeof result.reply === 'string' && result.reply.trim().length > 0
          ? result.reply
          : (() => {
              const replyAction = result.actions.find((action) => action.type === 'reply');
              return replyAction && 'content' in replyAction ? replyAction.content : '';
            })();
        if (finalReplyText.trim().length > 0) {
          limitedDeliveryAttempt = beginDeliveryAttempt({
            state: limitedPlan.base_state,
            plan: normalizedPlan,
            created_at: enrichedEvent.timestamp,
            message_text: finalReplyText,
          });
        }
      }
    }

    // 10. Ingest update_memory actions from pipeline results
    ingestUpdateMemoryActions(structuredMemoryStore, result.actions, enrichedEvent.timestamp);

    // 11. Extract delivery segments (one-send multi-touch metadata)
    const dispatcher = new ActionDispatcher(workspacePath);
    dispatcher.registerAdapter(new DeliveryAdapter());
    const dispatchResult = await dispatcher.dispatch(result.actions);
    for (const dr of dispatchResult.results) {
      if (dr.success && dr.payload && 'segments' in (dr.payload as object)) {
        const deliveryPayload = dr.payload as DeliveryPayload;
        if (deliveryPayload.segments) {
          result.segments = deliveryPayload.segments;
          result.delivery_mode = deliveryPayload.delivery_mode;
          result.artifact_bundle = deliveryPayload.artifact_bundle ?? null;
          if (result.kernel_entry?.media_blueprint_audit && result.artifact_bundle) {
            result.kernel_entry.media_blueprint_audit = {
              ...result.kernel_entry.media_blueprint_audit,
              execution_status: 'artifact_bundle_staged',
            };
          }
          break;
        }
      }
    }

    if (limitedDeliveryAttempt && dispatchResult.success && runtimeStore) {
      const committed = commitDeliveryAttempt(limitedDeliveryAttempt, {
        committed_at: enrichedEvent.timestamp,
      });
      await runtimeStore.saveState(committed.next_state);
      if (result.kernel_entry?.ownership_audit) {
        result.kernel_entry.ownership_audit = buildKernelOwnershipAudit(
          [...result.kernel_entry.ownership_audit.stages, 'delivery_commit'],
          true,
        );
      }
      if (result.kernel_entry) {
        result.kernel_entry.delivery_audit = buildKernelDeliveryAudit('committed');
      }
      if (proactiveRetellingConsumption) {
        await recordLimitedRetellingHookConsumption({
          store: createPgPublicLifeStore({
            workspaceKey,
          }),
          hook: proactiveRetellingConsumption.hook,
          retelling_hook_consumed: proactiveRetellingConsumption.retelling_hook_consumed,
        });
      }
    } else if (limitedDeliveryAttempt && !dispatchResult.success && result.kernel_entry) {
      result.kernel_entry.delivery_audit = buildKernelDeliveryAudit('failed');
    }

    // 12. Post-run: flush updated emotion state (+ impulse) back to PG
    const { EmotionStateStore } = await import('../emotion-state.js');
    const fileStore = new EmotionStateStore();
    const updatedSnapshot = fileStore.read(workspacePath);
    if (updatedSnapshot) {
      // Persist IMPULSE.md content in the emotion snapshot so it survives between requests
      try {
        const impulseMdContent = fs.readFileSync(path.join(workspacePath, 'IMPULSE.md'), 'utf-8');
        if (impulseMdContent) {
          updatedSnapshot.impulse_text = impulseMdContent;
        }
      } catch {
        // IMPULSE.md not written this turn (e.g. decision was suppress with no S1) — keep previous
        const prev = emotionStore.read(stateScopeKey);
        if (prev?.impulse_text) {
          updatedSnapshot.impulse_text = prev.impulse_text;
        }
      }
      await emotionStore.flush(stateScopeKey, updatedSnapshot);
      this.emotionCache.set(stateScopeKey, {
        data: updatedSnapshot,
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    this.structuredMemoryCache.set(stateScopeKey, {
      data: structuredMemoryStore.exportSnapshot(),
      expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
    });

    const proposedSessionId = chatHistory.getOrCreateSession(
      previousLastInteraction,
      config.session_timeout_hours,
    );
    const assistantTimestamp = new Date().toISOString();
    let persistedSessionId = proposedSessionId;
    const resolvedAssistantDisplaySegments = result.display_segments ?? null;
    const resolvedAssistantSegmentSource = result.display_segment_source ?? null;
    if (
      result.reply
      && result.metrics
      && typeof result.metrics.first_visible_token_ms !== 'number'
      && typeof result.metrics.duration_ms === 'number'
    ) {
      // Non-stream product routes do not reveal any assistant text until the full JSON body lands.
      // On that transport path, time-to-first-visible-token collapses to total response duration.
      result.metrics.first_visible_token_ms = result.metrics.duration_ms;
    }
    if (runContext.userId) {
      try {
        persistedSessionId = await this.persistChatTurn({
          workspaceKey,
          userId: runContext.userId,
          sessionId: proposedSessionId,
          sessionTimeoutHours: config.session_timeout_hours,
          userMessage: enrichedEvent.content,
          userTimestamp: enrichedEvent.timestamp,
          assistantMessage: result.reply ?? null,
          assistantTimestamp,
          assistantModel: config.system2_model,
          assistantDisplaySegments: resolvedAssistantDisplaySegments,
          inputTokens: result.metrics?.token_usage?.s2_in ?? null,
          outputTokens: result.metrics?.token_usage?.s2_out ?? null,
          traceId: result.trace_id ?? null,
        });
      } catch (error) {
        console.warn(
          `[clawti-engine] chat persistence skipped for workspace=${workspaceKey} user=${runContext.userId} session=${proposedSessionId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    const cachedHistoryMessages = chatHistory.getCachedMessages(workspaceKey);
    const nextHistory = [
      ...cachedHistoryMessages,
      {
        id: cachedHistoryMessages.length,
        session_id: persistedSessionId,
        role: 'user',
        content: enrichedEvent.content,
        timestamp: enrichedEvent.timestamp,
      },
    ];
    if (result.reply) {
      nextHistory.push({
        id: nextHistory.length,
        session_id: persistedSessionId,
        role: 'assistant',
        content: result.reply,
        timestamp: assistantTimestamp,
      });
    }

    const cacheLimit = this.baseConfig.history_limit ?? 50;
    this.chatHistoryCache.set(historyCacheKey, {
      data: nextHistory.slice(-cacheLimit),
      expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
    });

    if (goalStore && resolvedGoalUserId) {
      const goalUpdate = goalStore.applyEvent(resolvedGoalUserId, {
        trigger: enrichedEvent.trigger,
        timestamp: enrichedEvent.timestamp,
        metadata: enrichedEvent.metadata,
      });
      result.goal_runtime = {
        user_id: resolvedGoalUserId,
        before: goalUpdate.before_active,
        after: goalUpdate.active,
        switched_to_baseline: goalUpdate.switched_to_baseline,
        secondary_disabled: goalUpdate.secondary_disabled,
        transition: goalUpdate.transition,
      };
      await flushGoalWorkspace(goalScope);
    }

    if (
      result.kernel_entry?.accepted === true
      && result.kernel_entry.capabilities?.public_life_side_effects_allowed === true
      && runContext.userId
      && runContext.characterId
      && (enrichedEvent.trigger === 'user_message' || enrichedEvent.trigger === 'direct_message')
      && runtimeStore
    ) {
      try {
        result.public_life_bridge = await runBehaviorPublicLifeBridgeImpl({
          runtimeStore,
          publicLifeStore: createPgPublicLifeStore({
            workspaceKey,
          }),
          payload: {
            tenant_id: workspaceKey,
            character_id: runContext.characterId,
            user_id: runContext.userId,
            session_id: persistedSessionId,
            domain_profile: effectiveDomainProfile,
            commissioning_state: 'provisional_active',
            event: {
              type: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
              content: enrichedEvent.content,
              timestamp: enrichedEvent.timestamp,
            },
            s1_output: mapLegacySystem1ToBehaviorInterpretation({
              trigger: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
              system1: result.system1,
              eventContent: enrichedEvent.content,
            }),
          },
        });
      } catch (error) {
        console.warn(
          `[clawti-engine] public-life bridge skipped for workspace=${workspaceKey}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    if (
      runContext.userId
      && (enrichedEvent.trigger === 'user_message' || enrichedEvent.trigger === 'direct_message')
    ) {
      await appendCollectiveEvent({
        workspace_key: workspaceKey,
        actor_user_id: runContext.userId,
        event_type: 'chat_turn_summary',
        visibility: 'workspace',
        payload: {
          collective_snapshot_version: collectiveSnapshot.version,
          domain_profile: effectiveDomainProfile,
          kernel_entry_mode: result.kernel_entry?.entry_mode ?? null,
          goal_transition_reason: result.goal_runtime?.transition?.reason ?? null,
          public_life_bridge_executed: Boolean(result.public_life_bridge),
        },
      });
    }

    if (result.trace_id) {
      let fullPathEvidence: FullPathEvidenceSnapshot | undefined;
      if (kernelEntry.entry_mode === 'full' && sharedRuntimeStore) {
        let behaviorStatePost: RuntimeState | null = null;
        try {
          behaviorStatePost = structuredClone(await sharedRuntimeStore.getOrCreateState({
            tenant_id: workspaceKey,
            character_id: runContext.characterId!,
            user_id: runContext.userId!,
            session_id: sessionIdForKernel,
            domain_profile: effectiveDomainProfile,
          }));
        } catch {
          behaviorStatePost = null;
        }
        const traceCardData =
          (preparedWorkspaceProfile?.cardData ?? null) as unknown as Record<string, unknown> | null;
        fullPathEvidence = {
          request_overlay: enrichedEvent.metadata?.request_behavior_overlay as Record<string, unknown> ?? null,
          behavior_state_pre: tracePreEventState,
          behavior_state_post: behaviorStatePost,
          card_authoring_metadata: {
            behavior_profile: (traceCardData?.behavior_profile as Record<string, unknown> | null | undefined) ?? null,
            custom_emotions: traceCardData?.behavioral_engine
              && typeof traceCardData.behavioral_engine === 'object'
              ? (((traceCardData.behavioral_engine as Record<string, unknown>).custom_emotions as Record<string, unknown> | null) ?? null)
              : null,
          },
          prompt_context: {
            behavior_runtime_context:
              typeof enrichedEvent.metadata?.__behavior_runtime_context === 'string'
                ? enrichedEvent.metadata.__behavior_runtime_context
                : null,
            social_context: null,
          },
          delivery_projection: {
            segment_source: resolvedAssistantSegmentSource,
            display_segments: resolvedAssistantDisplaySegments,
          },
        };
        if (config.field_audit_mode && config.field_audit_mode !== 'off') {
          const fieldAudit = buildFieldAuditReport({
            mode: config.field_audit_mode,
            eventTimestamp: enrichedEvent.timestamp,
            requestOverlay: fullPathEvidence.request_overlay ?? null,
            behaviorStatePre: tracePreEventState,
            behaviorStatePost,
            promptContext: fullPathEvidence.prompt_context ?? null,
            system1: (result.system1 as unknown as Record<string, unknown>) ?? null,
            cardData: traceCardData,
            metrics: (result.metrics as unknown as Record<string, unknown>) ?? null,
            displaySegments: resolvedAssistantDisplaySegments ?? null,
            displaySegmentSource: resolvedAssistantSegmentSource ?? null,
          });
          fullPathEvidence.field_audit = fieldAudit;
          fullPathEvidence.consumed_fields = fieldAudit.witnesses
            .filter((witness) => witness.consumed_by.length > 0)
            .map((witness) => witness.field);
          if (config.field_audit_log_to_stdout) {
            for (const line of formatFieldAuditLogLines(fieldAudit)) {
              console.info(line);
            }
          }
        }
      }
      const traceWriter = new TraceWriter(workspacePath);
      traceWriter.patchById(result.trace_id, {
        trace_version: 2,
        run_kind: runKind,
        debug_capability_level: debugCapabilityLevel,
        stage_envelope: buildBehaviorTraceStageEnvelope({
          result,
          enrichedEvent,
          limitedPlan: null,
          traceContext: {
            pre_event_state: tracePreEventState,
          },
          fullPathEvidence,
        }),
        actions: result.actions,
        action_types: result.actions.map((action) => action.type),
        reply: result.reply ?? null,
        kernel_entry: result.kernel_entry,
        goal_runtime: result.goal_runtime,
        public_life_bridge: result.public_life_bridge,
      });
      const traceRecord = traceWriter.getById(result.trace_id);
      await persistClawtiObservability({
        workspaceKey,
        traceId: result.trace_id ?? null,
        metrics: result.metrics ?? null,
        traceRecord,
      });
    } else {
      await persistClawtiObservability({
        workspaceKey,
        traceId: null,
        metrics: result.metrics ?? null,
        traceRecord: null,
      });
    }

    return result;
  }

  async getBehaviorRuntimeState(input: {
    workspace_key: string;
    character_id: string;
    user_id: string;
    session_id: string;
    domain_profile: DomainProfile;
  }): Promise<RuntimeState> {
    return this.withWorkspaceLease(
      input.workspace_key,
      async (workspacePath) => {
        const store = this.createBehaviorRuntimeStore({
          workspaceKey: input.workspace_key,
          workspacePath,
          characterId: input.character_id,
        });
        return store.getOrCreateState(
          this.resolveBehaviorIdentity({
            workspaceKey: input.workspace_key,
            characterId: input.character_id,
            userId: input.user_id,
            sessionId: input.session_id,
            domainProfile: input.domain_profile,
          }),
        );
      },
    );
  }

  async listChatSessions(input: {
    workspace_key: string;
    user_id: string;
    limit?: number;
  }): Promise<Array<{
    session_id: string;
    last_message: string;
    message_count: number;
  }>> {
    const limit = Number.isFinite(input.limit) && (input.limit ?? 0) > 0
      ? Math.trunc(input.limit!)
      : 20;
    const rows = await clawtiQuery<{
      session_id: string;
      last_message: string;
      message_count: string | number;
    }>(
      `SELECT c.id::text AS session_id,
              MAX(m.created_at)::text AS last_message,
              COUNT(m.id)::int AS message_count
       FROM clawti.vibe_conversation c
       JOIN clawti.vibe_agent a ON a.id = c.agent_id
       JOIN clawti.vibe_message m ON m.conversation_id = c.id
       WHERE a.workspace_key = $1
         AND c.user_id = $2
         AND c.status = 'active'
       GROUP BY c.id
       ORDER BY MAX(m.created_at) DESC
       LIMIT $3`,
      [input.workspace_key, input.user_id, limit],
    );

    return rows.map((row) => ({
      session_id: row.session_id,
      last_message: row.last_message,
      message_count: Number(row.message_count) || 0,
    }));
  }

  async getChatHistory(input: {
    workspace_key: string;
    user_id: string;
    session_id?: string;
    limit?: number;
  }): Promise<ChatMessage[]> {
    const limit = Number.isFinite(input.limit) && (input.limit ?? 0) > 0
      ? Math.trunc(input.limit!)
      : 50;
    const sessionId = input.session_id?.trim();
    const sessionClause = sessionId ? 'AND c.id = $4' : '';
    const params: unknown[] = sessionId
      ? [input.workspace_key, input.user_id, limit, sessionId]
      : [input.workspace_key, input.user_id, limit];

    const rows = await clawtiQuery<{
      message_id: string;
      session_id: string;
      role: string;
      content: string;
      created_at: string;
    }>(
      `SELECT m.id::text AS message_id,
              c.id::text AS session_id,
              m.role,
              m.content,
              m.created_at::text AS created_at
       FROM clawti.vibe_message m
       JOIN clawti.vibe_conversation c ON c.id = m.conversation_id
       JOIN clawti.vibe_agent a ON a.id = c.agent_id
       WHERE a.workspace_key = $1
         AND c.user_id = $2
         AND c.status = 'active'
         ${sessionClause}
       ORDER BY m.created_at DESC,
                CASE WHEN m.role = 'assistant' THEN 0 ELSE 1 END ASC
       LIMIT $3`,
      params,
    );

    return rows.reverse().map((row, index) => ({
      id: index,
      session_id: row.session_id,
      role: row.role,
      content: row.content,
      timestamp: row.created_at,
    }));
  }

  async getDebugStateSnapshot(input: {
    workspace_key: string;
    user_id: string;
  }): Promise<{
    emotion: EmotionSnapshot | null;
    impulse: string | null;
    wi_total: number;
    card: unknown;
    preset: unknown;
    session: { session_id: string; last_message: string; message_count: number } | null;
  }> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.withWorkspaceLease(
      {
        workspaceKey: input.workspace_key,
        userId: input.user_id,
      },
      async (workspacePath) => {
        const emotionStore = new ClawtiEmotionStatePgStoreAsync();
        const wiStore = new ClawtiWIStorePgSync(input.workspace_key);
        await Promise.all([
          emotionStore.preload(stateScopeKey),
          wiStore.preload(),
        ]);

        let card: unknown = null;
        try {
          card = JSON.parse(
            fs.readFileSync(path.join(workspacePath, 'internal', 'card-data.json'), 'utf-8'),
          );
        } catch {
          card = null;
        }

        // Read impulse from PG emotion snapshot (persisted via impulse_text field)
        const impulse = emotionStore.read(stateScopeKey)?.impulse_text ?? null;

        const sessions = await this.listChatSessions({
          workspace_key: input.workspace_key,
          user_id: input.user_id,
          limit: 1,
        });

        return {
          emotion: emotionStore.read(stateScopeKey) ?? null,
          impulse,
          wi_total: wiStore.getAllEntries().length,
          card,
          preset: null,
          session: sessions[0] ?? null,
        };
      },
    );
  }

  async getFaultInjectionState(input: {
    workspace_key: string;
    user_id?: string;
  }): Promise<FaultInjectionState> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.workspaceQueue.run(stateScopeKey, async () => {
      const store = await this.loadFaultStore(input.workspace_key, input.user_id);
      return store.get();
    });
  }

  async setFaultInjectionState(input: {
    workspace_key: string;
    user_id?: string;
    reset?: boolean;
    patch?: Partial<FaultInjectionState>;
  }): Promise<FaultInjectionState> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.workspaceQueue.run(stateScopeKey, async () => {
      const store = await this.loadFaultStore(input.workspace_key, input.user_id);
      const state = input.reset
        ? await store.reset()
        : await store.set(input.patch ?? {});
      this.setFaultCache(stateScopeKey, state);
      return state;
    });
  }

  async applyFaultPreset(input: {
    workspace_key: string;
    user_id?: string;
    preset: FaultPreset;
  }): Promise<FaultInjectionState> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.workspaceQueue.run(stateScopeKey, async () => {
      const store = await this.loadFaultStore(input.workspace_key, input.user_id);
      const state = input.preset.id === 'normal'
        ? await store.reset()
        : await store.replace({
            ...DEFAULT_FAULTS,
            ...input.preset.patch,
          });
      this.setFaultCache(stateScopeKey, state);
      return state;
    });
  }

  async getReplyTestMode(input: {
    workspace_key: string;
    user_id?: string;
  }): Promise<ReturnType<typeof buildReplyModePayload>> {
    const faults = await this.getFaultInjectionState(input);
    return buildReplyModePayload(faults);
  }

  async setReplyTestMode(input: {
    workspace_key: string;
    user_id?: string;
    mode: ReplyTestMode;
    canned_text?: string;
  }): Promise<ReturnType<typeof buildReplyModePayload>> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.workspaceQueue.run(stateScopeKey, async () => {
      const store = await this.loadFaultStore(input.workspace_key, input.user_id);
      const faults = await store.replace(
        buildReplyModeFaultState(input.mode, input.canned_text),
      );
      this.setFaultCache(stateScopeKey, faults);
      return buildReplyModePayload(faults);
    });
  }

  async getStructuredMemorySnapshot(input: {
    workspace_key: string;
    user_id?: string;
    fact_limit?: number;
    episode_limit?: number;
    affective_limit?: number;
    commitment_limit?: number;
    include_expired_facts?: boolean;
    mark_episode_recalled?: boolean;
    now_iso?: string;
  }): Promise<StructuredMemorySnapshot> {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.withStructuredMemoryStore(
      stateScopeKey,
      (store) => store.getStructuredSnapshot({
        factLimit: input.fact_limit,
        episodeLimit: input.episode_limit,
        affectiveLimit: input.affective_limit,
        commitmentLimit: input.commitment_limit,
        includeExpiredFacts: input.include_expired_facts,
        markEpisodeRecalled: input.mark_episode_recalled,
        nowIso: input.now_iso,
      }),
    );
  }

  async getStructuredMemoryPersistStats(input: {
    workspace_key: string;
    user_id?: string;
  }) {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.withStructuredMemoryStore(
      stateScopeKey,
      (store) => store.getPersistStats(),
    );
  }

  async resetStructuredMemoryPersistStats(input: {
    workspace_key: string;
    user_id?: string;
  }) {
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    return this.withStructuredMemoryStore(
      stateScopeKey,
      (store) => store.resetPersistStats(),
    );
  }

  async listCommitments(input: {
    workspace_key: string;
    status?: CommitmentMemory['status'] | 'all';
    limit?: number;
  }) {
    return this.withStructuredMemoryStore(
      input.workspace_key,
      (store) => store.listCommitments({
        status: input.status,
        limit: input.limit,
      }),
    );
  }

  async setCommitmentStatus(input: {
    workspace_key: string;
    id: number;
    status: CommitmentMemory['status'];
    completed_at?: string;
  }): Promise<CommitmentMemory | null> {
    return this.withStructuredMemoryStore(
      input.workspace_key,
      (store) => {
        const updated = store.setCommitmentStatus(
          input.id,
          input.status,
          input.completed_at,
        );
        if (!updated) return null;
        return store.getCommitmentById(input.id);
      },
    );
  }

  async getGoalState(input: {
    workspace_key: string;
    user_id: string;
  }): Promise<GoalUserState> {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) =>
      withPgBackedGoalRuntimeStore(
        this.goalScope({ workspaceKey: input.workspace_key, workspacePath }),
        (store) => store.getUserState(input.user_id),
      ));
  }

  async getGoalAudit(input: {
    workspace_key: string;
    user_id: string;
    query?: GoalAuditQuery;
  }) {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) =>
      withPgBackedGoalRuntimeStore(
        this.goalScope({ workspaceKey: input.workspace_key, workspacePath }),
        (store) => store.getUserAudit(input.user_id, input.query),
      ));
  }

  async setMissionGoals(input: {
    workspace_key: string;
    user_id: string;
    mission: { primary_goal_id: string; secondary_goal_id?: string };
  }): Promise<GoalUserState> {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) =>
      withPgBackedGoalRuntimeStore(
        this.goalScope({ workspaceKey: input.workspace_key, workspacePath }),
        (store) => store.setMission(input.user_id, input.mission),
      ));
  }

  async clearMissionGoals(input: {
    workspace_key: string;
    user_id: string;
  }): Promise<GoalUserState> {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) =>
      withPgBackedGoalRuntimeStore(
        this.goalScope({ workspaceKey: input.workspace_key, workspacePath }),
        (store) => store.clearMission(input.user_id),
      ));
  }

  async swapMissionGoals(input: {
    workspace_key: string;
    user_id: string;
  }): Promise<GoalSwapResult> {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) =>
      withPgBackedGoalRuntimeStore(
        this.goalScope({ workspaceKey: input.workspace_key, workspacePath }),
        (store) => store.swapMissionGoals(input.user_id),
      ));
  }

  async getGoalConfig(input: {
    workspace_key: string;
  }): Promise<{
    path: string;
    file_exists: boolean;
    config: GoalConfig;
  }> {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) => {
      await hydrateGoalWorkspace(this.goalScope({
        workspaceKey: input.workspace_key,
        workspacePath,
      }));
      return {
        path: goalConfigPath(workspacePath),
        file_exists: true,
        config: readGoalConfigFromFile(workspacePath),
      };
    });
  }

  async validateGoalConfig(input: {
    raw: unknown;
  }): Promise<{
    config: GoalConfig;
    warnings: string[];
  }> {
    return validateGoalConfig(input.raw);
  }

  async saveGoalConfig(input: {
    workspace_key: string;
    raw: unknown;
  }): Promise<{
    path: string;
    file_exists: boolean;
    config: GoalConfig;
    warnings: string[];
  }> {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) => {
      const validated = validateGoalConfig(input.raw);
      const scope = this.goalScope({
        workspaceKey: input.workspace_key,
        workspacePath,
      });
      await saveGoalConfig(scope, validated.config);
      return {
        path: goalConfigPath(workspacePath),
        file_exists: true,
        config: validated.config,
        warnings: validated.warnings,
      };
    });
  }

  async getGoalInfluence(input: {
    workspace_key: string;
    user_id: string;
    language?: 'zh' | 'en' | 'ja';
  }) {
    return this.withWorkspaceLease(input.workspace_key, async (workspacePath) =>
      withPgBackedGoalRuntimeStore(
        this.goalScope({ workspaceKey: input.workspace_key, workspacePath }),
        (store) => store.getActiveProactiveInfluence(
          input.user_id,
          input.language ?? this.baseConfig.character_language ?? 'en',
        ),
      ));
  }

  async listProactiveMessages(input: {
    workspace_key: string;
    user_id?: string;
    unread_only?: boolean;
    limit?: number;
  }): Promise<ProactiveMessage[]> {
    return listClawtiProactiveMessages(input);
  }

  async getProactiveStatus(input: {
    workspace_key: string;
    user_id?: string;
  }): Promise<ProactiveStatus> {
    return getClawtiProactiveStatus(input);
  }

  async enqueueProactiveMessage(input: {
    workspace_key: string;
    user_id?: string;
    message: Omit<ProactiveMessage, 'id' | 'createdAt' | 'isRead' | 'isMuted'>;
  }): Promise<ProactiveMessage> {
    return enqueueClawtiProactiveMessage(input);
  }

  async markProactiveMessageRead(input: {
    workspace_key: string;
    user_id?: string;
    id: string;
  }): Promise<boolean> {
    return markClawtiProactiveRead(input);
  }

  async muteProactiveMessage(input: {
    workspace_key: string;
    user_id?: string;
    id: string;
  }): Promise<boolean> {
    return muteClawtiProactiveMessage(input);
  }

  async setProactiveTyping(input: {
    workspace_key: string;
    user_id?: string;
    typing: boolean;
  }): Promise<void> {
    await setClawtiProactiveTyping(input);
  }

  private async getProactiveCharacterSettings(input: {
    workspace_key: string;
    locale?: 'zh' | 'en' | 'ja';
  }): Promise<{
    enabled: boolean;
    expressiveness: number;
    stages: import('../../card-import/mapper.js').ProactiveStage[] | null;
  }> {
    const cacheKey = this.resolveLocalizedStaticCacheKey(
      input.workspace_key,
      input.locale,
    );
    let profile = this.getPreparedWorkspaceProfile(
      input.workspace_key,
      input.locale,
    );
    if (!profile) {
      profile = await loadClawtiWorkspaceProfile(
        input.workspace_key,
        input.locale,
      );
      if (profile) {
        this.cardDataCache.set(cacheKey, {
          data: profile,
          expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
        });
      }
    }

    const cardData = asJsonObject(profile?.cardData);
    const agentMetadata = asJsonObject(profile?.agentMetadata);
    const metadataProactive = asJsonObject(agentMetadata?.proactive);
    const metadataEmotion = asJsonObject(agentMetadata?.emotion);
    const emotionDials = asJsonObject(cardData?.emotion_dials);

    const enabled =
      asBoolean(cardData?.proactive_enabled)
      ?? asBoolean(metadataProactive?.enabled)
      ?? false;
    const expressiveness = clampPercentage(
      asNumber(emotionDials?.expressiveness)
        ?? asNumber(metadataEmotion?.expressiveness),
      50,
    );

    const rawStages = Array.isArray(cardData?.proactive_stages) ? cardData.proactive_stages : null;
    const stages = rawStages
      ? (rawStages as Array<Record<string, unknown>>).map((s) => ({
          minTurns: typeof s.minTurns === 'number' ? s.minTurns : 0,
          maxTurns: typeof s.maxTurns === 'number' ? s.maxTurns : null,
          silenceMinutes: typeof s.silenceMinutes === 'number' ? s.silenceMinutes : 30,
          theme: typeof s.theme === 'string' ? s.theme : undefined,
          tone: typeof s.tone === 'string' ? s.tone : undefined,
        }))
      : null;

    return {
      enabled,
      expressiveness,
      stages,
    };
  }

  async runProactiveCheck(input: {
    workspace_key: string;
    user_id: string;
    character_id: string;
    request?: ProactiveEvaluateInput;
  }): Promise<{
    status: 'disabled' | 'skipped' | 'generated';
    reason?: string;
    settings: {
      enabled: boolean;
      expressiveness: number;
      minExpressiveness: number;
    };
    evaluation?: ProactiveEvaluateResult;
    message?: ProactiveMessage;
  }> {
    const responseLocale = input.request?.response_locale;
    const bootstrapMode = input.request?.bootstrap_mode;
    const settings = await this.getProactiveCharacterSettings({
      workspace_key: input.workspace_key,
      locale: responseLocale,
    });
    const resultSettings = {
      enabled: settings.enabled,
      expressiveness: settings.expressiveness,
      minExpressiveness: MIN_PROACTIVE_EXPRESSIVENESS,
    };

    if (!settings.enabled) {
      return {
        status: 'disabled',
        reason: 'proactive_disabled',
        settings: resultSettings,
      };
    }

    if (settings.expressiveness < MIN_PROACTIVE_EXPRESSIVENESS) {
      return {
        status: 'disabled',
        reason: 'expressiveness_below_threshold',
        settings: resultSettings,
      };
    }

    const evaluation = await this.evaluateProactiveNow({
      workspace_key: input.workspace_key,
      user_id: input.user_id,
      request: input.request,
    });

    const runtimeState = await getClawtiProactiveRuntimeState(
      input.workspace_key,
      input.user_id,
    );

    if (!evaluation.winner.fired || evaluation.winner.suggestedAction !== 'message') {
      return {
        status: 'skipped',
        reason: evaluation.winner.reason,
        settings: resultSettings,
        evaluation,
      };
    }

    const unansweredBudget = applyUnansweredBudgetSuppression({
      runtimeState,
      nowIso: evaluation.now_iso,
      bootstrapMode,
    });
    if (!unansweredBudget.allowed) {
      return {
        status: 'skipped',
        reason: unansweredBudget.reason,
        settings: resultSettings,
        evaluation,
      };
    }

    await setClawtiProactiveTyping({
      workspace_key: input.workspace_key,
      user_id: input.user_id,
      typing: true,
    });

    try {
      let successfulEngineResult:
        | Awaited<ReturnType<AlanBotEngine['run']>>
        | null = null;
      // Stage enrichment: resolve stage from turn_count for idle triggers (not guest bootstrap)
      const turnCount = input.request?.turn_count;
      const resolvedStage =
        evaluation.winner.type === 'idle'
        && bootstrapMode !== 'guest_light'
        && settings.stages
        && typeof turnCount === 'number'
          ? resolveProactiveStage(settings.stages, turnCount)
          : null;

      const stageContent = resolvedStage
        ? ` [Stage:${resolvedStage.theme ?? 'default'}${resolvedStage.tone ? `,tone=${resolvedStage.tone}` : ''}]`
        : '';

      const proactiveEvent = {
        trigger: 'proactive_authorized' as const,
        content: `[ProactiveTrigger:${evaluation.winner.type}] ${evaluation.winner.reason}${stageContent}`,
        timestamp: evaluation.now_iso,
        metadata: {
          client_id: evaluation.goal_context.user_id,
          proactive_trigger: evaluation.winner.type,
          proactive_reason: evaluation.winner.reason,
          proactive_confidence: evaluation.winner.confidence,
          proactive_trigger_rank:
            typeof evaluation.winner.metadata?.trigger_rank === 'number'
              ? evaluation.winner.metadata.trigger_rank
              : undefined,
          proactive_suggested_action: evaluation.winner.suggestedAction,
          proactive_metadata: evaluation.winner.metadata,
          proactive_stage: resolvedStage ?? undefined,
          goal_user_id: evaluation.goal_context.user_id,
          goal_primary: evaluation.goal_context.primary_goal_id,
          goal_secondary: evaluation.goal_context.secondary_goal_id,
          goal_source: evaluation.goal_context.source,
          goal_primary_hint: evaluation.goal_context.primary_prompt_hint,
          goal_secondary_hint: evaluation.goal_context.secondary_prompt_hint,
          response_locale: responseLocale,
          response_locale_policy: input.request?.locale_policy,
          explicit_language_override: input.request?.explicit_language_override,
          preferred_output_locale: input.request?.preferred_output_locale,
          bootstrap_mode: bootstrapMode,
        },
      };

      let reply = '';
      for (
        let attempt = 0;
        attempt < PROACTIVE_EMPTY_REPLY_MAX_ATTEMPTS;
        attempt += 1
      ) {
        const engineResult = await this.run(
          input.workspace_key,
          proactiveEvent,
          {
            userId: input.user_id,
            characterId: input.character_id,
          },
        );

        reply = engineResult.reply?.trim() ?? '';
        if (reply) {
          successfulEngineResult = engineResult;
          break;
        }
      }

      if (!reply) {
        if (bootstrapMode === 'guest_light') {
          reply = resolveGuestBootstrapProactiveReply(responseLocale);
        } else {
          return {
            status: 'skipped',
            reason: 'empty_reply',
            settings: resultSettings,
            evaluation,
          };
        }
      }

      const message = await enqueueClawtiProactiveMessage({
        workspace_key: input.workspace_key,
        user_id: input.user_id,
        message: {
          characterId: input.character_id,
          content: reply,
          display_segments:
            successfulEngineResult?.display_segments?.filter(
              (
                segment,
              ): segment is { type: 'narration' | 'dialogue'; content: string } =>
                segment.type === 'narration' || segment.type === 'dialogue',
            ) ?? undefined,
          triggerReason: evaluation.winner.reason,
          triggerType: evaluation.winner.type,
          triggerConfidence: evaluation.winner.confidence,
          triggerRank:
            typeof evaluation.winner.metadata?.trigger_rank === 'number'
              ? evaluation.winner.metadata.trigger_rank
              : undefined,
          triggerMetadata: evaluation.winner.metadata,
          goalContext: {
            userId: evaluation.goal_context.user_id,
            source: evaluation.goal_context.source,
            primaryGoalId: evaluation.goal_context.primary_goal_id,
            secondaryGoalId: evaluation.goal_context.secondary_goal_id,
            primaryPromptHint: evaluation.goal_context.primary_prompt_hint,
            secondaryPromptHint: evaluation.goal_context.secondary_prompt_hint,
          },
          richPayload: buildStructuredProactiveRichPayload({
            content: reply,
            triggerType: evaluation.winner.type,
          }),
        },
      });

      const resolvedProactiveDisplaySegments =
        successfulEngineResult?.display_segments ?? null;

      const persistedSessionId = await this.persistProactiveTurn({
        workspaceKey: input.workspace_key,
        userId: input.user_id,
        sessionId: randomUUID(),
        sessionTimeoutHours: this.baseConfig.session_timeout_hours,
        proactiveMessage: reply,
        proactiveTimestamp: evaluation.now_iso,
        proactiveModel: 'proactive',
        proactiveDisplaySegments: resolvedProactiveDisplaySegments,
        traceId: successfulEngineResult?.trace_id ?? null,
      });

      if (
        successfulEngineResult?.artifact_bundle?.artifacts.some((artifact: { type: string }) => artifact.type === 'image')
        || hasInlinePhotoMarkup(reply)
      ) {
        await this.withStructuredMemoryStore(
          this.resolvePrivateStateScopeKey(input.workspace_key, input.user_id),
          (store) => {
            store.addEpisode(
              `Proactively shared a photo-related moment in conversation ${persistedSessionId}: ${summarizeProactiveEpisode(reply)}`,
              {
                salience: 0.7,
                tags: ['proactive', 'photo_sharing', evaluation.winner.type],
                source: 'proactive_turn',
                createdAt: evaluation.now_iso,
              },
            );
          },
        );
      }

      await recordClawtiProactiveSendState({
        workspace_key: input.workspace_key,
        user_id: input.user_id,
        timestamp: evaluation.now_iso,
        bootstrap_mode: bootstrapMode,
      });

      const commitmentId = evaluation.winner.metadata?.commitment_id;
      if (typeof commitmentId === 'number') {
        await this.withStructuredMemoryStore(
          this.resolvePrivateStateScopeKey(input.workspace_key, input.user_id),
          (store) => {
            store.markCommitmentReminded(commitmentId, evaluation.now_iso);
          },
        );
      }

      if (evaluation.winner.type !== 'none') {
        await setClawtiProactiveLastTriggerAt({
          workspace_key: input.workspace_key,
          user_id: input.user_id,
          trigger_type: evaluation.winner.type,
          timestamp: evaluation.now_iso,
        });
      }

      return {
        status: 'generated',
        settings: resultSettings,
        evaluation,
        message,
      };
    } finally {
      await setClawtiProactiveTyping({
        workspace_key: input.workspace_key,
        user_id: input.user_id,
        typing: false,
      });
    }
  }
  async getProactivePolicyInfo(input: {
    workspace_key: string;
  }) {
    return getClawtiProactivePolicyInfo({
      workspace_key: input.workspace_key,
      config: this.baseConfig,
    });
  }

  listProactivePolicyTemplates(): ProactivePolicyTemplate[] {
    return listClawtiProactivePolicyTemplates();
  }

  async updateProactivePolicy(input: {
    workspace_key: string;
    patch: {
      cooldown_hours_by_type?: Partial<Record<'emotion' | 'idle' | 'night_checkin' | 'commitment_due', number>>;
      quiet_hours?: Partial<ProactiveRuntimePolicy['quiet_hours']>;
    };
    actor?: string;
    reason?: string;
  }): Promise<ProactiveRuntimePolicy> {
    return updateClawtiProactivePolicy({
      workspace_key: input.workspace_key,
      config: this.baseConfig,
      patch: input.patch,
      actor: input.actor,
      reason: input.reason,
    });
  }

  async resetProactivePolicy(input: {
    workspace_key: string;
    actor?: string;
    reason?: string;
  }): Promise<ProactiveRuntimePolicy> {
    return resetClawtiProactivePolicy({
      workspace_key: input.workspace_key,
      config: this.baseConfig,
      actor: input.actor,
      reason: input.reason,
    });
  }

  async applyProactivePolicyTemplate(input: {
    workspace_key: string;
    template_id: string;
    actor?: string;
    reason?: string;
  }): Promise<ProactiveRuntimePolicy | null> {
    return applyClawtiProactivePolicyTemplate({
      workspace_key: input.workspace_key,
      config: this.baseConfig,
      template_id: input.template_id,
      actor: input.actor,
      reason: input.reason,
    });
  }

  async getProactivePolicyAudit(input: {
    workspace_key: string;
    limit?: number;
  }): Promise<ProactivePolicyAuditEntry[]> {
    return getClawtiProactivePolicyAudit(input);
  }

  async evaluateProactiveNow(input: {
    workspace_key: string;
    user_id: string;
    request?: ProactiveEvaluateInput;
  }): Promise<ProactiveEvaluateResult> {
    const now = new Date(input.request?.now_iso ?? new Date().toISOString());
    const nowIso = Number.isNaN(now.getTime())
      ? new Date().toISOString()
      : now.toISOString();
    const runtimeState = await getClawtiProactiveRuntimeState(
      input.workspace_key,
      input.user_id,
    );
    const policy = await getClawtiProactivePolicy({
      workspace_key: input.workspace_key,
      config: this.baseConfig,
    });
    const responseLocale = input.request?.response_locale
      ?? this.baseConfig.character_language
      ?? 'en';
    const goalInfluence = await this.getGoalInfluence({
      workspace_key: input.workspace_key,
      user_id: input.user_id,
      language: responseLocale,
    });
    const emotionStore = new ClawtiEmotionStatePgStoreAsync();
    const stateScopeKey = this.resolvePrivateStateScopeKey(
      input.workspace_key,
      input.user_id,
    );
    await emotionStore.preload(stateScopeKey);
    const emotion = emotionStore.read(stateScopeKey) ?? {
      current: makeEmotionState(0.5),
      baseline: makeEmotionState(0.5),
      suppression: {
        count: 0,
        consecutive_hesitate: 0,
        accumulated: 0,
        last_suppress: null,
      },
      memory_pools: { attachment_pool: 0, stress_pool: 0 },
      custom_state: {},
      last_interaction: nowIso,
      session_start: nowIso,
    };
    const dueCommitments = await this.withStructuredMemoryStore(
      stateScopeKey,
      (store) => store.getDueCommitmentsForReminder(nowIso, 5, 6).map((item) => ({
        id: item.id,
        content: item.content,
        due_at: item.due_at,
      })),
    );

    return evaluateClawtiProactiveNow({
      config: this.baseConfig,
      now: new Date(nowIso),
      emotion,
      goalInfluence,
      policy,
      runtimeState: runtimeState as PgProactiveRuntimeState,
      request: {
        ...input.request,
        now_iso: nowIso,
        goal_user_id: input.user_id,
      },
      dueCommitments,
    });
  }

  async listMetrics(input: {
    workspace_key: string;
    limit?: number;
  }) {
    return listClawtiMetrics({
      workspaceKey: input.workspace_key,
      limit: input.limit,
    });
  }

  async listTraces(input: {
    workspace_key: string;
    limit?: number;
  }) {
    return listClawtiTraces({
      workspaceKey: input.workspace_key,
      limit: input.limit,
    });
  }

  async getTraceById(input: {
    workspace_key: string;
    trace_id: string;
  }) {
    return getClawtiTraceById({
      workspaceKey: input.workspace_key,
      traceId: input.trace_id,
    });
  }

  async getBehaviorRuntimeControlPlaneDebug(input: {
    workspace_key: string;
    character_id: string;
    user_id: string;
    session_id: string;
    domain_profile: DomainProfile;
  }) {
    return this.withWorkspaceLease(
      input.workspace_key,
      async (workspacePath) => {
        const bootstrapConfig = this.resolveWorkspaceBootstrapConfig({
          workspaceKey: input.workspace_key,
        });
        const identity = this.resolveBehaviorIdentity({
          workspaceKey: input.workspace_key,
          characterId: input.character_id,
          userId: input.user_id,
          sessionId: input.session_id,
          domainProfile: input.domain_profile,
        });

        const resolved = await resolveWorkspaceBackedControlPlaneArtifacts({
          identity,
          workspace_path: workspacePath,
          package_class: bootstrapConfig.packageClass ?? 'standard_character',
          external_agent_identity: bootstrapConfig.externalAgentIdentity,
          resolveActivationInputs: async () => ({
            relationship_seed: 'safe_default',
            boundary_profile: 'safe_default',
          }),
        });

        return buildControlPlaneDebugSummaryFromBootstrap({
          bootstrap_source: resolved.bootstrap_source,
          activation_readiness: resolved.pkg.activation_state,
          artifacts: resolved.compile_artifacts,
        });
      },
    );
  }

  async saveBehaviorRuntimeState(input: {
    workspace_key: string;
    character_id: string;
    state: RuntimeState;
  }): Promise<void> {
    await this.withWorkspaceLease(
      input.workspace_key,
      async (workspacePath) => {
        const store = this.createBehaviorRuntimeStore({
          workspaceKey: input.workspace_key,
          workspacePath,
          characterId: input.character_id,
        });
        await store.saveState(input.state);
      },
    );
  }

  async runBehaviorPublicLifeBridge(
    input: BehaviorPublicLifeBridgeInput & { workspace_key: string },
  ) {
    return this.withWorkspaceLease(
      input.workspace_key,
      async (workspacePath) => {
        const runtimeStore = this.createBehaviorRuntimeStore({
          workspaceKey: input.workspace_key,
          workspacePath,
          characterId: input.character_id,
        });
        const publicLifeStore = createPgPublicLifeStore({
          workspaceKey: input.workspace_key,
        });
        return runBehaviorPublicLifeBridgeImpl({
          runtimeStore,
          publicLifeStore,
          payload: {
            tenant_id: input.workspace_key,
            character_id: input.character_id,
            user_id: input.user_id,
            session_id: input.session_id,
            domain_profile: input.domain_profile,
            commissioning_state: input.commissioning_state,
            event: input.event,
            s1_output: input.s1_output,
          },
        });
      },
    );
  }

  async getPlazaReadModel(input: {
    workspace_key: string;
    character_id: string;
    user_id: string;
  }) {
    return this.withWorkspaceLease(
      input.workspace_key,
      async () => buildPlazaReadModelFromStore({
        store: createPgPublicLifeStore({
          workspaceKey: input.workspace_key,
        }),
        character_id: input.character_id,
        user_id: input.user_id,
      }),
    );
  }

  async getPublicProfile(input: {
    workspace_key: string;
    character_id: string;
    user_id?: string;
  }) {
    return this.withWorkspaceLease(
      input.workspace_key,
      async (workspacePath) => {
        const profile = await this.buildPublicProfile({
          workspaceKey: input.workspace_key,
          workspacePath,
          characterId: input.character_id,
        });
        if (!input.user_id) {
          return profile;
        }

        const publicLifeStore = createPgPublicLifeStore({
          workspaceKey: input.workspace_key,
        });
        return {
          ...profile,
          public_presence_summary: await buildPublicPresenceSummaryFromStore({
            store: publicLifeStore,
            character_id: input.character_id,
            user_id: input.user_id,
          }),
          public_shadow: profile.public_shadow
            ? await attachLatestAnchorToPublicShadow({
                shadow: profile.public_shadow,
                store: publicLifeStore,
                character_id: input.character_id,
                user_id: input.user_id,
              })
            : undefined,
        };
      },
    );
  }

  async getPublicProfileControlPlaneDebug(input: {
    workspace_key: string;
    character_id: string;
  }) {
    return this.withWorkspaceLease(
      input.workspace_key,
      async (workspacePath) => {
        const publicProfileConfig = this.resolveWorkspaceBootstrapConfig({
          workspaceKey: input.workspace_key,
        });
        const bootstrap = resolvePublicProfileBootstrapSource({
          workspace_path: workspacePath,
          tenant_id: input.workspace_key,
          character_id: input.character_id,
          public_profile_package_class: publicProfileConfig.packageClass,
          public_profile_domain_profile: publicProfileConfig.domainProfile,
          public_profile_external_agent_identity:
            publicProfileConfig.externalAgentIdentity,
        });

        const bundle = buildControlPlaneArtifactBundle({
          bootstrap_source: bootstrap,
          pkg_input: {
            workspace_path: bootstrap.package_source.workspace_path,
            tenant_id: bootstrap.package_source.tenant_id,
            character_id: bootstrap.package_source.character_id,
            source_id: bootstrap.package_source.source_id,
            package_class: bootstrap.package_source.package_class,
            policy_runtime_domain_profile:
              bootstrap.policy_resolution.runtime_domain_profile,
            external_agent_identity:
              bootstrap.package_source.external_agent_identity,
          },
        });

        return buildControlPlaneDebugSummaryFromBootstrap({
          bootstrap_source: bootstrap,
          activation_readiness: bundle.activation_readiness,
          artifacts: bundle.compile_artifacts,
        });
      },
    );
  }

  /**
   * Write emotion snapshot as emotion_state.md for Pipeline to read.
   * Bridges the PG emotion store to Pipeline's file-based reader.
   */
  private writeEmotionStateMd(workspacePath: string, snapshot: EmotionSnapshot): void {
    const EMOTION_DIMS = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'] as const;
    const pools = snapshot.memory_pools ?? { attachment_pool: 0, stress_pool: 0 };
    const customEntries = Object.entries(snapshot.custom_state ?? {});

    const lines: string[] = [
      '# Emotion State',
      '',
      '## Current',
      ...EMOTION_DIMS.map((d) => `- ${d}: ${snapshot.current[d].toFixed(3)}`),
      '',
      '## Baseline',
      ...EMOTION_DIMS.map((d) => `- ${d}: ${snapshot.baseline[d].toFixed(3)}`),
      '',
      '## Suppression',
      `- count: ${snapshot.suppression.count}`,
      `- consecutive_hesitate: ${snapshot.suppression.consecutive_hesitate}`,
      `- accumulated: ${snapshot.suppression.accumulated.toFixed(3)}`,
      `- last_suppress: ${snapshot.suppression.last_suppress ?? 'null'}`,
      '',
      '## Memory Pools',
      `- attachment_pool: ${pools.attachment_pool.toFixed(3)}`,
      `- stress_pool: ${pools.stress_pool.toFixed(3)}`,
      '',
      '## Custom State',
      `- data: ${JSON.stringify(Object.fromEntries(customEntries.map(([k, v]) => [k, Number(v.toFixed(3))])))}`,
      '',
      '## Meta',
      `- last_interaction: ${snapshot.last_interaction}`,
      `- session_start: ${snapshot.session_start}`,
      '',
      '## Directive History',
      `- entries: ${(snapshot.directive_history ?? []).slice(-3).join(',')}`,
      '',
      '## Banned Word Streak',
      `- data: ${JSON.stringify(snapshot.banned_word_streak ?? {})}`,
      '',
    ];

    fs.writeFileSync(path.join(workspacePath, 'emotion_state.md'), lines.join('\n'), 'utf-8');
  }
}

export { AlanBotEngine as ClawtiEngine };
