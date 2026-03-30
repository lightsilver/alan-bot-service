/**
 * AlanEngine — Initializes all components and provides a single run() entry point.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  AlanConfig,
  DeliveryMode,
  MonetizationEventSubtype,
  SocialNotificationDeliveryScope,
  SocialNotificationVisibility,
  SystemEventSubtype,
  WIEntry,
} from '../types/actions.js';
import type { CoordinatorEvent, ActionList } from '../coordinator/types.js';
import { Pipeline } from '../coordinator/pipeline.js';
import { ActionDispatcher } from '../action/dispatcher.js';
import { DeliveryAdapter } from '../action/adapters/delivery.js';
import { MemoryAdapter } from '../action/adapters/memory.js';
import { EventBusAdapter } from '../action/adapters/event-bus.js';
import { initDatabase } from '../storage/database.js';
import { ChatHistoryStore } from '../storage/chat-history.js';
import { WIStore } from '../storage/wi-store.js';
import { EmotionStateStore } from '../storage/emotion-state.js';
import { MetricsWriter } from '../storage/metrics.js';
import { TraceWriter } from '../storage/traces.js';
import { FaultInjectionStore } from '../storage/faults.js';
import { makeEmotionState } from '../emotion/calculator.js';
// Social event types — inlined for engine-only repo (social/ module removed)
interface SocialEvent {
  type: string;
  payload?: Record<string, unknown>;
  source?: string;
  timestamp?: string;
}

function mapSocialEvent(evt: SocialEvent): { trigger: 'social_notification'; content: string; timestamp: string; metadata?: Record<string, unknown> } | null {
  if (!evt.type || !evt.payload) return null;
  return {
    trigger: 'social_notification',
    content: typeof evt.payload.content === 'string' ? evt.payload.content : JSON.stringify(evt.payload),
    timestamp: evt.timestamp ?? new Date().toISOString(),
    metadata: evt.payload as Record<string, unknown>,
  };
}
import type { CardData } from '../card-import/mapper.js';
import type { ModelEntry } from './ops-state.js';
import { ProactiveScheduler } from '../proactive/scheduler.js';
import { evaluateTriggers } from '../proactive/triggers.js';
import type {
  TriggerType,
  MemoryCommitmentSignal,
  TriggerEvaluation,
} from '../proactive/triggers.js';
import { MessageInbox } from './message-inbox.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { createSqlitePublicLifeStore } from '../public-life/sqlite-store.js';
import { buildPlazaReadModelFromStore } from '../public-life/plaza-read-from-store.js';
import { createPackageBackedPublicProfileStore, type PackageBackedPublicProfileStore } from '../public-profile/store.js';
import { resolvePublicProfileBootstrapSource, resolvePublicProfilePackageInput, resolvePublicProfilePackageSource } from '../public-profile/source.js';
import { buildPublicPresenceSummaryFromStore } from '../public-profile/presence-summary.js';
import { attachLatestAnchorToPublicShadow } from '../public-profile/shadow-summary.js';
import { buildControlPlaneDebugSummaryFromBootstrap } from '../control-plane/debug.js';
import { buildControlPlaneArtifactBundle, materializePackageForBootstrap } from '../control-plane/bootstrap.js';
import { runBehaviorPublicLifeBridge as runBehaviorPublicLifeBridgeImpl, type BehaviorPublicLifeBridgeInput } from './behavior-public-life-bridge.js';
import { runBehaviorKernelLimitedEntry, runBehaviorKernelLimitedProactiveEntry } from './behavior-kernel-limited-entry.js';
import { enforceLimitedReply } from './behavior-kernel-limited-reply.js';
import {
  buildLimitedS2System2Config,
  runLimitedS2Execution,
} from './behavior-kernel-limited-s2-execution.js';
import { beginDeliveryAttempt } from '../behavior/delivery/commit.js';
import { extractStyleEnvelope } from '../character-compilation/style-extractor.js';
import type { DispatchInstance, PlazaPlacement } from '../public-life/types.js';
import { createWorkspaceBackedRuntimeStateStore, resolveWorkspaceBackedControlPlaneArtifacts } from '../behavior/runtime/workspace-backed-store.js';
import type { RuntimeStateStore } from '../behavior/state/store.js';
import type { DomainProfile, RuntimeState } from '../behavior/state/types.js';
import { StructuredMemoryStore } from '../memory/store.js';
import { maybeGenerateLifeEvent } from '../life-loop/generator.js';
import type { MemoryExtractionProfile } from '../memory/types.js';
import { GoalRuntimeStore, resolveGoalUserId } from '../goals/runtime.js';
import { decideBehaviorKernelEntry, projectLimitedContentFrame, projectLimitedDecisionSummary, projectLimitedReasonFamily, projectLimitedStabilityBand } from '../behavior/entry-guard.js';
import type { EmotionSnapshot } from '../types/index.js';
import { resolveDebugCapabilityLevel, resolveDebugRunKind, type DebugCapabilityLevel, type DebugRunKind } from '../types/debug.js';
import { mapLegacySystem1ToBehaviorInterpretation } from './behavior-kernel-limited-s1-adapter.js';
import { applyBehaviorKernelDeliveryPolicies, runBehaviorKernelDeliveryOrchestration } from './behavior-kernel-delivery-orchestration.js';
import { finalizeBehaviorTurnStateSettlement } from './behavior-kernel-state-settlement.js';
import type { BehaviorTraceStageContext } from './behavior-trace-stage-envelope.js';
import { buildDomainPolicyAudit, resolveDomainPolicy, type CreatorConsentRuntimeInput } from '../behavior/domain-policy/index.js';
import { resolveFailurePolicy } from '../behavior/failure-policy/index.js';
import { runTimeSync } from '../behavior/time-sync/index.js';
import {
  buildKernelCognitiveModifierAudit,
  buildKernelDeliveryAudit,
  buildKernelFailurePolicyAudit,
  buildKernelMediaBlueprintAudit,
  buildKernelOwnershipAudit,
  buildKernelRetellingAudit,
  buildKernelS1Audit,
  buildKernelToolBlueprintAudit,
} from './behavior-kernel-audit-helpers.js';
import { materializeCognitiveModifierProposals } from '../behavior/state/cognitive-modifier-proposals.js';
import { buildRetellingContextSummary } from './behavior-kernel-retelling-context.js';
import { preFilter } from '../wi-engine/pre-filter.js';
import { buildWIDirectory } from '../wi-engine/directory.js';
import type { System1Config } from '../coordinator/system1/client.js';
import { callSystem1WithRecovery } from '../coordinator/system1/retry.js';


function mapPlannerDeliveryStyleToDeliveryMode(style: 'single' | 'short_split' | 'burst_candidate' | 'minimal'): DeliveryMode {
  if (style === 'single') return 'single';
  if (style === 'minimal') return 'minimal';
  if (style === 'burst_candidate') return 'burst';
  return 'fragmented';
}

function mergeFailureAudit(validationErrors: string[], auditReason: string | null): string[] {
  if (!auditReason) return validationErrors;
  return [...new Set([...validationErrors, auditReason])];
}

function makeInternalOnlySystem1Output(
  triggerType: 'system_event' | 'social_notification' | 'monetization_event' = 'system_event',
): import('../types/index.js').System1Output {
  return {
    event_classification: { type: triggerType, importance: 0.3 },
    emotional_interpretation: {},
    cognitive_projection: '',
    wi_expansion: [],
    impulse_narrative: '',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function makeDegradedReactiveSystem1Output(): import('../types/index.js').System1Output {
  return {
    event_classification: { type: 'user_message', importance: 0 },
    emotional_interpretation: {},
    cognitive_projection: '',
    wi_expansion: [],
    impulse_narrative: '',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function resultLikeInternalOnlyMode(mode: string): mode is 'scheduler_only' | 'state_only' | 's1_only' {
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
  const visibility = metadata?.social_notification_visibility === 'visible' ? 'visible' : 'internal';
  const delivery_scope = metadata?.social_notification_delivery_scope === 'minimal' ? 'minimal' : 'single';
  return {
    visibility,
    delivery_scope,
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

async function runInternalOnlySystem1(input: {
  config: AlanConfig;
  workspacePath: string;
  trigger:
    | 'system_event'
    | 'social_notification'
    | 'user_message'
    | 'direct_message';
  content: string;
  wiEntries: WIEntry[];
  emotionState: import('../types/index.js').EmotionState | undefined;
}): Promise<import('../types/index.js').System1Output | null> {
  const wiDirectory = buildWIDirectory(input.wiEntries);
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
    previousImpulse: readFileOr(path.join(input.workspacePath, 'IMPULSE.md'), '') || null,
    oldImpulse: readFileOr(path.join(input.workspacePath, 'IMPULSE.md'), '') || null,
    customEmotions: [],
  }, system1Config, input.trigger);
  return result.output;
}

function makeQuickReplyStream(
  text: string,
): AsyncIterable<
  | { type: 'text_delta'; text: string }
  | { type: 'stop'; usage: { input_tokens: number; output_tokens: number } }
> {
  return (async function* () {
    if (text.trim().length > 0) {
      yield { type: 'text_delta' as const, text };
    }
    yield {
      type: 'stop' as const,
      usage: {
        input_tokens: 0,
        output_tokens: Math.max(1, Math.ceil(text.length / 4)),
      },
    };
  })();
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

export interface ProactiveMessageSink {
  enqueue(msg: {
    characterId: string;
    content: string;
    triggerReason?: string;
    triggerType?: string;
    triggerConfidence?: number;
    triggerRank?: number;
    triggerMetadata?: Record<string, unknown>;
    goalContext?: {
      userId: string;
      source: 'baseline' | 'mission';
      primaryGoalId: string;
      secondaryGoalId?: string;
      primaryPromptHint?: string;
      secondaryPromptHint?: string;
    };
  }): unknown;
  setTyping?: (typing: boolean) => void;
}

interface AlanEngineOptions {
  proactiveSink?: ProactiveMessageSink;
}

type ActiveProactiveTriggerType = Exclude<TriggerType, 'none'>;

export interface ProactiveRuntimePolicy {
  template_id?: string;
  cooldown_hours_by_type: Partial<Record<ActiveProactiveTriggerType, number>>;
  quiet_hours: {
    enabled: boolean;
    start_hour: number;
    end_hour: number;
    urgent_confidence: number;
    allow_types: ActiveProactiveTriggerType[];
  };
  updated_at?: string;
}

export interface ProactiveEvaluateInput {
  now_iso?: string;
  local_hour?: number;
  hours_since_last_interaction?: number;
  due_commitments?: MemoryCommitmentSignal[];
  emotion_override?: Partial<EmotionSnapshot['current']>;
  goal_user_id?: string;
  response_locale?: 'zh' | 'en' | 'ja';
  locale_policy?: 'follow_user_locale' | 'flexible';
  explicit_language_override?: string;
  preferred_output_locale?: string;
  bootstrap_mode?: 'guest_light';
}

export interface ProactiveEvaluateResult {
  now_iso: string;
  local_hour: number;
  hours_since_last_interaction: number;
  due_commitments_count: number;
  winner: TriggerEvaluation['winner'];
  candidates: TriggerEvaluation['candidates'];
  suppression_summary: {
    total_suppressed: number;
    by_reason: Record<string, number>;
    top_reason: string | null;
  };
  goal_context: {
    user_id: string;
    source: 'baseline' | 'mission';
    primary_goal_id: string;
    secondary_goal_id?: string;
    primary_prompt_hint?: string;
    secondary_prompt_hint?: string;
    priority_bias_by_type: Partial<Record<ActiveProactiveTriggerType, number>>;
    suppress_types: ActiveProactiveTriggerType[];
  };
  policy: ProactiveRuntimePolicy;
}

type ProactivePolicyPatch = {
  template_id?: string;
  cooldown_hours_by_type?: Partial<Record<ActiveProactiveTriggerType, number>>;
  quiet_hours?: Partial<ProactiveRuntimePolicy['quiet_hours']>;
};

export interface ProactivePolicyTemplate {
  id: string;
  label: string;
  description: string;
}

export interface ProactivePolicyAuditEntry {
  id: string;
  timestamp: string;
  action: 'update' | 'reset' | 'apply_template';
  template_id?: string;
  actor?: string;
  reason?: string;
  patch?: ProactivePolicyPatch;
  policy: ProactiveRuntimePolicy;
}

const DEFAULT_PROACTIVE_COOLDOWN_HOURS: Record<ActiveProactiveTriggerType, number> = {
  emotion: 4,
  idle: 8,
  night_checkin: 12,
  commitment_due: 2,
};

const DEFAULT_PROACTIVE_QUIET_ALLOW_TYPES: ActiveProactiveTriggerType[] = [
  'commitment_due',
];

const PROACTIVE_POLICY_TEMPLATES: Array<{
  id: string;
  label: string;
  description: string;
  patch: ProactivePolicyPatch;
}> = [
  {
    id: 'companion_default',
    label: 'Companion Default',
    description: 'Balanced companion pacing with low night disturbance.',
    patch: {
      template_id: 'companion_default',
      cooldown_hours_by_type: {
        emotion: 4,
        idle: 8,
        night_checkin: 12,
        commitment_due: 2,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
    },
  },
  {
    id: 'quiet_mode',
    label: 'Quiet Mode',
    description: 'Prioritize non-interruption and conservative outreach windows.',
    patch: {
      template_id: 'quiet_mode',
      cooldown_hours_by_type: {
        emotion: 6,
        idle: 12,
        night_checkin: 18,
        commitment_due: 4,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 22,
        end_hour: 8,
        urgent_confidence: 0.97,
        allow_types: ['commitment_due'],
      },
    },
  },
  {
    id: 'reengage_mode',
    label: 'Reengage Mode',
    description: 'Increase re-engagement pace while keeping safety guardrails.',
    patch: {
      template_id: 'reengage_mode',
      cooldown_hours_by_type: {
        emotion: 2,
        idle: 4,
        night_checkin: 8,
        commitment_due: 1.5,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.85,
        allow_types: ['commitment_due', 'emotion'],
      },
    },
  },
];

export class AlanEngine {
  readonly pipeline: Pipeline;
  readonly dispatcher: ActionDispatcher;
  readonly emotionStore: EmotionStateStore;
  readonly metricsWriter: MetricsWriter;
  readonly traceWriter: TraceWriter;
  readonly faultStore: FaultInjectionStore;
  readonly chatHistory: ChatHistoryStore;
  readonly wiStore: WIStore;
  readonly structuredMemoryStore: StructuredMemoryStore;
  readonly goalRuntimeStore: GoalRuntimeStore;
  readonly inbox: MessageInbox;
  readonly behaviorRuntimeStore: RuntimeStateStore;
  readonly publicLifeStore: PublicLifeStore;
  readonly publicProfileStore: PackageBackedPublicProfileStore;
  private coldStartDone = false;
  private archiveTimer?: ReturnType<typeof setInterval>;
  private proactiveScheduler?: ProactiveScheduler;
  private readonly proactiveSink?: ProactiveMessageSink;
  private destroyed = false;
  private readonly lifeLoopStatePath: string;
  private readonly proactiveStatePath: string;
  private readonly proactivePolicyPath: string;
  private readonly proactivePolicyAuditPath: string;
  private readonly memoryExtractionProfilePath: string;
  private proactivePolicy: ProactiveRuntimePolicy;

  constructor(readonly config: AlanConfig, options: AlanEngineOptions = {}) {
    // Ensure workspace internal dir exists
    fs.mkdirSync(path.join(config.workspace_path, 'internal'), { recursive: true });
    this.proactiveSink = options.proactiveSink;
    this.lifeLoopStatePath = path.join(
      config.workspace_path,
      'internal',
      'life-loop-state.json',
    );
    this.proactiveStatePath = path.join(
      config.workspace_path,
      'internal',
      'proactive-state.json',
    );
    this.proactivePolicyPath = path.join(
      config.workspace_path,
      'internal',
      'proactive-policy.json',
    );
    this.proactivePolicyAuditPath = path.join(
      config.workspace_path,
      'internal',
      'proactive-policy-audit.jsonl',
    );
    this.memoryExtractionProfilePath = path.join(
      config.workspace_path,
      'internal',
      'memory-extraction.json',
    );
    this.proactivePolicy = this.loadProactivePolicy();

    // Storage
    const db = initDatabase(config.workspace_path);
    this.chatHistory = new ChatHistoryStore(db);
    this.wiStore = new WIStore(db);
    this.structuredMemoryStore = new StructuredMemoryStore(db);
    this.goalRuntimeStore = new GoalRuntimeStore(config.workspace_path);
    const extractionProfile = StructuredMemoryStore.loadExtractionProfile(
      this.memoryExtractionProfilePath,
    );
    if (extractionProfile) {
      this.structuredMemoryStore.setExtractionProfile(extractionProfile);
      console.log('[alan-engine] loaded memory extraction profile');
    }
    this.emotionStore = new EmotionStateStore();
    this.metricsWriter = new MetricsWriter(config.workspace_path);
    this.traceWriter = new TraceWriter(config.workspace_path);
    this.faultStore = new FaultInjectionStore(config.workspace_path);

    this.publicLifeStore = createSqlitePublicLifeStore({ db });

    this.publicProfileStore = createPackageBackedPublicProfileStore({
      resolvePackage: async (characterId) => {
        const bootstrap = resolvePublicProfileBootstrapSource({
          workspace_path: config.workspace_path,
          tenant_id: config.agent_id,
          character_id: characterId,
          public_profile_package_class: config.public_profile_package_class,
          public_profile_domain_profile: config.public_profile_domain_profile,
          public_profile_external_agent_identity: config.public_profile_external_agent_identity,
        });
        return materializePackageForBootstrap({
          bootstrap_source: bootstrap,
          pkg_input: {
            workspace_path: bootstrap.package_source.workspace_path,
            tenant_id: bootstrap.package_source.tenant_id,
            character_id: bootstrap.package_source.character_id,
            source_id: bootstrap.package_source.source_id,
            package_class: bootstrap.package_source.package_class,
            policy_runtime_domain_profile: bootstrap.policy_resolution.runtime_domain_profile,
            external_agent_identity: bootstrap.package_source.external_agent_identity,
          },
        });
      },
    });

    this.behaviorRuntimeStore = createWorkspaceBackedRuntimeStateStore({
      driver: 'memory',
      workspace_path: config.workspace_path,
      package_class: 'standard_character',
      resolveActivationInputs: async () => ({
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
      }),
      resolveGoalStack: async (_identity) => ({
        domain_goals: config.character_language === 'en' ? ['maintain_engagement'] : ['maintain_engagement'],
        character_goals: [],
        turn_goals: [],
      }),
    });

    // Coordinator
    this.pipeline = new Pipeline(
      config,
      this.wiStore,
      this.chatHistory,
      this.faultStore,
      this.structuredMemoryStore,
    );

    // Action Dispatcher
    this.dispatcher = new ActionDispatcher(config.workspace_path);
    this.dispatcher.registerAdapter(new DeliveryAdapter());
    this.dispatcher.registerAdapter(
      new MemoryAdapter(
        config.workspace_path,
        this.pipeline.memoryQueue,
        this.structuredMemoryStore,
      ),
    );
    this.dispatcher.registerAdapter(new EventBusAdapter(config.event_bus_url, config.agent_id));

    // Message inbox: batches rapid-fire user messages during LLM processing
    this.inbox = new MessageInbox(
      (event) => this.run(event),
      {
        mergeWindowMs: config.merge_window_ms ?? 2000,
        language: config.character_language,
      },
    );

    console.log(`[alan-engine] initialized for agent "${config.agent_id}" at ${config.workspace_path}`);

    // Start 24h archive timer
    this.archiveTimer = setInterval(() => {
      try {
        const count = this.chatHistory.archive();
        if (count > 0) console.log(`[alan-engine] archived ${count} old messages`);
      } catch (err) {
        console.error('[alan-engine] archive failed:', err);
      }
    }, 24 * 60 * 60 * 1000);

    // Social layer: register + start adaptive proactive scheduler
    this.registerAgent();
    this.startProactiveScheduler();
  }

  private getBehaviorCharacterId(): string {
    return path.basename(this.config.workspace_path);
  }

  async seedPublicLifeForTest(input: {
    dispatch_instance: DispatchInstance;
    placement?: PlazaPlacement;
  }): Promise<void> {
    const characterId = this.getBehaviorCharacterId();
    const instance: DispatchInstance = {
      ...input.dispatch_instance,
      character_id: characterId,
    };
    await this.publicLifeStore.saveDispatchInstance(instance);
    if (input.placement) {
      await this.publicLifeStore.savePlazaPlacement({
        ...input.placement,
        dispatch_instance_id: instance.dispatch_instance_id,
      });
    }
  }

  async getPlazaReadModel(input: {
    user_id: string;
  }) {
    return buildPlazaReadModelFromStore({
      store: this.publicLifeStore,
      character_id: this.getBehaviorCharacterId(),
      user_id: input.user_id,
    });
  }

  async getPublicProfile(input?: { user_id?: string }) {
    const profile = await this.publicProfileStore.getOrCreateProfile(this.getBehaviorCharacterId());
    if (!input?.user_id) return profile;
    return {
      ...profile,
      public_presence_summary: await buildPublicPresenceSummaryFromStore({
        store: this.publicLifeStore,
        character_id: this.getBehaviorCharacterId(),
        user_id: input.user_id,
      }),
      public_shadow: profile.public_shadow
        ? await attachLatestAnchorToPublicShadow({
            shadow: profile.public_shadow,
            store: this.publicLifeStore,
            character_id: this.getBehaviorCharacterId(),
            user_id: input.user_id,
          })
        : undefined,
    };
  }

  async getBehaviorRuntimeControlPlaneDebug(input: {
    user_id: string;
    session_id: string;
    domain_profile: DomainProfile;
  }) {
    const identity = {
      tenant_id: this.config.agent_id,
      character_id: path.basename(this.config.workspace_path),
      user_id: input.user_id,
      session_id: input.session_id,
      domain_profile: input.domain_profile,
    } as const;

    const resolved = await resolveWorkspaceBackedControlPlaneArtifacts({
      identity,
      workspace_path: this.config.workspace_path,
      package_class: 'standard_character',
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
  }

  async getPublicProfileControlPlaneDebug() {
    const identity = {
      tenant_id: this.config.agent_id,
      character_id: this.getBehaviorCharacterId(),
      user_id: '__public_profile__',
      session_id: '__public_profile__',
      domain_profile: this.config.public_profile_domain_profile ?? 'companion_safe',
    } as const;

    const bootstrap = resolvePublicProfileBootstrapSource({
      workspace_path: this.config.workspace_path,
      tenant_id: this.config.agent_id,
      character_id: this.getBehaviorCharacterId(),
      public_profile_package_class: this.config.public_profile_package_class,
      public_profile_domain_profile: this.config.public_profile_domain_profile,
      public_profile_external_agent_identity: this.config.public_profile_external_agent_identity,
    });

    const bundle = buildControlPlaneArtifactBundle({
      bootstrap_source: bootstrap,
      pkg_input: {
        workspace_path: bootstrap.package_source.workspace_path,
        tenant_id: bootstrap.package_source.tenant_id,
        character_id: bootstrap.package_source.character_id,
        source_id: bootstrap.package_source.source_id,
        package_class: bootstrap.package_source.package_class,
        policy_runtime_domain_profile: bootstrap.policy_resolution.runtime_domain_profile,
        external_agent_identity: bootstrap.package_source.external_agent_identity,
      },
    });

    return buildControlPlaneDebugSummaryFromBootstrap({
      bootstrap_source: bootstrap,
      activation_readiness: bundle.activation_readiness,
      artifacts: bundle.compile_artifacts,
    });
  }

  async getBehaviorRuntimeState(input: {
    user_id: string;
    session_id: string;
    domain_profile: DomainProfile;
  }): Promise<RuntimeState> {
    return this.behaviorRuntimeStore.getOrCreateState({
      tenant_id: this.config.agent_id,
      character_id: path.basename(this.config.workspace_path),
      user_id: input.user_id,
      session_id: input.session_id,
      domain_profile: input.domain_profile,
    });
  }

  async runBehaviorPublicLifeBridge(
    input: Omit<BehaviorPublicLifeBridgeInput, 'tenant_id' | 'character_id'>,
  ) {
    const controlPlane = await this.getBehaviorRuntimeControlPlaneDebug({
      user_id: input.user_id,
      session_id: input.session_id,
      domain_profile: input.domain_profile,
    });

    return runBehaviorPublicLifeBridgeImpl({
      runtimeStore: this.behaviorRuntimeStore,
      publicLifeStore: this.publicLifeStore,
      payload: {
        ...input,
        tenant_id: this.config.agent_id,
        character_id: this.getBehaviorCharacterId(),
        commissioning_state: controlPlane.activation_readiness.commissioning_state,
      },
    });
  }

  async run(event: CoordinatorEvent): Promise<ActionList> {
    const runKind = resolveDebugRunKind(event.metadata);
    const debugCapabilityLevel = resolveDebugCapabilityLevel(this.config.debug_mode);
    const goalUserId = resolveGoalUserId(event.metadata);
    const goalStateBefore = this.goalRuntimeStore.getActiveProactiveInfluence(
      goalUserId,
      this.config.character_language ?? 'en',
    );
    const sessionIdForKernel = typeof event.metadata?.session_id === 'string'
      && event.metadata.session_id.trim().length > 0
      ? event.metadata.session_id.trim()
      : this.chatHistory.getOrCreateSession(
        this.emotionStore.read(this.config.workspace_path)?.last_interaction ?? null,
        this.config.session_timeout_hours,
      );
    const domainProfileForKernel = typeof event.metadata?.domain_profile === 'string'
      && event.metadata.domain_profile.trim().length > 0
      ? event.metadata.domain_profile.trim() as DomainProfile
      : 'companion_safe';
    const creatorConsentRuntime = resolveCreatorConsentRuntimeInput(event.metadata);
    const domainPolicy = resolveDomainPolicy({
      domain_profile: domainProfileForKernel,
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
    const proactiveRuntimeState = event.trigger === 'proactive_authorized'
      ? await this.behaviorRuntimeStore.getOrCreateState({
        tenant_id: this.config.agent_id,
        character_id: this.getBehaviorCharacterId(),
        user_id: goalUserId,
        session_id: sessionIdForKernel,
        domain_profile: domainProfileForKernel,
      })
      : null;
    const chatSurface =
      event.trigger === 'user_message' || event.trigger === 'direct_message'
        ? event.metadata?.chat_surface === 'guest_preview'
          ? 'guest_preview'
          : event.metadata?.chat_surface === 'member_private'
            ? 'member_private'
            : undefined
        : undefined;
    const faultState = this.faultStore.get();
    const kernelEntry = decideBehaviorKernelEntry({
      mode: this.config.behavior_kernel_entry_mode ?? 'off',
      public_life_side_effects_mode:
        this.config.behavior_public_life_side_effects_mode ?? 'inherit',
      trigger: event.trigger === 'heartbeat' ? 'heartbeat' : event.trigger as Parameters<typeof decideBehaviorKernelEntry>[0]['trigger'],
      runtime_state_available: this.behaviorRuntimeStore !== undefined && goalUserId.trim().length > 0,
      planner_contract_available: event.trigger === 'proactive_authorized'
        ? typeof runBehaviorKernelLimitedProactiveEntry === 'function'
        : typeof runBehaviorKernelLimitedEntry === 'function',
      s2_execution_available: !(faultState.enabled && faultState.force_s2_degraded),
      policy_allows_entry: !(faultState.enabled && faultState.force_decision !== null && faultState.force_decision !== 'reply'),
      state_integrity_safe: goalUserId.trim().length > 0 && (event.trigger !== 'user_message' || event.content.trim().length > 0),
      execution_reliability_safe: !(faultState.enabled && (faultState.force_s1_degraded || faultState.force_s2_degraded)),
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
      chat_surface: chatSurface,
    });

    const enrichedEvent: CoordinatorEvent = {
      ...event,
      metadata: {
        ...(event.metadata ?? {}),
        goal_user_id: goalUserId,
        goal_primary: goalStateBefore.primary_goal_id,
        goal_secondary: goalStateBefore.secondary_goal_id,
        goal_source: goalStateBefore.source,
        goal_primary_hint: goalStateBefore.primary_prompt_hint,
        goal_secondary_hint: goalStateBefore.secondary_prompt_hint,
        chat_surface: chatSurface,
        kernel_entry: kernelEntry,
      },
    };
    const traceContext: BehaviorTraceStageContext = {};
    if (kernelEntry.accepted && kernelEntry.capabilities?.state_update_allowed === true && goalUserId.trim().length > 0) {
      try {
        traceContext.pre_event_state = structuredClone(await this.behaviorRuntimeStore.getOrCreateState({
          tenant_id: this.config.agent_id,
          character_id: this.getBehaviorCharacterId(),
          user_id: goalUserId,
          session_id: sessionIdForKernel,
          domain_profile: domainProfileForKernel,
        }));
      } catch {
        traceContext.pre_event_state = null;
      }
    }

    // Cold start detection
    if (!this.coldStartDone) {
      this.detectColdStart();
      this.coldStartDone = true;
    }

    // Capture pre-run interaction timestamp for session rollover.
    // Using post-run timestamp would always pin writes to the latest session.
    const prevLastInteraction = this.emotionStore
      .read(this.config.workspace_path)
      ?.last_interaction ?? null;

    if (resultLikeInternalOnlyMode(kernelEntry.entry_mode)) {
      const triggerClass = enrichedEvent.trigger;
      const emotionSnapshot = this.emotionStore.read(this.config.workspace_path) ?? {
        current: makeEmotionState(0.5),
        baseline: makeEmotionState(0.5),
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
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
      try {
        const state = await this.behaviorRuntimeStore.getOrCreateState({
          tenant_id: this.config.agent_id,
          character_id: this.getBehaviorCharacterId(),
          user_id: goalUserId,
          session_id: sessionIdForKernel,
          domain_profile: domainProfileForKernel,
        });
        const synced = runTimeSync(state, { now: enrichedEvent.timestamp });
        await this.behaviorRuntimeStore.saveState(synced.next_state);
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

      if (kernelEntry.entry_mode === 's1_only') {
        const system1StartedAt = Date.now();
        const resolvedSystem1 = await runInternalOnlySystem1({
          config: this.config,
          workspacePath: this.config.workspace_path,
          trigger: triggerClass === 'social_notification' ? 'social_notification' : 'system_event',
          content: enrichedEvent.content,
          wiEntries: this.wiStore.getAllEntries(),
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
          impulse: this.makeNeutralImpulse(),
          emotion: emotionSnapshot,
          system1: system1Output,
          kernel_entry: nextKernelEntry,
        };
      }

      const result: ActionList = {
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
        impulse: this.makeNeutralImpulse(),
        emotion: emotionSnapshot,
        system1: system1Output,
        kernel_entry: nextKernelEntry,
      };
      return result;
    }

    // Auto-close matched open commitment when user explicitly confirms completion.
    if (enrichedEvent.trigger === 'user_message') {
      const autoClosed = this.structuredMemoryStore.autoCloseCommitmentFromUserMessage(
        enrichedEvent.content,
        { nowIso: enrichedEvent.timestamp },
      );
      if (autoClosed) {
        this.structuredMemoryStore.addEpisode(
          `Commitment closed by user confirmation: ${autoClosed.content}`,
          {
            salience: 0.7,
            tags: ['commitment', 'closure'],
            source: 'commitment_auto_close',
            createdAt: enrichedEvent.timestamp,
          },
        );
      }
    }

    const guestPreviewLimitedExecution =
      chatSurface === 'guest_preview'
      && kernelEntry.accepted === true
      && kernelEntry.entry_mode === 'limited'
      && kernelEntry.capabilities?.state_update_allowed === true
      && (enrichedEvent.trigger === 'user_message'
        || enrichedEvent.trigger === 'direct_message')
        ? await this.runGuestPreviewLimitedResult({
            enrichedEvent,
            kernelEntry,
            runKind,
            debugCapabilityLevel,
            goalUserId,
            sessionIdForKernel,
            domainProfileForKernel,
            domainPolicy,
          })
        : null;

    // Run coordinator pipeline
    const result =
      guestPreviewLimitedExecution?.result ??
      await this.pipeline.run(enrichedEvent);
    result.kernel_entry = {
      ...kernelEntry,
      run_kind: runKind,
      debug_capability_level: debugCapabilityLevel,
      trigger_class: enrichedEvent.trigger,
      ...(guestPreviewLimitedExecution?.result.kernel_entry ?? {}),
    };
    applyBehaviorKernelDeliveryPolicies({
      trigger: enrichedEvent.trigger,
      result,
    });

    let limitedPlan: Awaited<ReturnType<typeof runBehaviorKernelLimitedEntry>> | null =
      guestPreviewLimitedExecution?.limitedPlan ?? null;
    let limitedDeliveryAttempt: ReturnType<typeof beginDeliveryAttempt> | null =
      guestPreviewLimitedExecution?.limitedDeliveryAttempt ?? null;
    let proactiveRetellingConsumption: {
      hook: Awaited<ReturnType<typeof runBehaviorKernelLimitedProactiveEntry>> extends infer T ? T extends { pending_retelling_hook: infer H } ? H : never : never;
      retelling_hook_consumed: boolean;
    } | null = null;
    if (
      !guestPreviewLimitedExecution
      && result.kernel_entry?.accepted === true
      && result.kernel_entry.entry_mode === 'limited'
      && result.kernel_entry.capabilities?.state_update_allowed === true
      && (enrichedEvent.trigger === 'user_message' || enrichedEvent.trigger === 'direct_message')
    ) {
      const reactiveInterpretation = mapLegacySystem1ToBehaviorInterpretation({
        trigger: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
        system1: result.system1,
        eventContent: enrichedEvent.content,
      });
      limitedPlan = await runBehaviorKernelLimitedEntry({
        runtimeStore: this.behaviorRuntimeStore,
        publicLifeStore: this.publicLifeStore,
        tenant_id: this.config.agent_id,
        character_id: this.getBehaviorCharacterId(),
        user_id: goalUserId,
        session_id: sessionIdForKernel,
        domain_profile: domainProfileForKernel,
        chat_surface: chatSurface,
        event: {
          type: enrichedEvent.trigger === 'direct_message' ? 'direct_message' : 'user_message',
          content: enrichedEvent.content,
          timestamp: enrichedEvent.timestamp,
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
          limited_behavior_stance: limitedPlan.behavior_stance,
          limited_rule_id: limitedPlan.rule_id,
          limited_rule_summary: limitedPlan.rule_summary,
          limited_decision_summary: projectLimitedDecisionSummary({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_reason_family: projectLimitedReasonFamily({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_stability_band: projectLimitedStabilityBand({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_decision_basis: limitedPlan.decision_basis,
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
          limited_reply_validation_errors: [],
          limited_s2_attempted: false,
          limited_s2_act_eligible: false,
          limited_s2_source: 'dropped',
        };
      } else {
        const plannerDeliveryMode = mapPlannerDeliveryStyleToDeliveryMode(
          limitedPlan.plan.speech_act_blueprint.delivery_style,
        );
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
          character_voice_summary: this.buildCharacterVoiceSummary(),
          style_envelope: extractStyleEnvelope(this.config.workspace_path),
          system2Config: buildLimitedS2System2Config(this.config),
        });
        const candidateReply = limitedS2.eligible ? limitedS2.reply : result.reply;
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
        const enforced = enforceLimitedReply({
          reply: candidateReply,
          actions: candidateActions,
          plan: normalizedPlan,
          language: this.config.character_language,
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
        result.actions = enforced.actions.map((action) =>
          action.type === 'reply'
            ? { ...action, delivery_mode: plannerDeliveryMode }
            : action,
        );
        result.kernel_entry = {
          ...result.kernel_entry,
          limited_behavior_stance: limitedPlan.behavior_stance,
          limited_act_type: limitedPlan.plan.speech_act_blueprint.act_type,
          limited_rule_id: limitedPlan.rule_id,
          limited_rule_summary: limitedPlan.rule_summary,
          limited_decision_summary: projectLimitedDecisionSummary({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_reason_family: projectLimitedReasonFamily({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_stability_band: projectLimitedStabilityBand({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_content_frame: projectLimitedContentFrame(normalizedPlan),
          limited_decision_basis: limitedPlan.decision_basis,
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
      && enrichedEvent.trigger === 'proactive_authorized'
    ) {
      const proactiveInterpretation = mapLegacySystem1ToBehaviorInterpretation({
        trigger: 'proactive_authorized',
        system1: result.system1,
        domain_policy: domainPolicy,
      });
      const proactiveResult = await runBehaviorKernelLimitedProactiveEntry({
        runtimeStore: this.behaviorRuntimeStore,
        publicLifeStore: this.publicLifeStore,
        tenant_id: this.config.agent_id,
        character_id: this.getBehaviorCharacterId(),
        user_id: goalUserId,
        session_id: sessionIdForKernel,
        domain_profile: domainProfileForKernel,
        event: {
          type: 'proactive_authorized',
          timestamp: enrichedEvent.timestamp,
        },
        interpretation: proactiveInterpretation,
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
          limited_behavior_stance: proactiveResult.behavior_stance,
          limited_act_type: proactiveResult.attempted_act_type,
          limited_rule_id: proactiveResult.rule_id,
          limited_rule_summary: proactiveResult.rule_summary,
          limited_decision_summary: projectLimitedDecisionSummary({
            rule_id: proactiveResult.rule_id,
            decision_basis: proactiveResult.decision_basis,
          }),
          limited_reason_family: projectLimitedReasonFamily({
            rule_id: proactiveResult.rule_id,
            decision_basis: proactiveResult.decision_basis,
          }),
          limited_stability_band: projectLimitedStabilityBand({
            rule_id: proactiveResult.rule_id,
            decision_basis: proactiveResult.decision_basis,
          }),
          s1_audit: buildKernelS1Audit(proactiveInterpretation, result.metrics?.degraded === true),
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
        limitedPlan = proactiveResult;
        proactiveRetellingConsumption = {
          hook: proactiveResult.pending_retelling_hook,
          retelling_hook_consumed: proactiveResult.retelling_hook_consumption_pending,
        };

        const plannerDeliveryMode = mapPlannerDeliveryStyleToDeliveryMode(
          limitedPlan.plan.speech_act_blueprint.delivery_style,
        );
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
          character_voice_summary: this.buildCharacterVoiceSummary(),
          style_envelope: extractStyleEnvelope(this.config.workspace_path),
          system2Config: buildLimitedS2System2Config(this.config),
        });
        const candidateReply = limitedS2.reply;
        const candidateActions = candidateReply
          ? result.actions.map((action) =>
              action.type === 'reply'
                ? { ...action, content: candidateReply }
                : action,
            )
          : result.actions;
        const proactiveFailurePolicy = limitedS2.failure_reason
          ? resolveFailurePolicy({
              trigger: 'proactive_authorized',
              failure_node: limitedS2.failure_reason,
              safe_template_fallback_enabled: true,
              safe_to_retry: false,
            })
          : null;
        const proactiveFailureNode = limitedS2.failure_reason ?? 'S2_CONSTRAINT_VIOLATION';
        const enforced = enforceLimitedReply({
          reply: candidateReply,
          actions: candidateActions,
          plan: normalizedPlan,
          language: this.config.character_language,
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
        result.actions = enforced.actions.map((action) =>
          action.type === 'reply'
            ? { ...action, delivery_mode: plannerDeliveryMode }
            : action,
        );
        result.kernel_entry = {
          ...result.kernel_entry,
          limited_behavior_stance: limitedPlan.behavior_stance,
          limited_act_type: limitedPlan.plan.speech_act_blueprint.act_type,
          limited_rule_id: limitedPlan.rule_id,
          limited_rule_summary: limitedPlan.rule_summary,
          limited_decision_summary: projectLimitedDecisionSummary({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_reason_family: projectLimitedReasonFamily({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_stability_band: projectLimitedStabilityBand({
            rule_id: limitedPlan.rule_id,
            decision_basis: limitedPlan.decision_basis,
          }),
          limited_content_frame: projectLimitedContentFrame(normalizedPlan),
          limited_decision_basis: limitedPlan.decision_basis,
          s1_audit: buildKernelS1Audit(proactiveInterpretation, result.metrics?.degraded === true),
          failure_policy: proactiveEnforcementPolicy
            ? buildKernelFailurePolicyAudit(
                proactiveFailureNode,
                proactiveEnforcementPolicy,
                's2',
              )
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

    if (limitedPlan && limitedPlan.status === 'ready') {
      result.planner_audit = {
        reply_length: limitedPlan.plan.interaction_constraints.reply_length,
        delivery_style: limitedPlan.plan.speech_act_blueprint.delivery_style,
        act_type: limitedPlan.plan.speech_act_blueprint.act_type,
        question_budget: limitedPlan.plan.interaction_constraints.question_count_max,
        may_ask_question: limitedPlan.plan.interaction_constraints.may_ask_question,
        max_new_info_units: limitedPlan.plan.interaction_constraints.max_new_information_units,
        emotional_tone: limitedPlan.plan.content_strategy.emotional_tone,
        core_message_preview: limitedPlan.plan.content_strategy.core_message.substring(0, 100),
        rule_id: limitedPlan.rule_id,
        behavior_stance: limitedPlan.behavior_stance,
      };
    }

    await runBehaviorKernelDeliveryOrchestration({
      dispatcher: this.dispatcher,
      result,
      limitedDeliveryAttempt,
      behaviorRuntimeStore: this.behaviorRuntimeStore,
      publicLifeStore: this.publicLifeStore,
      proactiveRetellingConsumption,
      committed_at: enrichedEvent.timestamp,
    });

    finalizeBehaviorTurnStateSettlement({
      result,
      enrichedEvent,
      prevLastInteraction,
      session_timeout_hours: this.config.session_timeout_hours,
      runKind,
      debugCapabilityLevel,
      limitedPlan: limitedPlan && limitedPlan.status === 'ready' ? limitedPlan : null,
      traceContext,
      traceWriter: this.traceWriter,
      chatHistory: this.chatHistory,
      goalRuntimeStore: this.goalRuntimeStore,
      goalUserId,
      proactiveScheduler: this.proactiveScheduler,
    });

    return result;
  }

  /**
   * Apply a model override at runtime — updates config in-place so the next
   * pipeline run uses the new model. No restart needed.
   */
  applyModelOverride(role: 's1' | 's2', entry: ModelEntry): void {
    if (role === 's1') {
      this.config.system1_base_url = entry.base_url;
      this.config.system1_model = entry.model_id;
      this.config.s1_api_key = entry.api_key;
      this.config.system1_api_format = entry.api_format ?? 'anthropic';
      console.log(`[alan-engine] S1 model switched to "${entry.label}" (${entry.model_id} @ ${entry.base_url}, format=${entry.api_format})`);
    } else {
      this.config.system2_base_url = entry.base_url;
      this.config.system2_model = entry.model_id;
      this.config.s2_api_key = entry.api_key;
      this.config.system2_api_format = entry.api_format ?? 'anthropic';
      console.log(`[alan-engine] S2 model switched to "${entry.label}" (${entry.model_id} @ ${entry.base_url}, format=${entry.api_format})`);
    }
  }

  reloadCardRuntime(): void {
    this.pipeline.invalidateCardDataCache();
  }

  reloadPresetRuntime(): void {
    this.pipeline.invalidatePresetCache();
  }

  reloadRuntimeCaches(): void {
    this.pipeline.invalidateRuntimeCaches();
  }

  getGoalState(userId: string): import('../goals/runtime.js').GoalUserState {
    return this.goalRuntimeStore.getUserState(userId);
  }

  getGoalAudit(
    userId: string,
    query?: import('../goals/runtime.js').GoalAuditQuery,
  ): import('../goals/runtime.js').GoalAuditEntry[] {
    return this.goalRuntimeStore.getUserAudit(userId, query);
  }

  setMissionGoals(
    userId: string,
    mission: { primary_goal_id: string; secondary_goal_id?: string },
  ): import('../goals/runtime.js').GoalUserState {
    return this.goalRuntimeStore.setMission(userId, mission);
  }

  clearMissionGoals(userId: string): import('../goals/runtime.js').GoalUserState {
    return this.goalRuntimeStore.clearMission(userId);
  }

  swapMissionGoals(userId: string): import('../goals/runtime.js').GoalSwapResult {
    return this.goalRuntimeStore.swapMissionGoals(userId);
  }

  getMemoryExtractionProfileInfo(): {
    path: string;
    file_exists: boolean;
    profile: MemoryExtractionProfile;
  } {
    return {
      path: this.memoryExtractionProfilePath,
      file_exists: fs.existsSync(this.memoryExtractionProfilePath),
      profile: this.structuredMemoryStore.getExtractionProfile(),
    };
  }

  reloadMemoryExtractionProfile(): {
    path: string;
    file_exists: boolean;
    loaded: boolean;
    source: 'file' | 'default' | 'cached';
    profile: MemoryExtractionProfile;
    message: string;
  } {
    const exists = fs.existsSync(this.memoryExtractionProfilePath);
    if (!exists) {
      this.structuredMemoryStore.resetExtractionProfile();
      return {
        path: this.memoryExtractionProfilePath,
        file_exists: false,
        loaded: false,
        source: 'default',
        profile: this.structuredMemoryStore.getExtractionProfile(),
        message: 'profile file not found, default profile applied',
      };
    }

    const profile = StructuredMemoryStore.loadExtractionProfile(
      this.memoryExtractionProfilePath,
    );
    if (!profile) {
      return {
        path: this.memoryExtractionProfilePath,
        file_exists: true,
        loaded: false,
        source: 'cached',
        profile: this.structuredMemoryStore.getExtractionProfile(),
        message: 'profile file exists but is invalid JSON or unreadable',
      };
    }

    this.structuredMemoryStore.setExtractionProfile(profile);
    return {
      path: this.memoryExtractionProfilePath,
      file_exists: true,
      loaded: true,
      source: 'file',
      profile: this.structuredMemoryStore.getExtractionProfile(),
      message: 'memory extraction profile reloaded from file',
    };
  }

  getProactivePolicyInfo(): {
    path: string;
    file_exists: boolean;
    policy: ProactiveRuntimePolicy;
  } {
    return {
      path: this.proactivePolicyPath,
      file_exists: fs.existsSync(this.proactivePolicyPath),
      policy: this.proactivePolicy,
    };
  }

  listProactivePolicyTemplates(): ProactivePolicyTemplate[] {
    return PROACTIVE_POLICY_TEMPLATES.map((template) => ({
      id: template.id,
      label: template.label,
      description: template.description,
    }));
  }

  applyProactivePolicyTemplate(
    templateId: string,
    metadata?: { actor?: string; reason?: string },
  ): ProactiveRuntimePolicy | null {
    const template = PROACTIVE_POLICY_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return null;
    this.proactivePolicy = this.mergeProactivePolicy(
      this.defaultProactivePolicy(),
      template.patch,
    );
    this.writeProactivePolicy(this.proactivePolicy);
    this.writeProactivePolicyAudit({
      action: 'apply_template',
      template_id: template.id,
      actor: metadata?.actor,
      reason: metadata?.reason,
      patch: template.patch,
      policy: this.proactivePolicy,
    });
    return this.proactivePolicy;
  }

  getProactivePolicyAudit(limit = 20): ProactivePolicyAuditEntry[] {
    const safeLimit = Number.isFinite(limit)
      ? Math.min(Math.max(Math.trunc(limit), 1), 200)
      : 20;
    try {
      if (!fs.existsSync(this.proactivePolicyAuditPath)) return [];
      const raw = fs.readFileSync(this.proactivePolicyAuditPath, 'utf-8').trim();
      if (!raw) return [];
      const lines = raw.split('\n');
      const records: ProactivePolicyAuditEntry[] = [];
      for (let i = lines.length - 1; i >= 0 && records.length < safeLimit; i--) {
        try {
          records.push(JSON.parse(lines[i]) as ProactivePolicyAuditEntry);
        } catch {
          // ignore malformed jsonl lines
        }
      }
      return records;
    } catch {
      return [];
    }
  }

  evaluateProactiveNow(
    input: ProactiveEvaluateInput = {},
  ): ProactiveEvaluateResult {
    const now = this.resolveNow(input.now_iso);
    const nowIso = now.toISOString();
    const emotion = this.buildEvaluationEmotion(nowIso, input.emotion_override);
    const hoursSinceLastInteraction = this.resolveHoursSinceLastInteraction(
      now,
      emotion,
      input.hours_since_last_interaction,
    );
    const localHour = this.resolveLocalHour(now, input.local_hour);
    const dueCommitments = input.due_commitments
      ?? this.structuredMemoryStore
        .getDueCommitmentsForReminder(nowIso, 5, 6)
        .map((item) => ({
          id: item.id,
          content: item.content,
          due_at: item.due_at,
        }));
    const goalUserId = typeof input.goal_user_id === 'string'
      && input.goal_user_id.trim().length > 0
      ? input.goal_user_id.trim()
      : 'default';
    const goalInfluence = this.goalRuntimeStore.getActiveProactiveInfluence(
      goalUserId,
      this.config.character_language ?? 'en',
    );
    const proactiveState = this.readProactiveState();

    const triggerEval = evaluateTriggers({
      emotion,
      hoursSinceLastInteraction,
      localHour,
      dueCommitments,
      nowIso,
      lastTriggerAtByType: proactiveState.last_trigger_at,
      cooldownHoursByType: this.getTriggerCooldownHours(),
      quietHours: this.getQuietHoursPolicy(),
      priorityBiasByType: goalInfluence.priority_bias_by_type,
      suppressedTypes: goalInfluence.suppress_types,
      thresholds: {
        emotionMinLonging: this.config.proactive_trigger_emotion_min_longing,
        emotionMinGapHours: this.config.proactive_trigger_emotion_min_gap_hours,
        emotionMessageMinLonging: this.config.proactive_trigger_emotion_message_min_longing,
        idleMinGapHours: this.config.proactive_trigger_idle_min_gap_hours,
        idleMessageMinGapHours: this.config.proactive_trigger_idle_message_min_gap_hours,
      },
    });
    const suppressionSummary = this.buildSuppressionSummary(
      triggerEval.candidates,
    );

    return {
      now_iso: nowIso,
      local_hour: localHour,
      hours_since_last_interaction: hoursSinceLastInteraction,
      due_commitments_count: dueCommitments.length,
      winner: triggerEval.winner,
      candidates: triggerEval.candidates,
      suppression_summary: suppressionSummary,
      goal_context: {
        user_id: goalInfluence.user_id,
        source: goalInfluence.source,
        primary_goal_id: goalInfluence.primary_goal_id,
        secondary_goal_id: goalInfluence.secondary_goal_id,
        primary_prompt_hint: goalInfluence.primary_prompt_hint,
        secondary_prompt_hint: goalInfluence.secondary_prompt_hint,
        priority_bias_by_type: goalInfluence.priority_bias_by_type,
        suppress_types: goalInfluence.suppress_types,
      },
      policy: this.proactivePolicy,
    };
  }

  updateProactivePolicy(
    patch: ProactivePolicyPatch,
    metadata?: { actor?: string; reason?: string },
  ): ProactiveRuntimePolicy {
    this.proactivePolicy = this.mergeProactivePolicy(this.proactivePolicy, patch);
    this.writeProactivePolicy(this.proactivePolicy);
    this.writeProactivePolicyAudit({
      action: 'update',
      template_id: this.proactivePolicy.template_id,
      actor: metadata?.actor,
      reason: metadata?.reason,
      patch,
      policy: this.proactivePolicy,
    });
    return this.proactivePolicy;
  }

  resetProactivePolicy(metadata?: { actor?: string; reason?: string }): ProactiveRuntimePolicy {
    this.proactivePolicy = this.defaultProactivePolicy();
    this.writeProactivePolicy(this.proactivePolicy);
    this.writeProactivePolicyAudit({
      action: 'reset',
      template_id: this.proactivePolicy.template_id,
      actor: metadata?.actor,
      reason: metadata?.reason,
      policy: this.proactivePolicy,
    });
    return this.proactivePolicy;
  }

  destroy(): void {
    this.destroyed = true;
    if (this.archiveTimer) clearInterval(this.archiveTimer);
    this.proactiveScheduler?.destroy();
  }

  /** @deprecated Use proactive scheduler instead. Kept for backward compatibility. */
  stopSocialLoop(): void {
    this.proactiveScheduler?.destroy();
  }

  private async registerAgent(): Promise<void> {
    if (!this.config.event_bus_url) return;
    try {
      await fetch(`${this.config.event_bus_url}/agents/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: this.config.agent_id,
          name: this.config.agent_id,
          status: 'online',
        }),
      });
      console.log(`[alan-engine] registered agent "${this.config.agent_id}" with event bus`);
    } catch (err) {
      console.warn('[alan-engine] agent registration failed (non-fatal):', err);
    }
  }

  /**
   * Adaptive proactive scheduler — replaces fixed 30s setInterval.
   * Polls event bus and runs social events through the pipeline.
   * Schedule adapts based on impulse/emotion state after each run.
   */
  private startProactiveScheduler(): void {
    if (!this.config.event_bus_url) return;

    const tick = async () => {
      if (this.destroyed) return;
      let ranPipeline = false;
      try {
        // Heartbeat
        await fetch(`${this.config.event_bus_url}/agents/${this.config.agent_id}/heartbeat`, {
          method: 'POST',
        });
        if (this.destroyed) return;
        // Poll events
        const res = await fetch(
          `${this.config.event_bus_url}/agents/${this.config.agent_id}/events?limit=10`,
        );
        if (this.destroyed) return;
        if (res.ok) {
          const events = (await res.json()) as SocialEvent[];
          if (this.destroyed) return;
          for (const evt of events) {
            if (this.destroyed) return;
            const mapped = mapSocialEvent(evt);
            if (mapped) {
              ranPipeline = true;
              // run() calls reschedule() internally after each pipeline run
              await this.run(mapped);
              if (this.destroyed) return;
            }
          }
        }
      } catch {
        // Silent — event bus may be down
      }

      // No social events this tick: evaluate proactive triggers from time + emotion + memory.
      if (!ranPipeline) {
        const now = new Date();
        const nowIso = now.toISOString();
        const emotionState = this.getSchedulingEmotionSnapshot(nowIso);
        const lastInteraction = new Date(emotionState.last_interaction);
        const hoursSinceLastInteraction = Math.max(
          0,
          (now.getTime() - lastInteraction.getTime()) / 3_600_000,
        );
        const timezoneOffset = this.config.proactive_timezone_offset_hours
          ?? -(now.getTimezoneOffset() / 60);
        const localHour = (now.getUTCHours() + timezoneOffset + 24) % 24;
        const proactiveState = this.readProactiveState();

        const dueCommitments = this.structuredMemoryStore
          .getDueCommitmentsForReminder(nowIso, 5, 6)
          .map((item) => ({
            id: item.id,
            content: item.content,
            due_at: item.due_at,
          }));
        const triggerEval = this.evaluateProactiveNow({
          now_iso: nowIso,
          local_hour: localHour,
          hours_since_last_interaction: hoursSinceLastInteraction,
          due_commitments: dueCommitments,
        });

        if (
          triggerEval.winner.fired
          && triggerEval.winner.suggestedAction === 'message'
        ) {
          if (this.destroyed) return;
          ranPipeline = true;
          this.proactiveSink?.setTyping?.(true);
          try {
            const result = await this.run({
              trigger: 'heartbeat',
              content: `[ProactiveTrigger:${triggerEval.winner.type}] ${triggerEval.winner.reason}`,
              timestamp: nowIso,
              metadata: {
                client_id: triggerEval.goal_context.user_id,
                proactive_trigger: triggerEval.winner.type,
                proactive_reason: triggerEval.winner.reason,
                proactive_confidence: triggerEval.winner.confidence,
                proactive_trigger_rank: triggerEval.winner.metadata?.trigger_rank,
                proactive_suggested_action: triggerEval.winner.suggestedAction,
                proactive_metadata: triggerEval.winner.metadata,
                goal_user_id: triggerEval.goal_context.user_id,
                goal_primary: triggerEval.goal_context.primary_goal_id,
                goal_secondary: triggerEval.goal_context.secondary_goal_id,
                goal_source: triggerEval.goal_context.source,
                goal_primary_hint: triggerEval.goal_context.primary_prompt_hint,
                goal_secondary_hint: triggerEval.goal_context.secondary_prompt_hint,
              },
            });
            if (this.destroyed) return;

            if (result.reply) {
              this.pushProactiveMessage(result.reply, {
                triggerReason: triggerEval.winner.reason,
                triggerType: triggerEval.winner.type,
                triggerConfidence: triggerEval.winner.confidence,
                triggerRank: typeof triggerEval.winner.metadata?.trigger_rank === 'number'
                  ? triggerEval.winner.metadata.trigger_rank
                  : undefined,
                triggerMetadata: triggerEval.winner.metadata,
                goalContext: {
                  userId: triggerEval.goal_context.user_id,
                  source: triggerEval.goal_context.source,
                  primaryGoalId: triggerEval.goal_context.primary_goal_id,
                  secondaryGoalId: triggerEval.goal_context.secondary_goal_id,
                  primaryPromptHint: triggerEval.goal_context.primary_prompt_hint,
                  secondaryPromptHint: triggerEval.goal_context.secondary_prompt_hint,
                },
              });
            }

            const commitmentId = triggerEval.winner.metadata?.commitment_id;
            if (typeof commitmentId === 'number') {
              this.structuredMemoryStore.markCommitmentReminded(
                commitmentId,
                nowIso,
              );
            }

            if (triggerEval.winner.type !== 'none') {
              this.writeProactiveState({
                last_trigger_at: {
                  ...(proactiveState.last_trigger_at ?? {}),
                  [triggerEval.winner.type]: nowIso,
                },
              });
            }
          } finally {
            if (!this.destroyed) {
              this.proactiveSink?.setTyping?.(false);
            }
          }
        } else {
          if (this.destroyed) return;
          const state = this.readLifeLoopState();
          const lifeEvent = maybeGenerateLifeEvent({
            nowIso,
            localHour,
            hoursSinceLastInteraction,
            lastEventAt: state.last_event_at,
          });
          if (lifeEvent) {
            this.structuredMemoryStore.addEpisode(lifeEvent.content, {
              salience: 0.45,
              tags: lifeEvent.tags,
              source: 'life_loop',
              createdAt: nowIso,
            });
            this.writeLifeLoopState({ last_event_at: nowIso });
          }
        }
      }

      // If this tick did not run the pipeline, we still need to schedule the next tick.
      if (!this.destroyed && !ranPipeline) {
        this.proactiveScheduler?.reschedule(
          this.makeNeutralImpulse(),
          this.getSchedulingEmotionSnapshot(new Date().toISOString()),
          'suppress',
        );
      }
    };

    this.proactiveScheduler = new ProactiveScheduler(tick, {
      base_minutes: this.config.proactive_base_minutes,
      timezone_offset_hours: this.config.proactive_timezone_offset_hours,
      min_minutes: this.config.proactive_min_minutes,
      max_minutes: this.config.proactive_max_minutes,
    });

    // Initial schedule: start with a moderate first check
    const emotionState = this.emotionStore.read(this.config.workspace_path);
    if (emotionState) {
      this.proactiveScheduler.reschedule(
        this.makeNeutralImpulse(),
        emotionState,
        'suppress',
      );
    } else {
      // No emotion state yet (first boot) — do a check in 30s
      this.proactiveScheduler.reschedule(
        this.makeNeutralImpulse(),
        {
          current: makeEmotionState(0.5),
          baseline: makeEmotionState(0.5),
          suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
          last_interaction: new Date().toISOString(),
          session_start: new Date().toISOString(),
        },
        'suppress',
      );
    }

    console.log(`[alan-engine] proactive scheduler started (adaptive interval)`);
  }

  private resolveNow(nowIso?: string): Date {
    if (!nowIso) return new Date();
    const parsed = new Date(nowIso);
    if (Number.isFinite(parsed.getTime())) return parsed;
    return new Date();
  }

  private buildEvaluationEmotion(
    nowIso: string,
    override?: Partial<EmotionSnapshot['current']>,
  ): EmotionSnapshot {
    const base = this.getSchedulingEmotionSnapshot(nowIso);
    if (!override || Object.keys(override).length === 0) return base;
    return {
      ...base,
      current: {
        ...base.current,
        joy: this.clamp01(override.joy, base.current.joy),
        sadness: this.clamp01(override.sadness, base.current.sadness),
        anger: this.clamp01(override.anger, base.current.anger),
        anxiety: this.clamp01(override.anxiety, base.current.anxiety),
        longing: this.clamp01(override.longing, base.current.longing),
        trust: this.clamp01(override.trust, base.current.trust),
      },
    };
  }

  private resolveHoursSinceLastInteraction(
    now: Date,
    emotion: EmotionSnapshot,
    overrideHours?: number,
  ): number {
    if (typeof overrideHours === 'number' && Number.isFinite(overrideHours)) {
      return Math.max(0, overrideHours);
    }
    const lastInteraction = new Date(emotion.last_interaction);
    return Math.max(
      0,
      (now.getTime() - lastInteraction.getTime()) / 3_600_000,
    );
  }

  private buildSuppressionSummary(
    candidates: TriggerEvaluation['candidates'],
  ): ProactiveEvaluateResult['suppression_summary'] {
    const byReason: Record<string, number> = {};
    let totalSuppressed = 0;

    for (const candidate of candidates) {
      if (candidate.fired) continue;
      const suppressionReason = candidate.metadata?.suppression_reason;
      if (typeof suppressionReason !== 'string' || suppressionReason.length === 0) {
        continue;
      }
      totalSuppressed += 1;
      byReason[suppressionReason] = (byReason[suppressionReason] ?? 0) + 1;
    }

    let topReason: string | null = null;
    let topCount = 0;
    for (const [reason, count] of Object.entries(byReason)) {
      if (count > topCount) {
        topReason = reason;
        topCount = count;
      }
    }

    return {
      total_suppressed: totalSuppressed,
      by_reason: byReason,
      top_reason: topReason,
    };
  }

  private resolveLocalHour(now: Date, overrideLocalHour?: number): number {
    if (typeof overrideLocalHour === 'number' && Number.isFinite(overrideLocalHour)) {
      return this.normalizeHour(overrideLocalHour, 12);
    }
    const timezoneOffset = this.config.proactive_timezone_offset_hours
      ?? -(now.getTimezoneOffset() / 60);
    return this.normalizeHour(now.getUTCHours() + timezoneOffset, now.getUTCHours());
  }

  private defaultProactivePolicy(): ProactiveRuntimePolicy {
    const configuredCooldowns: Partial<Record<ActiveProactiveTriggerType, number>> = {
      emotion: this.config.proactive_cooldown_emotion_hours,
      idle: this.config.proactive_cooldown_idle_hours,
      night_checkin: this.config.proactive_cooldown_night_checkin_hours,
      commitment_due: this.config.proactive_cooldown_commitment_due_hours,
    };
    const cooldown_hours_by_type: Partial<Record<ActiveProactiveTriggerType, number>> = {
      emotion: this.normalizePositiveNumber(
        configuredCooldowns.emotion,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.emotion,
      ),
      idle: this.normalizePositiveNumber(
        configuredCooldowns.idle,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.idle,
      ),
      night_checkin: this.normalizePositiveNumber(
        configuredCooldowns.night_checkin,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.night_checkin,
      ),
      commitment_due: this.normalizePositiveNumber(
        configuredCooldowns.commitment_due,
        DEFAULT_PROACTIVE_COOLDOWN_HOURS.commitment_due,
      ),
    };

    return {
      template_id: 'companion_default',
      cooldown_hours_by_type,
      quiet_hours: {
        enabled: true,
        start_hour: this.normalizeHour(this.config.proactive_quiet_hours_start, 23),
        end_hour: this.normalizeHour(this.config.proactive_quiet_hours_end, 7),
        urgent_confidence: this.clamp01(
          this.config.proactive_quiet_hours_urgent_confidence,
          0.92,
        ),
        allow_types: [...DEFAULT_PROACTIVE_QUIET_ALLOW_TYPES],
      },
    };
  }

  private buildCharacterVoiceSummary(): string | undefined {
    try {
      const identityPath = path.join(this.config.workspace_path, 'IDENTITY.md');
      const cardDataPath = path.join(this.config.workspace_path, 'internal', 'card-data.json');
      if (!fs.existsSync(identityPath)) return undefined;
      const identityMd = fs.readFileSync(identityPath, 'utf-8').slice(0, 800);
      let characterName = 'unknown';
      try {
        const cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')) as { character_name?: string };
        characterName = cardData?.character_name ?? 'unknown';
      } catch { /* card-data may not exist */ }
      return `Name: ${characterName}\n${identityMd}`;
    } catch {
      return undefined;
    }
  }

  private async runGuestPreviewLimitedResult(input: {
    enrichedEvent: CoordinatorEvent;
    kernelEntry: ReturnType<typeof decideBehaviorKernelEntry>;
    runKind: DebugRunKind;
    debugCapabilityLevel: DebugCapabilityLevel;
    goalUserId: string;
    sessionIdForKernel: string;
    domainProfileForKernel: DomainProfile;
    domainPolicy: ReturnType<typeof resolveDomainPolicy>;
  }): Promise<{
    result: ActionList;
    limitedPlan: Awaited<ReturnType<typeof runBehaviorKernelLimitedEntry>> | null;
    limitedDeliveryAttempt: ReturnType<typeof beginDeliveryAttempt> | null;
  }> {
    const emotionSnapshot = this.emotionStore.read(this.config.workspace_path) ?? {
      current: makeEmotionState(0.5),
      baseline: makeEmotionState(0.5),
      suppression: {
        count: 0,
        consecutive_hesitate: 0,
        accumulated: 0,
        last_suppress: null,
      },
      last_interaction: input.enrichedEvent.timestamp,
      session_start: input.enrichedEvent.timestamp,
    };

    const system1StartedAt = Date.now();
    const resolvedSystem1 = await runInternalOnlySystem1({
      config: this.config,
      workspacePath: this.config.workspace_path,
      trigger:
        input.enrichedEvent.trigger === 'direct_message'
          ? 'direct_message'
          : 'user_message',
      content: input.enrichedEvent.content,
      wiEntries: this.wiStore.getAllEntries(),
      emotionState: emotionSnapshot.current,
    });
    const system1Output =
      resolvedSystem1 ?? makeDegradedReactiveSystem1Output();
    const reactiveInterpretation = mapLegacySystem1ToBehaviorInterpretation({
      trigger:
        input.enrichedEvent.trigger === 'direct_message'
          ? 'direct_message'
          : 'user_message',
      system1: system1Output,
      domain_policy: input.domainPolicy,
      eventContent: input.enrichedEvent.content,
    });

    const result: ActionList = {
      trace_id: randomUUID(),
      decision: 'suppress',
      actions: [],
      metrics: {
        timestamp: input.enrichedEvent.timestamp,
        trigger: input.enrichedEvent.trigger,
        duration_ms: Date.now() - system1StartedAt,
        system1_ms: Date.now() - system1StartedAt,
        system2_ms: 0,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: [],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: resolvedSystem1 == null,
      },
      impulse: this.makeNeutralImpulse(),
      emotion: emotionSnapshot,
      system1: system1Output,
      kernel_entry: {
        ...input.kernelEntry,
        run_kind: input.runKind,
        debug_capability_level: input.debugCapabilityLevel,
        trigger_class: input.enrichedEvent.trigger,
        s1_audit: buildKernelS1Audit(
          reactiveInterpretation,
          resolvedSystem1 == null,
        ),
        delivery_audit: buildKernelDeliveryAudit('not_attempted'),
      },
    };

    const limitedPlan = await runBehaviorKernelLimitedEntry({
      runtimeStore: this.behaviorRuntimeStore,
      publicLifeStore: this.publicLifeStore,
      tenant_id: this.config.agent_id,
      character_id: this.getBehaviorCharacterId(),
      user_id: input.goalUserId,
      session_id: input.sessionIdForKernel,
      domain_profile: input.domainProfileForKernel,
      chat_surface: 'guest_preview',
      event: {
        type:
          input.enrichedEvent.trigger === 'direct_message'
            ? 'direct_message'
            : 'user_message',
        content: input.enrichedEvent.content,
        timestamp: input.enrichedEvent.timestamp,
      },
      system1: system1Output,
      domain_policy: input.domainPolicy,
    });

    if (limitedPlan.status !== 'ready') {
      const currentKernelEntry = (
        result.kernel_entry ?? input.kernelEntry
      ) as NonNullable<ActionList['kernel_entry']>;
      result.kernel_entry = {
        ...currentKernelEntry,
        limited_behavior_stance: limitedPlan.behavior_stance,
        limited_rule_id: limitedPlan.rule_id,
        limited_rule_summary: limitedPlan.rule_summary,
        limited_decision_summary: projectLimitedDecisionSummary({
          rule_id: limitedPlan.rule_id,
          decision_basis: limitedPlan.decision_basis,
        }),
        limited_reason_family: projectLimitedReasonFamily({
          rule_id: limitedPlan.rule_id,
          decision_basis: limitedPlan.decision_basis,
        }),
        limited_stability_band: projectLimitedStabilityBand({
          rule_id: limitedPlan.rule_id,
          decision_basis: limitedPlan.decision_basis,
        }),
        limited_decision_basis: limitedPlan.decision_basis,
        failure_policy: buildKernelFailurePolicyAudit(
          'PRECHECK_FAILED',
          {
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
          },
          'planner',
        ),
        delivery_audit: buildKernelDeliveryAudit('dropped_before_delivery'),
        ownership_audit: buildKernelOwnershipAudit(
          limitedPlan.ownership_stages,
          true,
        ),
        limited_reply_enforcement: 'dropped',
        limited_reply_validation_errors: [],
        limited_s2_attempted: false,
        limited_s2_act_eligible: false,
        limited_s2_source: 'dropped',
      };
      return { result, limitedPlan: null, limitedDeliveryAttempt: null };
    }

    const plannerDeliveryMode = mapPlannerDeliveryStyleToDeliveryMode(
      limitedPlan.plan.speech_act_blueprint.delivery_style,
    );
    const normalizedCognitiveModifiers = materializeCognitiveModifierProposals(
      limitedPlan.plan.cognitive_modifier_proposals,
    );
    const normalizedPlan = {
      ...limitedPlan.plan,
      cognitive_modifier_proposals: normalizedCognitiveModifiers.accepted.map(
        (item) => ({
          tag: item.tag,
          intensity: item.intensity,
          ttl_hours: item.ttl_hours,
          rationale: item.rationale,
        }),
      ),
    };
    const retellingContext = buildRetellingContextSummary({
      plan: normalizedPlan,
      decision_basis: limitedPlan.decision_basis,
      hook: limitedPlan.pending_retelling_hook,
    });

    const system2StartedAt = Date.now();
    const limitedS2 = await runLimitedS2Execution({
      state: limitedPlan.base_state,
      plan: normalizedPlan,
      situation_summary: `Latest user message: ${input.enrichedEvent.content}`,
      interpretation: reactiveInterpretation,
      domain_policy: input.domainPolicy,
      retelling_context: retellingContext,
      character_voice_summary: this.buildCharacterVoiceSummary(),
      style_envelope: extractStyleEnvelope(this.config.workspace_path),
      system2Config: buildLimitedS2System2Config(this.config),
    });
    const reactiveFailurePolicy = limitedS2.failure_reason
      ? resolveFailurePolicy({
          trigger:
            input.enrichedEvent.trigger === 'direct_message'
              ? 'direct_message'
              : 'user_message',
          failure_node: limitedS2.failure_reason,
          safe_template_fallback_enabled: true,
          safe_to_retry: false,
        })
      : null;
    const enforced = enforceLimitedReply({
      reply: limitedS2.reply,
      actions: limitedS2.reply
        ? [{ type: 'reply', content: limitedS2.reply }]
        : [],
      plan: normalizedPlan,
      language: this.config.character_language,
      limited_s2_attempted: limitedS2.attempted,
      limited_s2_act_eligible: limitedS2.eligible,
      enforce_planner_delivery_style: limitedS2.eligible,
      on_failure: reactiveFailurePolicy?.allow_safe_template_fallback
        ? 'fallback'
        : undefined,
    });
    const reactiveEnforcementPolicy = reactiveFailurePolicy ?? (
      enforced.enforcement === 'safe_fallback' &&
      enforced.validation_errors.length > 0
        ? resolveFailurePolicy({
            trigger:
              input.enrichedEvent.trigger === 'direct_message'
                ? 'direct_message'
                : 'user_message',
            failure_node: 'S2_CONSTRAINT_VIOLATION',
            safe_template_fallback_enabled: true,
            safe_to_retry: false,
          })
        : null
    );

    result.reply = enforced.reply;
    result.decision = enforced.reply ? 'reply' : 'suppress';
    result.actions = enforced.reply
      ? enforced.actions.map((action) =>
          action.type === 'reply'
            ? { ...action, delivery_mode: plannerDeliveryMode }
            : action,
        )
      : [];
    result.stream = enforced.reply
      ? makeQuickReplyStream(enforced.reply)
      : undefined;
    result.delivery_mode = plannerDeliveryMode;
    result.metrics = {
      ...result.metrics,
      duration_ms: Date.now() - system1StartedAt,
      system2_ms: Date.now() - system2StartedAt,
      actions: result.actions.map((action) => action.type),
    };
    const currentKernelEntry = (
      result.kernel_entry ?? input.kernelEntry
    ) as NonNullable<ActionList['kernel_entry']>;
    result.kernel_entry = {
      ...currentKernelEntry,
      limited_behavior_stance: limitedPlan.behavior_stance,
      limited_act_type: normalizedPlan.speech_act_blueprint.act_type,
      limited_rule_id: limitedPlan.rule_id,
      limited_rule_summary: limitedPlan.rule_summary,
      limited_decision_summary: projectLimitedDecisionSummary({
        rule_id: limitedPlan.rule_id,
        decision_basis: limitedPlan.decision_basis,
      }),
      limited_reason_family: projectLimitedReasonFamily({
        rule_id: limitedPlan.rule_id,
        decision_basis: limitedPlan.decision_basis,
      }),
      limited_stability_band: projectLimitedStabilityBand({
        rule_id: limitedPlan.rule_id,
        decision_basis: limitedPlan.decision_basis,
      }),
      limited_content_frame: projectLimitedContentFrame(normalizedPlan),
      limited_decision_basis: limitedPlan.decision_basis,
      failure_policy: reactiveEnforcementPolicy
        ? buildKernelFailurePolicyAudit(
            limitedS2.failure_reason ?? 'S2_CONSTRAINT_VIOLATION',
            reactiveEnforcementPolicy,
            's2',
          )
        : null,
      ownership_audit: buildKernelOwnershipAudit(
        limitedPlan.ownership_stages,
        true,
      ),
      tool_blueprint_audit: buildKernelToolBlueprintAudit(normalizedPlan),
      media_blueprint_audit: buildKernelMediaBlueprintAudit(
        normalizedPlan,
        false,
      ),
      cognitive_modifier_audit: buildKernelCognitiveModifierAudit(
        normalizedCognitiveModifiers,
      ),
      retelling_audit: retellingContext
        ? buildKernelRetellingAudit(retellingContext)
        : undefined,
      limited_reply_enforcement: enforced.enforcement,
      limited_reply_validation_errors: enforced.validation_errors,
      limited_s2_attempted: enforced.limited_s2_attempted,
      limited_s2_act_eligible: enforced.limited_s2_act_eligible,
      limited_s2_source: enforced.limited_s2_source,
    };

    const finalReplyText =
      typeof result.reply === 'string' && result.reply.trim().length > 0
        ? result.reply
        : '';

    return {
      result,
      limitedPlan,
      limitedDeliveryAttempt:
        finalReplyText.length > 0
          ? beginDeliveryAttempt({
              state: limitedPlan.base_state,
              plan: normalizedPlan,
              created_at: input.enrichedEvent.timestamp,
              message_text: finalReplyText,
            })
          : null,
    };
  }

  private loadProactivePolicy(): ProactiveRuntimePolicy {
    const base = this.defaultProactivePolicy();
    try {
      if (!fs.existsSync(this.proactivePolicyPath)) return base;
      const raw = fs.readFileSync(this.proactivePolicyPath, 'utf-8');
      const parsed = JSON.parse(raw) as ProactivePolicyPatch & {
        updated_at?: string;
      };
      const merged = this.mergeProactivePolicy(base, parsed);
      return {
        ...merged,
        updated_at: typeof parsed.updated_at === 'string'
          ? parsed.updated_at
          : merged.updated_at,
      };
    } catch {
      return base;
    }
  }

  private mergeProactivePolicy(
    base: ProactiveRuntimePolicy,
    patch: ProactivePolicyPatch,
  ): ProactiveRuntimePolicy {
    const cooldownPatch = patch.cooldown_hours_by_type ?? {};
    const quietPatch = patch.quiet_hours ?? {};
    const allowedTypes = this.normalizeAllowTypes(quietPatch.allow_types);
    return {
      template_id: typeof patch.template_id === 'string'
        ? patch.template_id
        : base.template_id,
      cooldown_hours_by_type: {
        emotion: this.normalizePositiveNumber(
          cooldownPatch.emotion,
          base.cooldown_hours_by_type.emotion ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.emotion,
        ),
        idle: this.normalizePositiveNumber(
          cooldownPatch.idle,
          base.cooldown_hours_by_type.idle ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.idle,
        ),
        night_checkin: this.normalizePositiveNumber(
          cooldownPatch.night_checkin,
          base.cooldown_hours_by_type.night_checkin
          ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.night_checkin,
        ),
        commitment_due: this.normalizePositiveNumber(
          cooldownPatch.commitment_due,
          base.cooldown_hours_by_type.commitment_due
          ?? DEFAULT_PROACTIVE_COOLDOWN_HOURS.commitment_due,
        ),
      },
      quiet_hours: {
        enabled: typeof quietPatch.enabled === 'boolean'
          ? quietPatch.enabled
          : base.quiet_hours.enabled,
        start_hour: this.normalizeHour(
          quietPatch.start_hour,
          base.quiet_hours.start_hour,
        ),
        end_hour: this.normalizeHour(
          quietPatch.end_hour,
          base.quiet_hours.end_hour,
        ),
        urgent_confidence: this.clamp01(
          quietPatch.urgent_confidence,
          base.quiet_hours.urgent_confidence,
        ),
        allow_types: allowedTypes.length > 0 ? allowedTypes : base.quiet_hours.allow_types,
      },
      updated_at: new Date().toISOString(),
    };
  }

  private writeProactivePolicy(policy: ProactiveRuntimePolicy): void {
    try {
      fs.writeFileSync(
        this.proactivePolicyPath,
        JSON.stringify(policy, null, 2),
        'utf-8',
      );
    } catch {
      // best-effort persistence
    }
  }

  private writeProactivePolicyAudit(
    entry: Omit<ProactivePolicyAuditEntry, 'id' | 'timestamp'>,
  ): void {
    const record: ProactivePolicyAuditEntry = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    try {
      fs.appendFileSync(
        this.proactivePolicyAuditPath,
        `${JSON.stringify(record)}\n`,
        'utf-8',
      );
    } catch {
      // best-effort audit persistence
    }
  }

  private normalizePositiveNumber(
    value: unknown,
    fallback: number,
  ): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return parsed;
  }

  private normalizeHour(
    value: unknown,
    fallback: number,
  ): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return ((Math.trunc(parsed) % 24) + 24) % 24;
  }

  private clamp01(
    value: unknown,
    fallback: number,
  ): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(1, Math.max(0, parsed));
  }

  private normalizeAllowTypes(
    raw: unknown,
  ): ActiveProactiveTriggerType[] {
    const allowed = new Set<ActiveProactiveTriggerType>([
      'emotion',
      'idle',
      'night_checkin',
      'commitment_due',
    ]);
    if (!Array.isArray(raw)) return [];
    const sanitized: ActiveProactiveTriggerType[] = [];
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      if (allowed.has(item as ActiveProactiveTriggerType)) {
        sanitized.push(item as ActiveProactiveTriggerType);
      }
    }
    return Array.from(new Set(sanitized));
  }

  private readProactiveState(): {
    last_trigger_at?: Partial<Record<ActiveProactiveTriggerType, string>>;
  } {
    try {
      if (!fs.existsSync(this.proactiveStatePath)) return {};
      const raw = fs.readFileSync(this.proactiveStatePath, 'utf-8');
      return JSON.parse(raw) as {
        last_trigger_at?: Partial<Record<ActiveProactiveTriggerType, string>>;
      };
    } catch {
      return {};
    }
  }

  private writeProactiveState(state: {
    last_trigger_at?: Partial<Record<ActiveProactiveTriggerType, string>>;
  }): void {
    try {
      fs.writeFileSync(
        this.proactiveStatePath,
        JSON.stringify(state, null, 2),
        'utf-8',
      );
    } catch {
      // best-effort persistence
    }
  }

  private getSchedulingEmotionSnapshot(
    nowIso: string,
  ): import('../types/index.js').EmotionSnapshot {
    const snapshot = this.emotionStore.read(this.config.workspace_path);
    if (snapshot) return snapshot;

    const baseline = makeEmotionState(0.5);
    return {
      current: baseline,
      baseline,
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
  }

  private readLifeLoopState(): { last_event_at?: string } {
    try {
      if (!fs.existsSync(this.lifeLoopStatePath)) return {};
      const raw = fs.readFileSync(this.lifeLoopStatePath, 'utf-8');
      return JSON.parse(raw) as { last_event_at?: string };
    } catch {
      return {};
    }
  }

  private writeLifeLoopState(state: { last_event_at?: string }): void {
    try {
      fs.writeFileSync(
        this.lifeLoopStatePath,
        JSON.stringify(state, null, 2),
        'utf-8',
      );
    } catch {
      // best-effort persistence
    }
  }

  private makeNeutralImpulse(): import('../types/index.js').ImpulseResult {
    return {
      value: 0.3,
      components: {
        base_impulse: 0.3,
        emotion_urgency: 0,
        suppression_pressure: 0,
        memory_pressure: 0,
        time_pressure: 0,
        event_importance: 0,
        user_message_increment: 0,
      },
      fire_threshold: 0.6,
      fired: false,
    };
  }

  pushProactiveMessage(
    content: string,
    options?: {
      triggerReason?: string;
      triggerType?: string;
      triggerConfidence?: number;
      triggerRank?: number;
      triggerMetadata?: Record<string, unknown>;
      goalContext?: {
        userId: string;
        source: 'baseline' | 'mission';
        primaryGoalId: string;
        secondaryGoalId?: string;
        primaryPromptHint?: string;
        secondaryPromptHint?: string;
      };
    },
  ): void {
    if (!content.trim()) return;
    this.proactiveSink?.enqueue({
      characterId: this.config.agent_id,
      content,
      triggerReason: options?.triggerReason,
      triggerType: options?.triggerType,
      triggerConfidence: options?.triggerConfidence,
      triggerRank: options?.triggerRank,
      triggerMetadata: options?.triggerMetadata,
      goalContext: options?.goalContext,
    });
  }

  private getTriggerCooldownHours(): Partial<
    Record<ActiveProactiveTriggerType, number>
  > {
    return this.proactivePolicy.cooldown_hours_by_type;
  }

  private getQuietHoursPolicy(): {
    enabled: boolean;
    startHour?: number;
    endHour?: number;
    urgentConfidence?: number;
    allowTypes?: ActiveProactiveTriggerType[];
  } {
    return {
      enabled: this.proactivePolicy.quiet_hours.enabled,
      startHour: this.proactivePolicy.quiet_hours.start_hour,
      endHour: this.proactivePolicy.quiet_hours.end_hour,
      urgentConfidence: this.proactivePolicy.quiet_hours.urgent_confidence,
      allowTypes: this.proactivePolicy.quiet_hours.allow_types,
    };
  }

  private detectColdStart(): void {
    const ws = this.config.workspace_path;

    // 1. Read card-data.json for character info
    const cardDataPath = path.join(ws, 'internal', 'card-data.json');
    let cardData: CardData | null = null;
    if (fs.existsSync(cardDataPath)) {
      try {
        cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')) as CardData;
      } catch {
        console.warn('[alan-engine] Failed to parse card-data.json');
      }
    }

    // 2. Check IDENTITY.md
    const identityPath = path.join(ws, 'IDENTITY.md');
    const identityExists = fs.existsSync(identityPath);
    if (!identityExists) {
      console.warn('[alan-engine] WARNING: IDENTITY.md not found — character identity is undefined');
    }

    // 3. Initialize emotion_state.md if missing
    const emotionPath = path.join(ws, 'emotion_state.md');
    let emotionInitialized = false;
    if (!fs.existsSync(emotionPath)) {
      const now = new Date().toISOString();
      const defaultState = makeEmotionState(0.5);
      const customState = Object.fromEntries(
        Object.entries(cardData?.behavioral_engine?.custom_emotions ?? {})
          .filter(([, cfg]) => cfg && Array.isArray(cfg.range) && cfg.range.length === 2)
          .map(([name, cfg]) => [name, Number(cfg.baseline)]),
      ) as Record<string, number>;
      this.emotionStore.write(ws, {
        current: defaultState,
        baseline: defaultState,
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        memory_pools: { attachment_pool: 0, stress_pool: 0 },
        custom_state: customState,
        last_interaction: now,
        session_start: now,
      });
      emotionInitialized = true;
    }

    // 4. Write initial IMPULSE.md if missing
    const impulsePath = path.join(ws, 'IMPULSE.md');
    if (!fs.existsSync(impulsePath)) {
      fs.writeFileSync(
        impulsePath,
        '# Impulse\n\nvalue: 0.300\nfired: false\ndecision: suppress\nnarrative: Engine cold start.\n',
        'utf-8',
      );
    }

    // 5. WI entry count
    const wiCount = this.wiStore.getAllEntries().length;

    // 6. Comprehensive cold start log
    console.log(
      '[alan-engine] Cold start status:\n' +
      `  character: ${cardData?.character_name ?? '(unknown)'}\n` +
      `  language: ${cardData?.detected_language ?? this.config.character_language}\n` +
      `  workspace: ${ws}\n` +
      `  IDENTITY.md: ${identityExists ? 'OK' : 'MISSING'}\n` +
      `  emotion_state: ${emotionInitialized ? 'initialized (defaults)' : 'loaded'}\n` +
      `  WI entries: ${wiCount}`,
    );
  }
}
