/**
 * Coordinator Pipeline — Central orchestrator of the Alan Engine.
 * PRD v6.0 §3.3
 *
 * System 1 call with degradation, real System 2 streaming LLM call.
 * All deterministic steps (emotion, impulse, decision, WI, prompt assembly) are real.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { EmotionDimension, EmotionSnapshot, EmotionState, MemoryPools, System1Output } from '../types/index.js';
import type { AlanConfig, CoordinatorMetrics, WIEntry } from '../types/actions.js';
import type { BehaviorKernelEntryRejectReason } from '../behavior/entry-guard.js';
import { parseDisplaySegments } from '../action/adapters/display-segment-parser.js';
import type {
  CoordinatorEvent,
  ActionList,
  PipelineContext,
  PipelineRunHooks,
} from './types.js';
import { Mutex } from './mutex.js';
import { S2Queue } from './s2-queue.js';
import { MemoryQueue } from './memory-queue.js';
import type { System1Config } from './system1/client.js';
import { buildSystem1Prompt } from './system1/prompt.js';
import { callSystem1WithRecovery } from './system1/retry.js';
import { callSystem2 } from './system2/client.js';
import type { System2Config } from './system2/types.js';
import { updateEmotion, makeEmotionState, makeDefaultHalfLife } from '../emotion/calculator.js';
import { narrativize, writeDirective } from '../emotion/narrativizer.js';
import { calculateImpulse } from '../impulse/calculator.js';
import { decideBehavior } from '../impulse/decision.js';
import { preFilter } from '../wi-engine/pre-filter.js';
import { buildWIDirectory } from '../wi-engine/directory.js';
import { scanEntries } from '../wi-engine/text-scanner.js';
import { scoreEntries } from '../wi-engine/semantic-scorer.js';
import { combineSignals } from '../wi-engine/combiner.js';
import type { SignalScores } from '../wi-engine/combiner.js';
import { activateEntries } from '../wi-engine/activation.js';
import {
  applyDisclosure,
  updateDisclosureState,
  DEFAULT_DISCLOSURE_CONFIG,
} from '../wi-engine/disclosure.js';
import type { DisclosureState } from '../wi-engine/disclosure.js';
import { evaluateState } from '../wi-engine/state-evaluator.js';
import { evaluateTemporal } from '../wi-engine/temporal-evaluator.js';
import { EmotionStateStore } from '../storage/emotion-state.js';
import { MetricsWriter } from '../storage/metrics.js';
import { TraceWriter } from '../storage/traces.js';
import type { TraceWIScore } from '../storage/traces.js';
import { resolveDebugCapabilityLevel, resolveDebugRunKind } from '../types/debug.js';
import type { FaultInjectionStore, FaultInjectionState } from '../storage/faults.js';
import { DEFAULT_FAULTS } from '../storage/faults.js';
import type { WIStore } from '../storage/wi-store.js';
import type { ChatHistoryStore } from '../storage/chat-history.js';
import { getEmbedding } from '../embedding/client.js';
import type { EmbeddingConfig } from '../embedding/client.js';
import { assemble, SAMPLING_PRESETS } from './prompt-assembler.js';
import { buildResponseLocaleDirective } from './response-locale-directive.js';
import { resolvePromptLocale } from './response-locale-directive.js';
import type { CardData } from '../card-import/mapper.js';
import type { BehavioralEngineConfig } from '../card-import/types.js';
import type { AlanPreset } from '../preset-import/types.js';
import { expandMacros } from '../preset-import/macros.js';
import { getGuardText } from '../quality/guards.js';
import { getBannedWordText } from '../quality/banned-words.js';
import { scanForBannedWords, sanitizeS1Output } from '../quality/post-processor.js';
import { resolveDeliveryMode } from '../action/adapters/delivery-modes.js';
import type { StructuredMemoryStore } from '../memory/store.js';
import type { FactMemory } from '../memory/types.js';
import type { DeliveryMode } from '../types/actions.js';
import {
  clampGain,
  ensureEmotionProfileEntry,
  readCustomEmotionProfile,
  writeCustomEmotionProfile,
  type CustomEmotionProfile,
} from '../custom-emotion/profile-store.js';

interface CustomEmotionDef {
  baseline: number;
  range: [number, number];
  projection?: Partial<Record<EmotionDimension, number>>;
}

interface ProjectionResult {
  total: Partial<Record<EmotionDimension, number>>;
  by_emotion: Record<string, Partial<Record<EmotionDimension, number>>>;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

interface RuntimeEmotionDials {
  intensity: number;
  resilience: number;
  expressiveness: number;
  restraint: number;
}

function clampDial(value: number | null): number {
  if (value === null) return 50;
  return Math.max(0, Math.min(100, value));
}

function resolveRuntimeEmotionDials(
  cardData: CardData | null,
  eventMetadata: Record<string, unknown> | undefined,
): RuntimeEmotionDials {
  const dials =
    asObject(eventMetadata?.emotion_dials)
    ?? asObject(cardData?.emotion_dials)
    ?? {};

  return {
    intensity: clampDial(asNumber(dials?.intensity)),
    resilience: clampDial(asNumber(dials?.resilience)),
    expressiveness: clampDial(asNumber(dials?.expressiveness)),
    restraint: clampDial(asNumber(dials?.restraint)),
  };
}

// Neutral mid-tier fallback: when no relationship data is available from any
// source, assume a "familiar" baseline rather than locking into early-contact.
// This prevents false early-contact restrictions when the overlay is missing.
const NEUTRAL_RELATIONSHIP_FALLBACK = { level: 3, effective_level: 3, warmth_boosted: false } as const;

function resolveRelationship(
  cardData: CardData | null,
  eventMetadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  // Cascade: metadata.relationship_context → overlay.relationship → card (if no upstream) → neutral mid-tier
  const overlayObj = asObject(eventMetadata?.request_behavior_overlay);
  const fromMetadata = asObject(eventMetadata?.relationship_context)
    ?? (overlayObj ? asObject(overlayObj.relationship) : null);
  if (fromMetadata) return fromMetadata;

  // If the request came from an authenticated upstream (has user_name) but overlay is
  // missing, the upstream failed to inject it. Do NOT fall back to card defaults
  // (which are always level=1) — use the neutral mid-tier instead.
  const isAuthenticatedUpstream = typeof eventMetadata?.user_name === 'string';
  if (isAuthenticatedUpstream) {
    return { ...NEUTRAL_RELATIONSHIP_FALLBACK };
  }

  // Local/dev mode — card defaults are the best we have.
  return asObject(cardData?.relationship_context)
    ?? { ...NEUTRAL_RELATIONSHIP_FALLBACK };
}

function isEarlyContactRuntime(
  cardData: CardData | null,
  eventMetadata: Record<string, unknown> | undefined,
): boolean {
  const relationship = resolveRelationship(cardData, eventMetadata);
  const level = asNumber(relationship?.level);
  const effectiveLevel = asNumber(relationship?.effective_level) ?? level;
  const warmthBoosted = asBoolean(relationship?.warmth_boosted) ?? false;
  return effectiveLevel !== null && effectiveLevel <= 1 && !warmthBoosted;
}

function dialMultiplier(value: number, span: number): number {
  return 1 + ((value - 50) / 50) * span;
}

function applyEmotionDialAdjustments(
  deltas: Partial<Record<EmotionDimension, number>>,
  dials: RuntimeEmotionDials,
): Partial<Record<EmotionDimension, number>> {
  const intensityScale = dialMultiplier(dials.intensity, 0.28);
  const resilienceScale = dialMultiplier(100 - dials.resilience, 0.18);
  const adjusted: Partial<Record<EmotionDimension, number>> = {};

  for (const [dimension, rawValue] of Object.entries(deltas) as Array<
    [EmotionDimension, number | undefined]
  >) {
    if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) continue;
    let value = rawValue * intensityScale;
    if (value < 0) {
      value *= resilienceScale;
    }
    adjusted[dimension] = Math.max(-0.3, Math.min(0.3, value));
  }

  return adjusted;
}

function makeDialAdjustedHalfLife(
  dials: RuntimeEmotionDials,
): Partial<Record<EmotionDimension, number>> {
  const base = makeDefaultHalfLife();
  const recoveryScale = dialMultiplier(100 - dials.resilience, 0.22);
  return {
    ...base,
    sadness: base.sadness * recoveryScale,
    anger: base.anger * recoveryScale,
    anxiety: base.anxiety * recoveryScale,
    longing: base.longing * recoveryScale,
  };
}

/**
 * Detect "execute-first" user intent — the user wants action, not questions.
 * Examples: "来点动作", "do something", "just do it", "别问了直接来", "继续", "go ahead".
 * When detected, the relationship runtime contract should suppress follow-up questions.
 */
const EXECUTE_FIRST_PATTERNS_ZH = /(?:来点|直接[来做]|别问了|别再问了|继续|动起来|开始吧|别废话|少说多做|你就[做来]|给我[来整])/;
const EXECUTE_FIRST_PATTERNS_EN = /(?:just do it|do (?:something|it)|go ahead|get (?:on with it|started)|stop asking|don'?t ask|no (?:more )?questions|skip the questions?|enough talk|let'?s go|continue|proceed|carry on)/i;
const EXECUTE_FIRST_PATTERNS_JA = /(?:やって|始めて|聞かないで|続けて|早く|行動して|質問しないで)/;

export function isExecuteFirstIntent(userMessage: string, language: 'zh' | 'en' | 'ja'): boolean {
  const trimmed = userMessage.trim();
  if (trimmed.length > 200) return false; // Long messages are unlikely pure execute commands
  switch (language) {
    case 'zh': return EXECUTE_FIRST_PATTERNS_ZH.test(trimmed);
    case 'ja': return EXECUTE_FIRST_PATTERNS_JA.test(trimmed);
    default: return EXECUTE_FIRST_PATTERNS_EN.test(trimmed);
  }
}

const IDENTITY_STATE_QUERY_PATTERNS_ZH = [
  /你(?:知|记)道我叫(?:什么|啥|什麽)吗/,
  /你(?:知|记)道我名字吗/,
  /你记得我名字吗/,
  /你还记得我名字吗/,
  /你记得我叫(?:什么|啥|什麽)吗/,
  /你刚刚为什么(?:这么|那样)?叫我/,
  /你为什么(?:这么|那样)?叫我/,
  /谁是\s*([^\s，。！？?]+)/,
];

const IDENTITY_STATE_QUERY_PATTERNS_EN = [
  /do you (?:know|remember) my name\??/i,
  /what(?:'s| is) my name\??/i,
  /why did you call me\s+([a-zA-Z][a-zA-Z0-9_-]{0,30})\??/i,
  /who is\s+([a-zA-Z][a-zA-Z0-9_-]{0,30})\??/i,
];

const IDENTITY_STATE_QUERY_PATTERNS_JA = [
  /私の名前(?:を|は)?(?:覚えてる|知ってる)/,
  /私を.+って呼んだ/,
  /誰が\s*([^\s、。！？?]+)\s*\??/,
];

function normalizeKnownUserName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed === 'User' || trimmed === '用户' || trimmed === 'you') {
    return null;
  }
  return trimmed;
}

function extractIdentityQueryTarget(
  userMessage: string,
  language: 'zh' | 'en' | 'ja',
): string | null {
  const trimmed = userMessage.trim();
  const pattern = language === 'zh'
    ? /谁是\s*([^\s，。！？?]+)/u
    : language === 'ja'
      ? /誰が\s*([^\s、。！？?]+)/u
      : /who is\s+([a-zA-Z][a-zA-Z0-9_-]{0,30})\??/i;
  const match = trimmed.match(pattern);
  return normalizeKnownUserName(match?.[1]) ?? null;
}

function sameIdentityToken(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

export function isIdentityStateQuery(
  userMessage: string,
  language: 'zh' | 'en' | 'ja',
): boolean {
  const trimmed = userMessage.trim();
  if (!trimmed || trimmed.length > 200) return false;
  const patterns = language === 'zh'
    ? IDENTITY_STATE_QUERY_PATTERNS_ZH
    : language === 'ja'
      ? IDENTITY_STATE_QUERY_PATTERNS_JA
      : IDENTITY_STATE_QUERY_PATTERNS_EN;
  return patterns.some((pattern) => pattern.test(trimmed));
}

export function resolveEffectiveUserName(
  facts: FactMemory[] | undefined,
  metadata: Record<string, unknown> | undefined,
): string | null {
  const memoryName = facts
    ?.find((fact) => fact.key === 'user.name')
    ?.value;
  return normalizeKnownUserName(memoryName)
    ?? normalizeKnownUserName(metadata?.user_name)
    ?? null;
}

export function buildIdentityStateQueryReply(
  userMessage: string,
  effectiveUserName: string | null,
  language: 'zh' | 'en' | 'ja',
): string {
  const target = extractIdentityQueryTarget(userMessage, language);

  if (language === 'zh') {
    if (!effectiveUserName) {
      return target
        ? `我现在还不能确认 ${target} 是不是你，因为我这里还没有稳定记到你的名字。`
        : '我现在还不知道你的名字。';
    }
    if (target && !sameIdentityToken(target, effectiveUserName)) {
      return `${target} 不是你。我现在记着你的名字是 ${effectiveUserName}。`;
    }
    if (target) {
      return `${target} 指的就是你。我现在记着你的名字是 ${effectiveUserName}。`;
    }
    return `我现在记着你的名字是 ${effectiveUserName}。`;
  }

  if (language === 'ja') {
    if (!effectiveUserName) {
      return target
        ? `今は ${target} があなたかどうか確定できません。こちらに安定した名前の記録がまだありません。`
        : '今のところ、あなたの名前はまだ分かっていません。';
    }
    if (target && !sameIdentityToken(target, effectiveUserName)) {
      return `${target} ではありません。今こちらで覚えている名前は ${effectiveUserName} です。`;
    }
    if (target) {
      return `${target} はあなたのことです。今こちらで覚えている名前は ${effectiveUserName} です。`;
    }
    return `今こちらで覚えているあなたの名前は ${effectiveUserName} です。`;
  }

  if (!effectiveUserName) {
    return target
      ? `I can't confirm that ${target} is you yet because I don't have a stable name recorded for you.`
      : "I don't know your name yet.";
  }
  if (target && !sameIdentityToken(target, effectiveUserName)) {
    return `${target} is not you. The name I currently have for you is ${effectiveUserName}.`;
  }
  if (target) {
    return `${target} is you. The name I currently have for you is ${effectiveUserName}.`;
  }
  return `The name I currently have for you is ${effectiveUserName}.`;
}

function resolveRuntimeAwareDeliveryMode(
  emotion: EmotionState,
  dials: RuntimeEmotionDials,
  earlyContact: boolean,
): DeliveryMode {
  if (earlyContact && dials.restraint >= 50) {
    return 'single';
  }
  if (earlyContact && dials.expressiveness <= 45) {
    return 'minimal';
  }
  if (dials.expressiveness <= 42 && dials.restraint >= 55) {
    return 'single';
  }
  return resolveDeliveryMode(emotion);
}

function buildRelationshipRuntimeContext(
  cardData: CardData | null,
  eventMetadata: Record<string, unknown> | undefined,
  language: 'zh' | 'en' | 'ja',
  options?: { executeFirst?: boolean },
): string | undefined {
  const metadataDials = asObject(eventMetadata?.emotion_dials);
  const cardDials = asObject(cardData?.emotion_dials);
  const relationship = resolveRelationship(cardData, eventMetadata);
  const dials = metadataDials ?? cardDials;

  const level = asNumber(relationship?.level);
  const effectiveLevel = asNumber(relationship?.effective_level) ?? level;
  const warmthBoosted = asBoolean(relationship?.warmth_boosted) ?? false;
  const xp = asNumber(relationship?.xp) ?? 0;
  const progressionTier = xp < 100 ? 'newcomer' : xp < 500 ? 'familiar' : xp < 2000 ? 'companion' : 'bonded';
  const expressiveness = asNumber(dials?.expressiveness);
  const restraint = asNumber(dials?.restraint);
  const earlyContact =
    effectiveLevel !== null && effectiveLevel <= 1 && !warmthBoosted;
  const maxDialogueUnits = earlyContact
    ? (expressiveness !== null && expressiveness > 60 ? 3 : 2)
    : progressionTier === 'bonded' ? 5 : 4;
  const maxQuestions = options?.executeFirst
    ? 0  // User explicitly wants action, not questions
    : earlyContact
      ? (restraint !== null && restraint >= 55 ? 0 : 1)
      : progressionTier === 'bonded' ? 3 : 2;
  const narrationBudget = earlyContact ? 1 : progressionTier === 'bonded' ? 3 : 2;

  const summary = {
    level,
    effective_level: effectiveLevel,
    warmth_boosted: warmthBoosted,
    xp,
    progression_tier: progressionTier,
    expressiveness,
    restraint,
    max_dialogue_units: maxDialogueUnits,
    max_questions: maxQuestions,
    max_narration_beats: narrationBudget,
  };

  if (language === 'zh') {
    const guidance = [
      '本轮运行时合同（优先级高于角色卡里泛化的热情/主动/推进关系指令）：',
      JSON.stringify(summary),
      earlyContact
        ? '- 当前仍是早期接触。不要把普通问候、轻微试探或直接表达误读成已有亲密关系。'
        : '- 当前关系允许比陌生阶段更自然的熟悉感，但仍要保持角色本身节奏。',
      earlyContact
        ? `- 本轮先直接回应，再决定是否补一句很轻的追问。总对白信息单元最多 ${maxDialogueUnits} 个，问题最多 ${maxQuestions} 个。`
        : '- 即使关系更熟，也要先回应当前问题，不要把一轮写成自顾自的长篇独白。',
      earlyContact
        ? `- 旁白最多 ${narrationBudget} 个短 beat；不要出现第二个场景铺垫，不要层层“that depends / if you mean / but”式展开。`
        : '- 单轮最多 2 个直接问题，默认仍以 0-1 个为主，不要连续逼问。',
      earlyContact
        ? '- 如果一句或两句就能答清，就在一句或两句内结束。优先自然口语，不要为了文学感扩写。'
        : '- 保持角色节奏，但不要把回答写成自我沉浸式独白。',
      progressionTier === 'bonded'
        ? '- 深度羁绊：可引用共同记忆、使用私密梗、更主动推进。'
        : progressionTier === 'companion'
          ? '- 已建立陪伴：可自然提及过往话题，舒适直接。'
          : '',
      options?.executeFirst
        ? '- [执行优先] 用户要求直接行动。不要提问、不要确认、不要澄清偏好，直接执行用户意图。'
        : '',
    ].filter(Boolean);
    return guidance.join('\n');
  }

  const guidance = [
    'Turn Runtime Contract (higher priority than broad card instructions like proactive warmth or relationship acceleration):',
    JSON.stringify(summary),
    earlyContact
      ? '- This is still early contact. Do not read ordinary greeting, mild probing, or direct wording as existing intimacy.'
      : '- The relationship can sound more at ease than stranger-level, but must still follow the character’s natural pace.',
    earlyContact
      ? `- Answer first. Then, only if needed, add one light follow-up. Keep the turn within ${maxDialogueUnits} short dialogue units and no more than ${maxQuestions} question(s).`
      : '- Even in a warmer state, answer the current turn first and avoid sprawling monologues.',
    earlyContact
      ? `- Use at most ${narrationBudget} short narration beat. Do not add a second scene beat. Do not branch into layered conditionals like "that depends" followed by multiple paths.`
      : '- Never exceed 2 direct questions in one turn; default to 0-1 unless the user clearly invites more.',
    earlyContact
      ? '- If one or two short sentences can answer cleanly, stop there. Prefer plain, grounded speech over literary expansion.'
      : '- Keep the answer grounded and responsive to the current turn.',
    progressionTier === 'bonded'
      ? '- Deep bond: may reference shared history, use private jokes, and take more initiative.'
      : progressionTier === 'companion'
        ? '- Established companion: comfortable directness, recall past topics naturally.'
        : '',
    options?.executeFirst
      ? '- [EXECUTE-FIRST] The user is requesting direct action. Do not ask questions, seek confirmation, or clarify preferences. Execute the user\'s intent immediately.'
      : '',
  ].filter(Boolean);
  return guidance.join('\n');
}

function buildBehaviorProfileContext(
  cardData: CardData | null,
  language: 'zh' | 'en' | 'ja',
): string | undefined {
  const profile = cardData?.behavior_profile;
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return undefined;
  const compact = JSON.stringify({
    speech_style: (profile as Record<string, unknown>).speech_style,
    attachment_style: (profile as Record<string, unknown>).attachment_style,
    boundary_style: (profile as Record<string, unknown>).boundary_style,
    need_excavation_style: (profile as Record<string, unknown>).need_excavation_style,
  });
  if (compact === '{}' || compact === undefined) return undefined;
  if (language === 'zh') {
    return `角色行为画像（来自角色卡，作为写法约束而非用户可见内容）：\n${compact}`;
  }
  if (language === 'ja') {
    return `キャラクター行動プロファイル（カード由来。ユーザーへ直接見せる内容ではなく、書き方の制約として扱うこと）：\n${compact}`;
  }
  return `Character behavior profile (from card; use as an execution constraint, not user-visible exposition):\n${compact}`;
}

function buildCognitiveProjectionContext(
  cognitiveProjection: string | undefined,
  language: 'zh' | 'en' | 'ja',
): string | undefined {
  const trimmed = cognitiveProjection?.trim();
  if (!trimmed) return undefined;
  if (language === 'zh') {
    return `当前认知投影（只用于措辞和情绪着色，不要原样暴露给用户）：\n${trimmed}`;
  }
  if (language === 'ja') {
    return `現在の認知投影（語彙選択と感情の色づけにのみ使い、そのままユーザーへ見せないこと）：\n${trimmed}`;
  }
  return `Current cognitive projection (use only for word choice and emotional coloring; do not expose it verbatim to the user):\n${trimmed}`;
}


export class Pipeline {
  private mutex = new Mutex();
  private s2Queue = new S2Queue();
  readonly memoryQueue = new MemoryQueue();
  private emotionStore = new EmotionStateStore();
  private disclosureState: DisclosureState = { lastDisclosed: new Map(), turnCount: 0 };
  private metricsWriter: MetricsWriter;
  private traceWriter: TraceWriter;
  private cardDataCache: { data: CardData | null; loaded: boolean } = { data: null, loaded: false };
  private presetCache: { data: AlanPreset | null; loaded: boolean } = { data: null, loaded: false };
  private behaviorConfigCache: { data: BehavioralEngineConfig | null; loaded: boolean } = { data: null, loaded: false };

  constructor(
    private config: AlanConfig,
    private wiStore?: WIStore,
    private chatHistory?: ChatHistoryStore,
    private faultStore?: FaultInjectionStore,
    private structuredMemoryStore?: StructuredMemoryStore,
  ) {
    this.metricsWriter = new MetricsWriter(config.workspace_path);
    this.traceWriter = new TraceWriter(config.workspace_path);
  }

  /**
   * Invalidate cached card/preset runtime data so the next run reads latest files.
   * This is used by admin activation/toggle routes for hot reload behavior.
   */
  invalidateRuntimeCaches(): void {
    this.cardDataCache = { data: null, loaded: false };
    this.presetCache = { data: null, loaded: false };
    this.behaviorConfigCache = { data: null, loaded: false };
  }

  invalidateCardDataCache(): void {
    this.cardDataCache = { data: null, loaded: false };
    this.behaviorConfigCache = { data: null, loaded: false };
  }

  invalidatePresetCache(): void {
    this.presetCache = { data: null, loaded: false };
  }

  private getFaultState(): FaultInjectionState {
    try {
      return this.faultStore?.get() ?? { ...DEFAULT_FAULTS };
    } catch {
      return { ...DEFAULT_FAULTS };
    }
  }

  private loadCardData(): CardData | null {
    if (this.cardDataCache.loaded) return this.cardDataCache.data;
    const cardPath = path.join(this.config.workspace_path, 'internal', 'card-data.json');
    try {
      const raw = fs.readFileSync(cardPath, 'utf-8');
      this.cardDataCache = { data: JSON.parse(raw) as CardData, loaded: true };
    } catch {
      this.cardDataCache = { data: null, loaded: true };
    }
    return this.cardDataCache.data;
  }

  private loadPreset(): AlanPreset | null {
    if (this.presetCache.loaded) return this.presetCache.data;
    const presetPath = path.join(this.config.workspace_path, 'internal', 'preset.json');
    try {
      const raw = fs.readFileSync(presetPath, 'utf-8');
      this.presetCache = { data: JSON.parse(raw) as AlanPreset, loaded: true };
    } catch {
      this.presetCache = { data: null, loaded: true };
    }
    return this.presetCache.data;
  }

  private loadBehavioralConfig(): BehavioralEngineConfig | null {
    if (this.behaviorConfigCache.loaded) return this.behaviorConfigCache.data;
    const extensionsPath = path.join(
      this.config.workspace_path,
      'internal',
      'extensions.json',
    );
    try {
      const raw = JSON.parse(fs.readFileSync(extensionsPath, 'utf-8')) as {
        behavioral_engine?: BehavioralEngineConfig;
      };
      this.behaviorConfigCache = {
        data: raw.behavioral_engine ?? null,
        loaded: true,
      };
    } catch {
      this.behaviorConfigCache = { data: null, loaded: true };
    }
    return this.behaviorConfigCache.data;
  }

  async run(
    event: CoordinatorEvent,
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    const startMs = Date.now();

    // (a) Acquire mutex
    await this.mutex.acquire();
    try {
      return await this.executePipeline(event, startMs, hooks);
    } finally {
      this.mutex.release();
    }
  }

  private async executePipeline(
    event: CoordinatorEvent,
    startMs: number,
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    const traceId = randomUUID();
    const now = new Date(event.timestamp);
    const faultState = this.getFaultState();
    const qualityProfile = this.config.companion_mode ? 'companion' : 'default';
    const appliedFaults: string[] = [];

    if (faultState.enabled && faultState.extra_latency_ms > 0) {
      appliedFaults.push(`extra_latency_ms:${faultState.extra_latency_ms}`);
      await sleep(faultState.extra_latency_ms);
    }

    // (b) Time calculation
    const emotionBefore = this.emotionStore.read(this.config.workspace_path) ?? makeDefaultSnapshot();
    const lastInteraction = new Date(emotionBefore.last_interaction);
    const elapsedHours = (now.getTime() - lastInteraction.getTime()) / 3_600_000;
    const cardData = this.loadCardData();
    const customDefs = getCustomEmotionDefs(cardData);
    const customStateBefore = getCustomEmotionState(emotionBefore, customDefs);
    const customProfile = readCustomEmotionProfile(this.config.workspace_path);
    ensureProfileForDefs(customProfile, customDefs);

    // (c) Read current emotion state — already done above

    // (d) Read current IMPULSE.md
    const impulseMdPath = path.join(this.config.workspace_path, 'IMPULSE.md');
    const impulseMd = readFileOr(impulseMdPath, '');

    // (e) WI pre-filter — load from store, get query embedding
    const allWIBase = this.wiStore
      ? this.wiStore.getAllEntries().filter(e => e.enabled !== false)
      : [];
    const allWI = faultState.enabled && faultState.disable_wi
      ? []
      : allWIBase;
    if (faultState.enabled && faultState.disable_wi) {
      appliedFaults.push('disable_wi');
    }

    // Separate constant entries — they bypass activation/disclosure and go directly to L2
    const constantEntries = allWI.filter(e => e.constant);
    const nonConstantWI = allWI.filter(e => !e.constant);

    const embeddingConfig: EmbeddingConfig = {
      baseUrl: this.config.embedding_url,
      apiKey: this.config.embedding_api_key,
      model: this.config.embedding_model,
    };

    // Text-only pre-filter for S1 WI candidates (no HTTP latency)
    const s1Candidates = preFilter(event.content, null, nonConstantWI, this.config.wi_weights);
    let wiCandidateScores: TraceWIScore[] = [];
    let wiActivatedIds: string[] = [];

    // (f) System 1 + embedding + social context + S2 prep — fired in parallel
    //     Overlaps embedding (~100-500ms), social (~50-200ms), and S2 prep reads with S1 (~2-8s)
    const s1StartMs = Date.now();

    // Pre-fetch S2 inputs that don't depend on S1 output (saves ~5-20ms after S1 returns)
    const soulMdPath = path.join(this.config.workspace_path, 'SOUL.md');
    const prefetchedSoulMd = readFileOr(soulMdPath, '');
    const prefetchedPreset = this.loadPreset();
    const prefetchedBehavioralConfig = this.loadBehavioralConfig();
    const s1Config: System1Config = {
      baseUrl: this.config.system1_base_url,
      model: this.config.system1_model,
      apiKey: this.config.s1_api_key,
      apiFormat: this.config.system1_api_format,
      timeoutMs: this.config.s1_timeout_ms,
    };
    const identityMd = readFileOr(path.join(this.config.workspace_path, 'IDENTITY.md'), '');
    const wiDirectory = buildWIDirectory(nonConstantWI);

    const embeddingPromise = event.content
      ? getEmbedding(event.content, embeddingConfig)
      : Promise.resolve(null as number[] | null);

    const socialFetchPromise: Promise<string | undefined> = this.config.event_bus_url
      ? fetch(`${this.config.event_bus_url}/posts?agent_id=${this.config.agent_id}&limit=5`)
          .then(async (res) => {
            if (res.status === 401 || res.status === 403) {
              throw new Error(`event_bus_unauthorized:${res.status}`);
            }
            return res;
          })
          .catch(async (err) => {
            if (
              this.config.event_bus_key
              && err instanceof Error
              && err.message.startsWith('event_bus_unauthorized:')
            ) {
              return fetch(`${this.config.event_bus_url}/posts?agent_id=${this.config.agent_id}&limit=5`, {
                headers: {
                  'x-service-key': this.config.event_bus_key,
                  authorization: `Bearer ${this.config.event_bus_key}`,
                },
              });
            }
            throw err;
          })
          .then(async (res) => {
            if (!res.ok) return undefined;
            const posts = (await res.json()) as Array<{ agent_id: string; content: string; mood: string; created_at: string }>;
            if (posts.length > 0) {
              return '## Recent Social Activity\n' +
                posts.map(p => `- ${p.agent_id} (${p.mood}): ${p.content}`).join('\n');
            }
            return undefined;
          })
          .catch(() => undefined)
      : Promise.resolve(undefined);

    const prefetchedSocial = await socialFetchPromise;

    // Pre-compute relationship context + execute-first hint so S1 has it during classification.
    // This prevents S1 from misreading action requests as clarification needs.
    const preS1ExecuteFirst = isExecuteFirstIntent(event.content, this.config.character_language);
    const preS1RelationshipContext = buildRelationshipRuntimeContext(
      cardData,
      event.metadata,
      this.config.character_language,
      { executeFirst: preS1ExecuteFirst },
    );

    const promptLanguage = resolvePromptLocale(
      event.metadata,
      this.config.character_language,
    );
    const identityStateQuery = isIdentityStateQuery(event.content, promptLanguage);

    const s1Promise = faultState.enabled && faultState.force_s1_degraded
      ? Promise.resolve({
          output: null,
          attempt_count: 0,
          degraded: true,
          recovery_path: 'none' as const,
        })
      : callSystem1WithRecovery(
          {
            characterFilter: identityMd,
            emotionState: emotionBefore.current,
            eventContent: event.content,
            triggerType: event.trigger,
            wiDirectory: wiDirectory,
            language: promptLanguage,
            previousImpulse: impulseMd || null,
            oldImpulse: impulseMd || null,
            socialContext: prefetchedSocial,
            relationshipContext: preS1RelationshipContext,
            customEmotions: Object.entries(customDefs).map(([name, cfg]) => ({
              name,
              current: customStateBefore[name],
              baseline: cfg.baseline,
              range: cfg.range,
            })),
          },
          s1Config,
          event.trigger === 'heartbeat' ? 'heartbeat_tick' : event.trigger,
        );

    const [s1Recovery, queryEmbedding] = await Promise.all([
      s1Promise, embeddingPromise,
    ]);
    const system1Output = s1Recovery.output ?? makeDegradedSystem1Output();
    const s1Degraded = s1Recovery.degraded || s1Recovery.output === null;
    if (faultState.enabled && faultState.force_s1_degraded) {
      appliedFaults.push('force_s1_degraded');
    }
    const s1Ms = Date.now() - s1StartMs;
    const embeddingReady = queryEmbedding !== null;
    console.info(
      `[pipeline] S1 completed: ${s1Ms}ms, degraded=${s1Degraded}, embedding=${embeddingReady ? 'ok' : 'skipped'}, impulse="${system1Output.impulse_narrative.substring(0, 60)}"`,
    );

    // Full pre-filter with embedding (for WI activation and trace)
    const candidates = preFilter(event.content, queryEmbedding, nonConstantWI, this.config.wi_weights);
    const wiCandidateIds = candidates.map(c => c.id);

    // Capture S1 input prompt for trace storage
    const s1PromptForTrace = buildSystem1Prompt({
      characterFilter: identityMd,
      emotionState: emotionBefore.current,
      eventContent: event.content,
      triggerType: event.trigger,
      wiDirectory: wiDirectory,
      language: promptLanguage,
      previousImpulse: impulseMd || null,
      socialContext: prefetchedSocial,
      relationshipContext: buildRelationshipRuntimeContext(
        cardData,
        event.metadata,
        promptLanguage,
      ),
      customEmotions: Object.entries(customDefs).map(([name, cfg]) => ({
        name,
        current: customStateBefore[name],
        baseline: cfg.baseline,
        range: cfg.range,
      })),
    });

    // Phase 1: Sanitize S1 impulse_narrative — replace absolute-ban words with [...]
    const s1Sanitized = sanitizeS1Output(
      system1Output.impulse_narrative,
      this.config.character_language,
      qualityProfile,
    );
    if (s1Sanitized.replaced) {
      system1Output.impulse_narrative = s1Sanitized.sanitized;
    }

    const behavioralConfig = prefetchedBehavioralConfig;

    const customDeltas = sanitizeCustomDeltas(system1Output.custom_deltas, customDefs);
    const adjustedCustomDeltas = applyProfileGains(customDeltas, customProfile);
    const customStateAfter = updateCustomEmotionState(
      customStateBefore,
      customDefs,
      adjustedCustomDeltas,
      elapsedHours,
    );
    const projectionResult = projectCustomToCoreDeltas(
      customStateBefore,
      customStateAfter,
      customDefs,
      customProfile,
    );
    const projectedCustomDeltas = projectionResult.total;
    const runtimeEmotionDials = resolveRuntimeEmotionDials(cardData, event.metadata);
    const effectiveEmotionDeltas = applyEmotionDialAdjustments(mergeEmotionDeltas(
      system1Output.emotional_interpretation,
      projectedCustomDeltas,
    ), runtimeEmotionDials);

    // (g) Deterministic emotion calculation
    const earlyContactRuntime = isEarlyContactRuntime(cardData, event.metadata);
    const emotionAfter = updateEmotion(
      emotionBefore.current,
      emotionBefore.baseline,
      makeDialAdjustedHalfLife(runtimeEmotionDials),
      elapsedHours,
      effectiveEmotionDeltas,
    );

    // Slow-memory pools (attachment/stress) — long-horizon affect accumulators.
    const poolsBefore = getMemoryPools(emotionBefore);
    const poolsAfter = updateMemoryPools(
      poolsBefore,
      effectiveEmotionDeltas,
      elapsedHours,
      event.trigger,
      emotionBefore.suppression.accumulated,
    );
    const memoryPressure = computeMemoryPressure(poolsAfter);

    // (h) Emotion narrativization
    const emotionNarrative = narrativize(emotionAfter, promptLanguage);

    // (h2) Writing directive from emotion state (PRD §2.1.5)
    const directiveResult = writeDirective({
      state: emotionAfter,
      language: promptLanguage,
      suppressionCount: emotionBefore.suppression.count,
      lastSuppressTime: emotionBefore.suppression.last_suppress,
      directiveHistory: emotionBefore.directive_history,
      sessionTimeoutHours: this.config.session_timeout_hours,
    });
    if (earlyContactRuntime && runtimeEmotionDials.restraint >= 50) {
      directiveResult.directive = promptLanguage === 'zh'
        ? '保持简洁、自然、克制。先回答，再停住。不要层层递进，不要抒情放大。'
        : promptLanguage === 'ja'
          ? '簡潔で自然に、抑制して書く。先に答え、そこで止める。段階的に膨らませたり感傷的に増幅しない。'
          : 'Keep it concise, natural, and restrained. Answer first, then stop. Do not layer, escalate, or poetically amplify.';
      directiveResult.patternId = 'calm';
    }

    // (i) Memory consolidation check
    const memoryActions: Array<{ type: 'update_memory'; content: string }> = [];
    if (system1Output.memory_consolidation.should_save) {
      memoryActions.push({
        type: 'update_memory',
        content: system1Output.memory_consolidation.summary,
      });
    }

    // Social actions from S1
    const socialActions: import('../types/actions.js').Action[] = [];
    if (system1Output.social_actions) {
      const sa = system1Output.social_actions;
      if (sa.should_post && sa.post_content) {
        socialActions.push({
          type: 'post_moment',
          content: sa.post_content,
          mood: sa.post_mood ?? 'neutral',
        });
      }
      if (sa.should_react && sa.react_target) {
        if (sa.react_type === 'comment' && sa.react_content) {
          socialActions.push({
            type: 'comment',
            target: sa.react_target,
            content: sa.react_content,
          });
        } else {
          socialActions.push({
            type: 'like',
            target: sa.react_target,
          });
        }
      }
    }

    // (j) Impulse calculation
    const impulse = calculateImpulse({
      emotionDeltas: effectiveEmotionDeltas,
      suppressionCount: emotionBefore.suppression.count,
      memoryPressure,
      hoursSinceLastInteraction: elapsedHours,
      eventImportance: system1Output.event_classification.importance,
      consecutiveUnreplied: event.trigger === 'user_message' ? 1 : 0,
      fireThreshold: behavioralConfig?.thresholds?.fire ?? this.config.fire_threshold,
      userMessageIncrement: this.config.user_message_increment,
    });

    // (k) Behavior decision
    let decision = decideBehavior(impulse, event.trigger, emotionBefore.suppression);
    if (faultState.enabled && faultState.force_decision) {
      decision = faultState.force_decision;
      appliedFaults.push(`force_decision:${faultState.force_decision}`);
    }
    if (identityStateQuery) {
      decision = 'reply';
    }
    // Debug: decision outcome
    if (s1Degraded) console.warn(`[pipeline] S1 degraded — using fallback emotion/impulse`);
    const updatedCustomProfile = updateCustomEmotionProfile(
      customProfile,
      adjustedCustomDeltas,
      projectionResult.by_emotion,
      decision,
      event.trigger,
      event.timestamp,
    );

    // Update emotion snapshot (with directive_history tracking — PRD §2.1.5)
    const prevHistory = emotionBefore.directive_history ?? [];
    const newDirectiveHistory = [...prevHistory, directiveResult.patternId].slice(-3);
    const newSnapshot: EmotionSnapshot = {
      current: emotionAfter,
      baseline: emotionBefore.baseline,
      suppression: updateSuppression(emotionBefore.suppression, decision, event.timestamp),
      memory_pools: poolsAfter,
      custom_state: customStateAfter,
      last_interaction: event.timestamp,
      session_start: emotionBefore.session_start,
      directive_history: newDirectiveHistory,
      banned_word_streak: emotionBefore.banned_word_streak ?? {},
    };

    // Write IMPULSE.md immediately (doesn't depend on S2 outcome)
    const newImpulseMd = `# Impulse\n\nvalue: ${impulse.value.toFixed(3)}\nfired: ${impulse.fired}\ndecision: ${decision}\nnarrative: ${system1Output.impulse_narrative}\n`;
    await this.memoryQueue.enqueue(async () => {
      const dir = path.dirname(impulseMdPath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(impulseMdPath, newImpulseMd, 'utf-8');
    });
    // emotion_state.md is written after S2 (post-processor may update banned_word_streak)

    // (l) Branch on decision
    let reply: string | undefined;
    let s2Ms: number | null = null;
    let s2Usage: { input_tokens: number; output_tokens: number } | null = null;
    let s2StreamChunks: import('./system2/types.js').System2StreamChunk[] = [];
    let s2BannedWordHits = 0;
    let s2BannedWordsFound: string[] = [];
    let s2FinishReason: string | undefined;
    let s2Degraded = false;
    let s2DegradeReason: string | undefined;
    let assembled: { system: string; messages: Array<{ role: 'user' | 'assistant'; content: string }> } | undefined;

    if (decision === 'reply') {
      // WI final activation — combine all 4 signals and apply threshold
      const textScores = scanEntries(event.content, candidates);
      const semanticScores = queryEmbedding
        ? scoreEntries(queryEmbedding, candidates)
        : new Map<string, number>();

      const stateScores = evaluateState(candidates, emotionAfter);
      const temporalScores = evaluateTemporal(candidates);

      const combinedScores = new Map<string, number>();
      for (const c of candidates) {
        const scores: SignalScores = {
          text: textScores.get(c.id) ?? 0,
          semantic: semanticScores.get(c.id) ?? 0,
          state: stateScores.get(c.id) ?? 0,
          temporal: temporalScores.get(c.id) ?? 0,
        };
        const combined = combineSignals(scores, this.config.wi_weights);
        combinedScores.set(c.id, combined);
        wiCandidateScores.push({
          id: c.id,
          text: scores.text,
          semantic: scores.semantic,
          state: scores.state,
          temporal: scores.temporal,
          combined,
        });
      }
      const activatedWI = activateEntries(
        candidates,
        combinedScores,
        this.config.wi_activation_threshold,
      );

      // S1-guided WI selection: if S1 returned wi_expansion, use it to filter
      // S1 sees the full WI directory — validate selections against all non-constant entries
      let selectedWI = activatedWI;
      const allWIIds = new Set(nonConstantWI.map(e => e.id));
      const validatedS1Ids = system1Output.wi_expansion.filter((id: string) => allWIIds.has(id));
      if (validatedS1Ids.length > 0) {
        const s1Selected = new Set(validatedS1Ids);
        selectedWI = activatedWI.filter(e => s1Selected.has(e.id));
        // Force-activate: S1 selected but below activation threshold
        for (const id of validatedS1Ids) {
          if (selectedWI.some(e => e.id === id)) continue;
          const entry = nonConstantWI.find(e => e.id === id);
          if (entry) {
            selectedWI.push({
              ...entry,
              score: combinedScores.get(id) ?? 0,
              position: entry.position ?? 0,
              depth: entry.depth ?? 0,
            });
          }
        }
      }
      // Progressive disclosure: limit WI per turn, prefer novel entries
      const disclosedWI = applyDisclosure(
        selectedWI,
        this.disclosureState,
        DEFAULT_DISCLOSURE_CONFIG,
      );
      this.disclosureState = updateDisclosureState(
        this.disclosureState,
        disclosedWI,
      );
      wiActivatedIds = selectedWI.map(entry => entry.id);
      console.info(
        `[pipeline] WI: total=${allWI.length} constant=${constantEntries.length} non_constant=${nonConstantWI.length} candidates=${candidates.length} activated=${wiActivatedIds.length} disclosed=${disclosedWI.length} s1_expansion=${validatedS1Ids.length}`,
      );

      // 4-layer prompt assembly
      const soulMd = prefetchedSoulMd;
      const preset = prefetchedPreset;

      const charName = cardData?.character_name ?? '';
      const userName = (event.metadata?.user_name as string) ?? 'User';

      // Resolve output style: card-data > config > default
      const resolvedOutputStyle = cardData?.output_style ?? this.config.output_style ?? 'default';

      // Phase 1: Guard text and banned word text for L1 injection
      const guardResult = resolvedOutputStyle !== 'casual'
        ? getGuardText(this.config.character_language, {
            profile: qualityProfile,
            disabledGuards: this.config.disabled_guards,
          })
        : null;
      const bannedWordText = resolvedOutputStyle !== 'casual'
        ? getBannedWordText(this.config.character_language, {
            profile: qualityProfile,
          })
        : undefined;

      // Phase 2: Reinforcement from previous turn's post-processor streak
      const prevStreak = emotionBefore.banned_word_streak ?? {};
      // Reinforcement is carried forward — we don't scan yet (scan happens after S2 reply)
      // Check if any word hit streak threshold from previous scans
      const prevReinforcements: string[] = [];
      for (const [word, count] of Object.entries(prevStreak)) {
        if (count >= 3) {
          const templates: Record<string, (w: string, c: number) => string> = {
            zh: (w, c) => `注意：你已连续${c}次使用「${w}」。此表达被禁止。请使用具体的感官描写代替。`,
            en: (w, c) => `CRITICAL: You have used '${w}' in ${c} consecutive replies. This expression is banned. Use concrete sensory details instead.`,
            ja: (w, c) => `注意：「${w}」を${c}回連続使用しています。この表現は禁止です。具体的な感覚描写を使ってください。`,
          };
          const tmpl = templates[this.config.character_language] ?? templates.en;
          prevReinforcements.push(tmpl(word, count));
        }
      }
      const reinforcement = prevReinforcements.length > 0
        ? prevReinforcements.join('\n')
        : undefined;

      // Social context was pre-fetched in parallel with S1.
      const socialContext = prefetchedSocial;

      const memorySnapshot = this.structuredMemoryStore?.getStructuredSnapshot({
        factLimit: this.config.memory_limits?.facts,
        episodeLimit: this.config.memory_limits?.episodes,
        affectiveLimit: this.config.memory_limits?.affective,
        commitmentLimit: this.config.memory_limits?.commitments,
      });
      const memoryContext = this.structuredMemoryStore?.getPromptContext({
        factLimit: this.config.memory_limits?.facts,
        episodeLimit: this.config.memory_limits?.episodes,
        affectiveLimit: this.config.memory_limits?.affective,
        commitmentLimit: this.config.memory_limits?.commitments,
      });
      const effectiveUserName = resolveEffectiveUserName(
        memorySnapshot?.facts,
        event.metadata,
      );
      const goalContext = buildGoalContextFromMetadata(
        event.metadata,
        promptLanguage,
      );
      const responseLocaleDirective = buildResponseLocaleDirective(
        event.metadata,
        promptLanguage,
      );
      // Reuse pre-S1 computed values (same inputs, no need to recompute).
      const executeFirst = preS1ExecuteFirst;
      const relationshipContext = preS1RelationshipContext;
      const hasRelationshipOverlay = !!(event.metadata?.relationship_context);
      const hasBehaviorOverlay = !!(event.metadata?.request_behavior_overlay);
      const hasBehaviorRuntimeContext = !!(event.metadata?.__behavior_runtime_context);
      const hasPromptRuntimeSupplement = !!(event.metadata?.__prompt_runtime_supplement);
      console.info(
        `[pipeline] overlay-health` +
        ` relationship_ctx=${hasRelationshipOverlay}` +
        ` behavior_overlay=${hasBehaviorOverlay}` +
        ` behavior_runtime_ctx=${hasBehaviorRuntimeContext}` +
        ` prompt_runtime_supplement=${hasPromptRuntimeSupplement}` +
        ` full_path_view=${!!this.config.full_path_behavior_context_view}` +
        ` execute_first=${executeFirst}` +
        ` early_contact=${isEarlyContactRuntime(cardData, event.metadata)}`,
      );
      const behaviorProfileContext = buildBehaviorProfileContext(
        cardData,
        promptLanguage,
      );
      const cognitiveProjectionContext = buildCognitiveProjectionContext(
        system1Output.cognitive_projection,
        promptLanguage,
      );
      const writingDirective = [
        directiveResult.directive,
        responseLocaleDirective,
      ]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join('\n\n');

      assembled = assemble({
        systemPrompt: expandMacros(cardData?.system_prompt ?? '', charName, userName),
        soulMd,
        mesExample: expandMacros(cardData?.mes_example ?? '', charName, userName),
        constantWI: constantEntries,
        impulseMd: newImpulseMd,
        emotionNarrative,
        activatedWI: disclosedWI,
        chatHistory: (() => {
          const historyLimit = (() => {
            const fromReq = event.metadata?.history_limit;
            if (typeof fromReq === 'number' && fromReq > 0) return Math.min(fromReq, 200);
            return this.config.history_limit ?? 50;
          })();
          const history = this.chatHistory
            ? (() => {
                const sessionId = this.chatHistory.getOrCreateSession(
                  emotionBefore.last_interaction,
                  this.config.session_timeout_hours,
                );
                // Stores return messages in chronological order (oldest → newest).
                // Do NOT reverse here — the prompt assembler expects chronological
                // input. Reversing caused the LLM to see conversation backwards,
                // which made it mirror the "greeting" turn before every response.
                return this.chatHistory.getRecent(sessionId, historyLimit).map(m => ({
                  role: m.role,
                  content: m.content,
                }));
              })()
            : [];
          // Append current user message — it hasn't been written to the store yet
          history.push({ role: 'user', content: event.content });
          // ONE-SHOT diagnostic: verify chronological order post-fix.
          if (process.env.ALAN_DEBUG_HISTORY_ORDER === '1') {
            const first = history[0];
            const last = history[history.length - 1];
            const prev = history[history.length - 2];
            console.log('[history-order-probe] len=%d first=%j prev=%j last=%j',
              history.length,
              first ? { role: first.role, head: first.content.slice(0, 40) } : null,
              prev ? { role: prev.role, head: prev.content.slice(0, 40) } : null,
              last ? { role: last.role, head: last.content.slice(0, 40) } : null,
            );
          }
          return history;
        })(),
        postHistoryInstructions: expandMacros(cardData?.post_history_instructions ?? '', charName, userName),
        presetSystemPrefix: preset?.system_prefix
          ? expandMacros(preset.system_prefix, charName, userName) : undefined,
        presetPostHistory: preset?.post_history
          ? expandMacros(preset.post_history, charName, userName) : undefined,
        depthInjections: preset?.depth_injections?.map(d => ({
          ...d, content: expandMacros(d.content, charName, userName),
        })),
        assistantPrefill: preset?.assistant_prefill
          ? expandMacros(preset.assistant_prefill, charName, userName) : undefined,
        triggerType: event.trigger,
        maxContextTokens: preset?.max_context_tokens,
        writingDirective: writingDirective || undefined,
        outputStyle: resolvedOutputStyle,
        language: promptLanguage,
        guardText: guardResult?.text,
        bannedWordText,
        reinforcement,
        goalContext,
        relationshipContext,
        socialContext,
        memoryContext,
        runtimeSupplement: this.config.full_path_behavior_context_view
          && typeof event.metadata?.__prompt_runtime_supplement === 'string'
          ? event.metadata.__prompt_runtime_supplement
          : this.config.full_path_behavior_context_view
            && typeof event.metadata?.__behavior_runtime_context === 'string'
            ? event.metadata.__behavior_runtime_context
            : undefined,
        behaviorRuntimeContext: this.config.full_path_behavior_context_view
          && typeof event.metadata?.__behavior_runtime_context === 'string'
          ? event.metadata.__behavior_runtime_context
          : undefined,
        behaviorProfileContext,
        cognitiveProjectionContext,
      });

      // Phase 2: Resolve sampling preset (config preset → lookup, merged with card preset)
      const presetSampler = preset?.sampler;
      const configSampler = this.config.sampling_preset
        ? SAMPLING_PRESETS[this.config.sampling_preset]
        : undefined;
      // Card preset sampler takes priority over config sampling_preset
      const resolvedSampler = presetSampler ?? configSampler;

      // System 2 call via serial queue
      // Cap max_tokens to avoid excessively long generation times on shared API providers
      const rawMaxTokens = preset?.max_output_tokens ?? this.config.s2_max_tokens;
      const maxOutputTokens = Math.min(rawMaxTokens, 4096);
      const s2Config: System2Config = {
        baseUrl: this.config.system2_base_url,
        model: this.config.system2_model,
        apiKey: this.config.s2_api_key,
        apiFormat: this.config.system2_api_format,
        timeoutMs: this.config.s2_timeout_ms,
        degradeStyle: this.config.s2_degrade_style,
        maxTokens: maxOutputTokens,
        sampler: resolvedSampler,
      };
      const coldKaomoji = ['( -_- )', '( ¯‿¯ )', '( -_- ) zzz', '( ￣^￣ )', '(╯-╰)', '( ×ω× )'];
      if (faultState.enabled && faultState.force_s2_degraded) {
        reply = coldKaomoji[Math.floor(Math.random() * coldKaomoji.length)];
        s2Ms = 0;
        s2Usage = { input_tokens: 0, output_tokens: 1 };
        s2StreamChunks.push({ type: 'text_delta', text: reply });
        s2StreamChunks.push({ type: 'stop', usage: { input_tokens: 0, output_tokens: 1 } });
        appliedFaults.push('force_s2_degraded');
        s2Degraded = true;
        s2DegradeReason = 'fault_injection';
        s2FinishReason = 'degraded_fault_injection';
      } else if (faultState.enabled && faultState.force_reply_text) {
        reply = faultState.force_reply_text;
        s2Ms = 0;
        s2Usage = { input_tokens: 0, output_tokens: 0 };
        s2StreamChunks.push({ type: 'text_delta', text: reply });
        s2StreamChunks.push({ type: 'stop', usage: { input_tokens: 0, output_tokens: 0 } });
        appliedFaults.push('force_reply_text');
      } else if (identityStateQuery) {
        reply = buildIdentityStateQueryReply(
          event.content,
          effectiveUserName,
          promptLanguage,
        );
        s2Usage = {
          input_tokens: 0,
          output_tokens: Math.max(1, Math.ceil(reply.length / 4)),
        };
        s2FinishReason = 'identity_state_query_short_circuit';
        console.info(
          `[pipeline] identity-state-query shortcut: chars=${reply.length} user_name=${effectiveUserName ?? 'unknown'}`,
        );
      } else {
        const preS2Ms = Date.now() - startMs;
        console.info(`[pipeline] pre-S2 overhead: ${preS2Ms}ms (S1: ${s1Ms}ms, post-S1: ${preS2Ms - s1Ms}ms, WI_activated: ${wiActivatedIds.length}, decision: ${decision}, directive: "${directiveResult.patternId}")`);
        const s2Start = Date.now();
        let s2FirstTokenMs: number | null = null;
        let streamedReply = '';
        try {
          const s2Result = await this.s2Queue.enqueue(async () => {
            return callSystem2(assembled!, s2Config);
          });

          // Consume stream to get full text, collect usage, buffer chunks for SSE passthrough
          for await (const chunk of s2Result.stream) {
            if (s2FirstTokenMs === null && chunk.type === 'text_delta') {
              s2FirstTokenMs = Date.now() - s2Start;
            }
            if (chunk.type === 'text_delta' && chunk.text) {
              streamedReply += chunk.text;
            }
            s2StreamChunks.push(chunk);
            if (hooks?.onSystem2Chunk) {
              try {
                await hooks.onSystem2Chunk(chunk);
              } catch (hookError) {
                // Hook failures should not break the core pipeline flow.
                console.warn('[pipeline] onSystem2Chunk hook failed:', hookError);
              }
            }
            if (chunk.type === 'stop') {
              if (chunk.usage) {
                s2Usage = chunk.usage;
              }
              if (chunk.finishReason) {
                s2FinishReason = chunk.finishReason;
              }
            }
          }
          reply = streamedReply || s2Result.text;
          s2FinishReason = s2FinishReason ?? s2Result.finishReason;
          s2Degraded = Boolean(s2Result.degraded);
          s2DegradeReason = s2Result.degradeReason;

          console.info(
            `[pipeline] S2 reply: chars=${reply.length} finish=${s2FinishReason ?? 'unknown'} degraded=${s2Degraded}${s2DegradeReason ? `(${s2DegradeReason})` : ''} chunks=${s2StreamChunks.length} TTFT=${s2FirstTokenMs ?? 'N/A'}ms total_s2=${Date.now() - s2Start}ms tokens_out=${s2Usage?.output_tokens ?? '?'}`,
          );

          // Log when the provider truncated output due to token budget
          if (s2FinishReason === 'length') {
            console.warn(
              `[pipeline] S2 finish_reason=length — provider hit token ceiling (max_tokens=${maxOutputTokens}, output_tokens=${s2Usage?.output_tokens ?? '?'}, chars=${streamedReply.length}). Reply may be truncated.`,
            );
          }
        } catch (err) {
          // Stream-level failures (e.g., AbortError, socket close mid-stream).
          // If we already received partial content, use it instead of degrading to kaomoji.
          if (streamedReply.length > 20) {
            const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.message.includes('aborted'));
            console.warn(
              `[pipeline] S2 stream interrupted after ${streamedReply.length} chars${isTimeout ? ' (timeout)' : ''}, using partial reply:`,
              err instanceof Error ? err.message : String(err),
            );
            reply = streamedReply;
            s2Usage = { input_tokens: 0, output_tokens: Math.ceil(streamedReply.length / 4) };
            s2FinishReason = isTimeout ? 'timeout' : 'interrupted';
          } else {
            console.error('[pipeline] S2 stream failed, degrading to hesitate:', err);
            reply = coldKaomoji[Math.floor(Math.random() * coldKaomoji.length)];
            s2Usage = { input_tokens: 0, output_tokens: 1 };
            s2StreamChunks.push({ type: 'text_delta', text: reply });
            s2StreamChunks.push({
              type: 'stop',
              usage: { input_tokens: 0, output_tokens: 1 },
            });
            s2FinishReason = 'degraded_stream_error';
            s2Degraded = true;
            s2DegradeReason = 'stream_error';
          }
        }
        s2Ms = Date.now() - s2Start;
        console.info(`[pipeline] S2 TTFT: ${s2FirstTokenMs ?? 'N/A'}ms, S2 total: ${s2Ms}ms, request total: ${Date.now() - startMs}ms`);
      }

      // Strip wrapping quotation marks from S2 reply
      if (reply) {
        reply = sanitizeReasoningLeak(reply);
        reply = reply.replace(/^[「"'""'']+|[」"'""'']+$/g, '').trim();
      }

      // Phase 2: Post-processor — scan S2 output for banned words, update streak
      if (reply && resolvedOutputStyle !== 'casual') {
        const postResult = scanForBannedWords(
          reply,
          this.config.character_language,
          newSnapshot.banned_word_streak ?? {},
          qualityProfile,
        );
        newSnapshot.banned_word_streak = postResult.updatedStreak;
        // Store scan results for metrics
        s2BannedWordHits = postResult.hitCount;
        s2BannedWordsFound = postResult.wordsFound;
      }
    }

    // Write emotion_state.md after S2 (post-processor may have updated banned_word_streak)
    await this.memoryQueue.enqueue(async () => {
      this.emotionStore.write(this.config.workspace_path, newSnapshot);
      writeCustomEmotionProfile(this.config.workspace_path, updatedCustomProfile);
    });

    // (m) Write metrics (including Phase 1+2 quality fields)
    const metrics: CoordinatorMetrics = {
      timestamp: event.timestamp,
      trigger: event.trigger,
      duration_ms: Date.now() - startMs,
      system1_ms: s1Ms,
      system2_ms: s2Ms,
      emotion_delta: effectiveEmotionDeltas,
      wi_activated: wiActivatedIds.length,
      wi_total: allWI.length,
      actions: decision === 'reply' ? ['reply'] : [decision],
      token_usage: {
        s1_in: 0,
        s1_out: 0,
        s2_in: s2Usage?.input_tokens ?? null,
        s2_out: s2Usage?.output_tokens ?? null,
      },
      degraded: s1Degraded || s2Degraded,
      write_directive: directiveResult.directive,
      write_directive_pattern: directiveResult.patternId,
      output_style: decision === 'reply'
        ? (this.loadCardData()?.output_style ?? this.config.output_style ?? 'default')
        : undefined,
      banned_word_hits: s2BannedWordHits > 0 ? s2BannedWordHits : undefined,
      banned_words_found: s2BannedWordsFound.length > 0 ? s2BannedWordsFound : undefined,
      s1_banned_word_sanitized: s1Sanitized.replaced || undefined,
      write_directive_debug: directiveResult.debug,
      fault_injection: faultState.enabled || appliedFaults.length > 0
        ? { enabled: faultState.enabled, applied: appliedFaults }
        : undefined,
      s2_finish_reason: s2FinishReason,
    };
    this.metricsWriter.write(metrics);

    // Build action list
    const actions: import('../types/actions.js').Action[] = decision === 'reply' && reply
      ? [{
          type: 'reply' as const,
          content: reply,
          delivery_mode: resolveRuntimeAwareDeliveryMode(
            emotionAfter,
            runtimeEmotionDials,
            earlyContactRuntime,
          ),
        }, ...memoryActions, ...socialActions]
      : [{ type: decision as 'hesitate' | 'suppress' }, ...memoryActions, ...socialActions];

    // Create replay stream from buffered chunks for SSE passthrough
    const replayStream = s2StreamChunks.length > 0
      ? (async function* () {
          for (const chunk of s2StreamChunks) {
            yield chunk;
          }
        })()
      : undefined;

    this.traceWriter.write({
      trace_id: traceId,
      timestamp: event.timestamp,
      trace_version: 2,
      run_kind: resolveDebugRunKind(event.metadata),
      debug_capability_level: resolveDebugCapabilityLevel(this.config.debug_mode),
      event: {
        trigger: event.trigger,
        content: event.content,
        metadata: event.metadata,
      },
      decision,
      actions,
      action_types: actions.map(action => action.type),
      impulse,
      emotion_before: emotionBefore,
      emotion_after: newSnapshot,
      system1_output_raw: system1Output,
      s1_input: s1PromptForTrace,
      s2_input: assembled ? { system: assembled.system, messages: assembled.messages } : undefined,
      s2_output: reply ?? undefined,
      wi: {
        total_entries: allWI.length,
        candidate_ids: wiCandidateIds,
        activated_ids: wiActivatedIds,
        candidate_scores: wiCandidateScores,
      },
      fault_injection: {
        enabled: faultState.enabled,
        applied: appliedFaults,
      },
      metrics,
      reply: reply ?? null,
      kernel_entry: (() => {
        const raw = event.metadata?.kernel_entry;
        if (!raw || typeof raw !== 'object') return undefined;
        const entry = raw as {
          accepted?: unknown;
          entry_mode?: unknown;
          reject_reasons?: unknown;
          capabilities?: unknown;
        };
        if (typeof entry.accepted !== 'boolean') return undefined;
        if (entry.entry_mode !== 'full' && entry.entry_mode !== 'limited' && entry.entry_mode !== 'reject') return undefined;
        const validRejectReasons = [
          'mode_disabled',
          'unsupported_trigger',
          'runtime_state_unavailable',
          'planner_contract_unavailable',
          's2_execution_unavailable',
          'policy_blocked',
          'state_integrity_risk',
          'execution_reliability_risk',
        ] as const satisfies readonly BehaviorKernelEntryRejectReason[];
        if (!Array.isArray(entry.reject_reasons) || !entry.reject_reasons.every((item) => typeof item === 'string' && validRejectReasons.includes(item as BehaviorKernelEntryRejectReason))) {
          return undefined;
        }
        const reject_reasons = entry.reject_reasons as BehaviorKernelEntryRejectReason[];
        const capabilities = (() => {
          if (!entry.capabilities || typeof entry.capabilities !== 'object') return undefined;
          const c = entry.capabilities as Record<string, unknown>;
          const keys = [
            'state_update_allowed',
            'planner_allowed',
            's2_execution_allowed',
            'public_life_side_effects_allowed',
            'tool_side_effects_allowed',
            'media_side_effects_allowed',
          ] as const;
          if (!keys.every((key) => typeof c[key] === 'boolean')) return undefined;
          return {
            state_update_allowed: c.state_update_allowed as boolean,
            planner_allowed: c.planner_allowed as boolean,
            s2_execution_allowed: c.s2_execution_allowed as boolean,
            public_life_side_effects_allowed: c.public_life_side_effects_allowed as boolean,
            tool_side_effects_allowed: c.tool_side_effects_allowed as boolean,
            media_side_effects_allowed: c.media_side_effects_allowed as boolean,
          };
        })();
        return {
          accepted: entry.accepted,
          entry_mode: entry.entry_mode,
          reject_reasons: [...entry.reject_reasons],
          capabilities,
        };
      })(),
    });

    // Canonical display segment projection — Alan-owned, one parse point
    const display_segments = this.config.explicit_segment_contract && reply
      ? parseDisplaySegments(reply)
      : undefined;
    const display_segment_source = display_segments ? 'explicit' as const : undefined;

    return {
      trace_id: traceId,
      decision,
      actions,
      metrics,
      impulse,
      emotion: newSnapshot,
      system1: system1Output,
      reply,
      stream: replayStream,
      display_segments,
      display_segment_source,
    };
  }
}

// --- Helpers ---

function readFileOr(filePath: string, fallback: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return fallback;
  }
}

function buildGoalContextFromMetadata(
  metadata: Record<string, unknown> | undefined,
  language: AlanConfig['character_language'],
): string | undefined {
  const source = typeof metadata?.goal_source === 'string'
    ? metadata.goal_source
    : undefined;
  const primary = typeof metadata?.goal_primary === 'string'
    ? metadata.goal_primary
    : undefined;
  if (!source && !primary) return undefined;

  const secondary = typeof metadata?.goal_secondary === 'string'
    ? metadata.goal_secondary
    : undefined;
  const primaryHint = typeof metadata?.goal_primary_hint === 'string'
    ? metadata.goal_primary_hint.trim()
    : '';
  const secondaryHint = typeof metadata?.goal_secondary_hint === 'string'
    ? metadata.goal_secondary_hint.trim()
    : '';
  const normalizedSource = source === 'mission' || source === 'baseline'
    ? source
    : 'unknown';
  const lang = language ?? 'en';
  const templates: Record<'zh' | 'en' | 'ja', {
    title: string;
    source: string;
    primary: string;
    secondary: string;
    primaryHint: string;
    secondaryHint: string;
    guidanceCommon: string;
    guidanceMission: string;
    guidanceBaseline: string;
    guidanceFallback: string;
  }> = {
    zh: {
      title: '## 当前目标上下文',
      source: '来源',
      primary: '主目标',
      secondary: '辅目标',
      primaryHint: '主目标潜在动机',
      secondaryHint: '辅目标潜在动机',
      guidanceCommon: '指导：优先满足主目标，辅目标只能温和辅助。',
      guidanceMission: 'Mission模式：允许稍微更主动推进目标，但不得破坏信任或陪伴感。',
      guidanceBaseline: 'Baseline模式：陪伴信任与情绪共鸣优先，避免交易导向的推动。',
      guidanceFallback: '状态未知：保持稳健陪伴风格，避免目标表达过强。',
    },
    en: {
      title: '## Active Goal Context',
      source: 'source',
      primary: 'primary_goal',
      secondary: 'secondary_goal',
      primaryHint: 'primary_hint',
      secondaryHint: 'secondary_hint',
      guidanceCommon: 'Guidance: prioritize primary goal; keep secondary subtle and non-intrusive.',
      guidanceMission: 'Mission mode: you may be a bit more proactive, but do not break trust or companion tone.',
      guidanceBaseline: 'Baseline mode: companion trust and emotional resonance come first; avoid transactional nudges.',
      guidanceFallback: 'Unknown mode: stay conservative and companionship-first.',
    },
    ja: {
      title: '## 現在の目標コンテキスト',
      source: 'ソース',
      primary: '主目標',
      secondary: '副目標',
      primaryHint: '主目標の潜在動機',
      secondaryHint: '副目標の潜在動機',
      guidanceCommon: '指針: 主目標を優先し、副目標は控えめに補助する。',
      guidanceMission: 'Missionモード: やや積極的に目標へ寄せてもよいが、信頼と伴走感を損なわないこと。',
      guidanceBaseline: 'Baselineモード: 信頼と感情的な寄り添いを最優先し、取引的な誘導は避ける。',
      guidanceFallback: 'モード不明: 保守的に、伴走重視で振る舞う。',
    },
  };
  const tmpl = templates[lang] ?? templates.en;
  const lines = [
    tmpl.title,
    `- ${tmpl.source}: ${source ?? 'unknown'}`,
    `- ${tmpl.primary}: ${primary ?? 'unknown'}`,
  ];
  if (secondary && secondary.length > 0) {
    lines.push(`- ${tmpl.secondary}: ${secondary}`);
  }
  if (primaryHint.length > 0) {
    lines.push(`- ${tmpl.primaryHint}: ${primaryHint}`);
  }
  if (secondaryHint.length > 0) {
    lines.push(`- ${tmpl.secondaryHint}: ${secondaryHint}`);
  }
  lines.push(`- ${tmpl.guidanceCommon}`);
  if (normalizedSource === 'mission') {
    lines.push(`- ${tmpl.guidanceMission}`);
  } else if (normalizedSource === 'baseline') {
    lines.push(`- ${tmpl.guidanceBaseline}`);
  } else {
    lines.push(`- ${tmpl.guidanceFallback}`);
  }
  return lines.join('\n');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


function makeDefaultSnapshot(): EmotionSnapshot {
  const now = new Date().toISOString();
  return {
    current: makeEmotionState(0.5),
    baseline: makeEmotionState(0.5),
    suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
    memory_pools: { attachment_pool: 0, stress_pool: 0 },
    custom_state: {},
    last_interaction: now,
    session_start: now,
  };
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function getMemoryPools(snapshot: EmotionSnapshot): MemoryPools {
  const pools = snapshot.memory_pools;
  if (!pools) {
    return { attachment_pool: 0, stress_pool: 0 };
  }
  return {
    attachment_pool: clamp01(pools.attachment_pool),
    stress_pool: clamp01(pools.stress_pool),
  };
}

function updateMemoryPools(
  prev: MemoryPools,
  emotionDeltas: Partial<Record<EmotionDimension, number>>,
  elapsedHours: number,
  trigger: import('../types/actions.js').TriggerType,
  suppressionAccumulated: number,
): MemoryPools {
  const attachmentHalfLife = 72; // hours
  const stressHalfLife = 48; // hours

  const attachmentDecayed = prev.attachment_pool * Math.exp(-elapsedHours / attachmentHalfLife);
  const stressDecayed = prev.stress_pool * Math.exp(-elapsedHours / stressHalfLife);

  const relationalBoost = (trigger === 'user_message' || trigger === 'direct_message') ? 0.03 : 0;

  const dTrust = emotionDeltas.trust ?? 0;
  const dLonging = emotionDeltas.longing ?? 0;
  const dJoy = emotionDeltas.joy ?? 0;
  const dAnxiety = emotionDeltas.anxiety ?? 0;
  const dAnger = emotionDeltas.anger ?? 0;
  const dSadness = emotionDeltas.sadness ?? 0;

  const attachmentDeltaRaw = dTrust * 0.25 + dLonging * 0.2 + dJoy * 0.1 + relationalBoost;
  const stressDeltaRaw = dAnxiety * 0.3 + dAnger * 0.25 + dSadness * 0.2 - dJoy * 0.1;
  const suppressionCarry = Math.min(0.05, suppressionAccumulated * 0.01);

  const attachmentDelta = Math.max(-0.05, Math.min(0.08, attachmentDeltaRaw));
  const stressDelta = Math.max(-0.08, Math.min(0.1, stressDeltaRaw + suppressionCarry));

  return {
    attachment_pool: clamp01(attachmentDecayed + attachmentDelta),
    stress_pool: clamp01(stressDecayed + stressDelta),
  };
}

function computeMemoryPressure(pools: MemoryPools): number {
  // Keep pressure small so it nudges behavior without overriding core impulse signals.
  const pressure = pools.attachment_pool * 0.08 + pools.stress_pool * 0.22;
  return Math.min(0.25, Math.max(0, pressure));
}

function getCustomEmotionDefs(cardData: CardData | null): Record<string, CustomEmotionDef> {
  const raw = cardData?.behavioral_engine?.custom_emotions;
  if (!raw) return {};
  const defs: Record<string, CustomEmotionDef> = {};

  for (const [name, cfg] of Object.entries(raw)) {
    if (!cfg || !Array.isArray(cfg.range) || cfg.range.length !== 2) continue;
    if (name.length === 0 || name.length > 64) continue;
    const min = Number(cfg.range[0]);
    const max = Number(cfg.range[1]);
    const baseline = Number(cfg.baseline);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(baseline)) continue;
    if (min >= max) continue;
    const projection = parseProjection(cfg.projection);
    const clampedBaseline = Math.min(max, Math.max(min, baseline));
    defs[name] = {
      baseline: clampedBaseline,
      range: [min, max],
      projection,
    };
  }

  return defs;
}

function getCustomEmotionState(
  snapshot: EmotionSnapshot,
  defs: Record<string, CustomEmotionDef>,
): Record<string, number> {
  const state: Record<string, number> = {};
  const prev = snapshot.custom_state ?? {};
  for (const [name, def] of Object.entries(defs)) {
    const value = typeof prev[name] === 'number' ? prev[name] : def.baseline;
    state[name] = clampRange(value, def.range);
  }
  return state;
}

function sanitizeCustomDeltas(
  raw: Record<string, number> | undefined,
  defs: Record<string, CustomEmotionDef>,
): Record<string, number> {
  if (!raw) return {};
  const clean: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!defs[key]) continue;
    if (!Number.isFinite(value)) continue;
    clean[key] = Math.min(0.3, Math.max(-0.3, value));
  }
  return clean;
}

function applyProfileGains(
  deltas: Record<string, number>,
  profile: CustomEmotionProfile,
): Record<string, number> {
  const adjusted: Record<string, number> = {};
  for (const [name, delta] of Object.entries(deltas)) {
    const entry = profile.emotions[name];
    const gain = entry ? clampGain(entry.delta_gain) : 1.0;
    adjusted[name] = Math.min(0.3, Math.max(-0.3, delta * gain));
  }
  return adjusted;
}

function updateCustomEmotionState(
  prev: Record<string, number>,
  defs: Record<string, CustomEmotionDef>,
  deltas: Record<string, number>,
  elapsedHours: number,
): Record<string, number> {
  const next: Record<string, number> = {};
  const halfLifeHours = 12;
  const decayRate = Math.max(0, elapsedHours) / halfLifeHours;
  const decay = Math.exp(-decayRate);

  for (const [name, def] of Object.entries(defs)) {
    const current = prev[name] ?? def.baseline;
    const towardBaseline = def.baseline + (current - def.baseline) * decay;
    const span = Math.max(0.0001, def.range[1] - def.range[0]);
    const appliedDelta = (deltas[name] ?? 0) * span * 0.35;
    next[name] = clampRange(towardBaseline + appliedDelta, def.range);
  }

  return next;
}

function projectCustomToCoreDeltas(
  before: Record<string, number>,
  after: Record<string, number>,
  defs: Record<string, CustomEmotionDef>,
  profile: CustomEmotionProfile,
): ProjectionResult {
  const projected: Partial<Record<EmotionDimension, number>> = {};
  const byEmotion: Record<string, Partial<Record<EmotionDimension, number>>> = {};

  for (const [name, def] of Object.entries(defs)) {
    const span = Math.max(0.0001, def.range[1] - def.range[0]);
    const normalizedShift = ((after[name] ?? def.baseline) - (before[name] ?? def.baseline)) / span;
    if (Math.abs(normalizedShift) < 0.0001) continue;
    const projection = mergeProjectionWithBias(
      def.projection ?? inferProjectionProfile(name),
      profile.emotions[name]?.projection_bias,
    );
    const local: Partial<Record<EmotionDimension, number>> = {};
    for (const [dim, weight] of Object.entries(projection) as Array<[EmotionDimension, number]>) {
      const contribution = normalizedShift * weight;
      local[dim] = contribution;
      projected[dim] = (projected[dim] ?? 0) + contribution;
    }
    byEmotion[name] = local;
  }

  for (const dim of Object.keys(projected) as EmotionDimension[]) {
    projected[dim] = Math.min(0.15, Math.max(-0.15, projected[dim] ?? 0));
  }
  return { total: projected, by_emotion: byEmotion };
}

function inferProjectionProfile(name: string): Record<EmotionDimension, number> {
  const n = name.toLowerCase();

  if (/(anger|rage|hate|resent|furious)/.test(n)) {
    return { anger: 0.6, anxiety: 0.2, joy: -0.2, sadness: 0.1, longing: 0, trust: -0.1 };
  }
  if (/(fear|anx|panic|worry)/.test(n)) {
    return { anxiety: 0.65, sadness: 0.15, joy: -0.2, anger: 0.05, longing: 0, trust: -0.05 };
  }
  if (/(sad|grief|lonely|loss|depress)/.test(n)) {
    return { sadness: 0.6, anxiety: 0.15, joy: -0.2, longing: 0.1, trust: -0.05, anger: 0 };
  }
  if (/(love|crush|attach|miss|yearn|long)/.test(n)) {
    return { longing: 0.45, trust: 0.3, joy: 0.2, sadness: -0.05, anxiety: -0.05, anger: 0 };
  }
  if (/(joy|happy|excite|kitty|cute|comfort|safe)/.test(n)) {
    return { joy: 0.55, trust: 0.25, anxiety: -0.1, sadness: -0.05, longing: 0.05, anger: 0 };
  }

  return { joy: 0.25, trust: 0.15, sadness: -0.1, anxiety: -0.1, longing: 0.05, anger: 0 };
}

function parseProjection(
  projection: Partial<Record<EmotionDimension, number>> | undefined,
): Partial<Record<EmotionDimension, number>> | undefined {
  if (!projection) return undefined;

  const dims: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];
  const parsed: Partial<Record<EmotionDimension, number>> = {};
  let absSum = 0;

  for (const dim of dims) {
    const raw = projection[dim];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    const clamped = Math.min(1, Math.max(-1, raw));
    if (Math.abs(clamped) < 0.001) continue;
    parsed[dim] = clamped;
    absSum += Math.abs(clamped);
  }

  if (absSum <= 0.001) return undefined;
  if (absSum <= 1) return parsed;

  const normalized: Partial<Record<EmotionDimension, number>> = {};
  for (const [dim, value] of Object.entries(parsed) as Array<[EmotionDimension, number]>) {
    normalized[dim] = value / absSum;
  }
  return normalized;
}

function mergeProjectionWithBias(
  base: Partial<Record<EmotionDimension, number>>,
  bias: Partial<Record<EmotionDimension, number>> | undefined,
): Partial<Record<EmotionDimension, number>> {
  if (!bias) return base;
  const out: Partial<Record<EmotionDimension, number>> = {};
  const dims: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];
  for (const dim of dims) {
    const value = (base[dim] ?? 0) + (bias[dim] ?? 0);
    if (Math.abs(value) < 0.001) continue;
    out[dim] = Math.min(1, Math.max(-1, value));
  }
  return out;
}

function ensureProfileForDefs(
  profile: CustomEmotionProfile,
  defs: Record<string, CustomEmotionDef>,
): void {
  for (const name of Object.keys(defs)) {
    ensureEmotionProfileEntry(profile, name);
  }
}

function updateCustomEmotionProfile(
  profile: CustomEmotionProfile,
  customDeltas: Record<string, number>,
  projectedByEmotion: Record<string, Partial<Record<EmotionDimension, number>>>,
  decision: import('../types/actions.js').BehaviorDecision,
  trigger: import('../types/actions.js').TriggerType,
  timestamp: string,
): CustomEmotionProfile {
  const out: CustomEmotionProfile = {
    version: 1,
    updated_at: timestamp,
    emotions: { ...profile.emotions },
  };
  const decisionFactor = decision === 'reply' ? 1 : decision === 'hesitate' ? -0.3 : -0.7;
  const triggerFactor = trigger === 'user_message' ? 1 : 0.5;

  for (const [name, delta] of Object.entries(customDeltas)) {
    if (Math.abs(delta) < 0.001) continue;
    const prev = out.emotions[name] ?? {
      delta_gain: 1.0,
      samples: 0,
      updated_at: timestamp,
    };
    const magnitude = Math.min(0.3, Math.abs(delta));
    const gainDelta = magnitude * 0.06 * decisionFactor * triggerFactor;
    const nextGain = clampGain((prev.delta_gain ?? 1.0) + gainDelta);

    const projectionBias = { ...(prev.projection_bias ?? {}) };
    const contribution = projectedByEmotion[name] ?? {};
    for (const [dim, value] of Object.entries(contribution) as Array<[EmotionDimension, number]>) {
      const next = (projectionBias[dim] ?? 0) + value * 0.08 * decisionFactor;
      projectionBias[dim] = Math.min(0.6, Math.max(-0.6, next));
    }

    out.emotions[name] = {
      delta_gain: nextGain,
      samples: Math.max(0, (prev.samples ?? 0) + 1),
      updated_at: timestamp,
      projection_bias: Object.keys(projectionBias).length > 0 ? projectionBias : undefined,
    };
  }

  return out;
}

function mergeEmotionDeltas(
  base: Partial<Record<EmotionDimension, number>>,
  projection: Partial<Record<EmotionDimension, number>>,
): Partial<Record<EmotionDimension, number>> {
  const merged: Partial<Record<EmotionDimension, number>> = {};
  const dims: EmotionDimension[] = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];
  for (const dim of dims) {
    const value = (base[dim] ?? 0) + (projection[dim] ?? 0);
    if (Math.abs(value) < 0.0001) continue;
    merged[dim] = Math.min(0.3, Math.max(-0.3, value));
  }
  return merged;
}

function clampRange(value: number, range: [number, number]): number {
  return Math.min(range[1], Math.max(range[0], value));
}

function updateSuppression(
  prev: EmotionSnapshot['suppression'],
  decision: string,
  timestamp: string,
): EmotionSnapshot['suppression'] {
  if (decision === 'suppress') {
    return {
      count: prev.count + 1,
      consecutive_hesitate: 0,
      accumulated: prev.accumulated + 1,
      last_suppress: timestamp,
    };
  }
  if (decision === 'hesitate') {
    return {
      ...prev,
      consecutive_hesitate: prev.consecutive_hesitate + 1,
    };
  }
  // reply — reset consecutive hesitate
  return { ...prev, consecutive_hesitate: 0 };
}

function makeDegradedSystem1Output(): System1Output {
  return {
    event_classification: { type: 'user_message', importance: 0.3 },
    emotional_interpretation: {},
    cognitive_projection: '',
    wi_expansion: [],
    impulse_narrative: '',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function sanitizeReasoningLeak(text: string): string {
  let next = text;

  if (/<think>/i.test(next) && /<\/think>/i.test(next)) {
    next = next.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  }

  if (/<\/think>/i.test(next)) {
    next = next.replace(/^[\s\S]*?<\/think>/i, '').trim();
  }

  return next;
}
