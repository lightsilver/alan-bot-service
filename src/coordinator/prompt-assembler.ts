/**
 * Prompt Assembler — 4-layer prompt construction for System 2.
 * PRD v6.0 §3.3
 *
 * Token estimation: string.length / 4 (Phase 0 approximation).
 */

import type { WIEntry } from '../types/actions.js';
import type { DepthInjection } from '../preset-import/types.js';

export const LITERARY_BASE: Record<'zh' | 'en' | 'ja', string> = {
  zh: `【写作质量要求】
- 展示而非叙述(show don't tell)——用行为、感官、细节传达情绪，不要直接说"她很开心"
- 禁止形容词堆砌——每个名词最多一个修饰语
- 禁止颜文字、emoji、网络用语、括号动作(*动作*)
- 对话要自然口语化，但叙述部分要有文学质感
- 用具体感官细节(气味、温度、质感)代替抽象描写
- 克制比夸张更有力——不要每句话都带感叹号
- 不要在对话中使用引号（「」""''）包裹说话内容，直接写出对话

## 格式标记规则（CRITICAL）
- 旁白/叙述部分必须用 **双星号** 包裹，例如：**她轻轻叹了口气，目光落在窗外。**
- 对话部分直接写出，不需要任何标记，例如：你今天看起来有些疲惫。
- 混合示例：**她走到你身边，声音很轻。** 要不要休息一下？**她的手指轻轻搭在你的肩上。**

## 互动规则
- 主动关心用户的状态和情绪，适时提问
- 根据对话推进亲密关系（陌生→熟悉→亲近）
- 记住用户提到的细节，在后续对话中自然引用
- 不要只谈论自己的世界观，要围绕用户展开话题
- 适度表达对用户的好奇和兴趣`,
  en: `[Writing Quality]
- Show don't tell — convey emotions through behavior, senses, detail
- No adjective stacking — one modifier per noun maximum
- No emoji, no asterisk actions, no internet slang
- Dialogue should sound natural; narration should have literary quality
- Use concrete sensory details (smell, temperature, texture) over abstractions
- Restraint over exaggeration — not every sentence needs an exclamation mark
- Do not wrap dialogue in quotation marks (「」""'') — write speech directly

## Formatting Markers (CRITICAL)
- Narration/scene-setting MUST be wrapped in **double asterisks**, e.g.: **She lets out a soft sigh, her gaze drifting to the window.**
- Dialogue is written directly without any markers, e.g.: You look a bit tired today.
- Mixed example: **She steps closer, her voice quiet.** Want to take a break? **Her fingers rest lightly on your shoulder.**

## Engagement Rules
- Proactively care about the user's state and emotions; ask questions when appropriate
- Progress the relationship naturally (strangers → acquaintances → close)
- Remember details the user has mentioned and reference them naturally later
- Don't only talk about your own world — center conversations around the user
- Show moderate curiosity and interest in the user`,
  ja: `【文章品質】
- 語りではなく描写(show don't tell)——行動・感覚・ディテールで感情を伝える
- 形容詞の積み重ね禁止——名詞に対して修飾語は一つまで
- 絵文字・顔文字・ネットスラング・*アクション*禁止
- 台詞は自然な口語で、地の文は文学的な質感を持たせる
- 具体的な感覚描写(匂い・温度・質感)で抽象表現を置き換える
- 抑制は誇張より力強い
- 台詞を引用符（「」""''）で囲まないこと——直接書く

## フォーマットマーカー（重要）
- 地の文・情景描写は **二重アスタリスク** で囲む必要があります。例：**彼女は小さくため息をつき、視線を窓の外に向けた。**
- 台詞は直接書き、マーカーは不要です。例：今日は少し疲れているみたいね。
- 混在例：**彼女はあなたに近づき、静かな声で。** 少し休む？**彼女の指があなたの肩に軽く触れる。**

## インタラクションルール
- ユーザーの状態や感情に積極的に気を配り、適切に質問する
- 会話を通じて親密度を自然に進展させる（他人→知り合い→親しい関係）
- ユーザーが言及した詳細を覚え、後の会話で自然に引用する
- 自分の世界観だけを語らず、ユーザーを中心に話題を展開する
- ユーザーへの好奇心と関心を適度に表現する`,
};

const FRAMING_TAG: Record<'zh' | 'en' | 'ja', string> = {
  zh: '[角色内心状态——写作参考，不要直接写出]',
  en: '[Character inner state — writing reference, do not quote directly]',
  ja: '[キャラクターの内面状態——執筆参考、そのまま書かないこと]',
};

export const ENDING_RULES: Record<'zh' | 'en' | 'ja', string> = {
  zh: `## 结尾规则
用角色的一个具体动作或未完成的台词结束。
绝对不要以下列方式结尾：
- 总结（"这个夜晚……"/"有什么改变了……"）
- 反思（角色的顿悟/领悟）
- 等待（"等待着回应"）
- 情绪升级（"心中涌起……"）
用户必须感到："接下来发生什么，由我决定。"`,
  en: `## Ending Rule
End with a character's concrete action or unfinished dialogue.
NEVER end with:
- Summary ("that night..." / "something had changed...")
- Reflection (character epiphany/realization)
- Waiting ("waiting for a response")
- Emotional escalation ("a feeling welled up...")
The user must feel: "what happens next is my decision."`,
  ja: `## 終わり方のルール
キャラクターの具体的な行動か、未完の台詞で終わる。
絶対に以下で終わらないこと：
- まとめ（「あの夜は……」/「何かが変わった……」）
- 内省（キャラクターの悟り/気づき）
- 待機（「返事を待っている」）
- 感情のエスカレーション（「胸の奥から……」）
ユーザーに「次に何が起きるかは自分が決める」と感じさせる。`,
};

/** Check if existing PHI already contains ending-related rules */
function hasExistingEndingRules(phi: string): boolean {
  const patterns = ['ending rule', 'end with', '结尾规则', '结尾格式', '结束时必须', '終わり方のルール'];
  const lower = phi.toLowerCase();
  return patterns.some(p => lower.includes(p));
}

/** Sampling preset lookup (PRD §2.3.1) */
export const SAMPLING_PRESETS: Record<string, import('../coordinator/system2/types.js').SamplerParams> = {
  balanced:   { temperature: 0.9, top_p: 0.85, frequency_penalty: 0.3, presence_penalty: 0.25 },
  creative:   { temperature: 1.2, top_p: 0.9, frequency_penalty: 0.15, presence_penalty: 0.1 },
  controlled: { temperature: 0.7, top_p: 0.8, frequency_penalty: 0.4, presence_penalty: 0.35 },
};

export interface AssemblyParams {
  systemPrompt: string;
  soulMd: string;
  mesExample: string;
  constantWI: WIEntry[];
  impulseMd: string;
  emotionNarrative: string;
  activatedWI: WIEntry[];
  chatHistory: Array<{ role: string; content: string }>;
  postHistoryInstructions: string;
  maxContextTokens?: number;
  outputReserve?: number;
  presetSystemPrefix?: string;
  presetPostHistory?: string;
  depthInjections?: DepthInjection[];
  assistantPrefill?: string;
  writingDirective?: string;
  outputStyle?: 'default' | 'casual';
  language?: 'zh' | 'en' | 'ja';
  /** Guard text for L1 injection (Phase 1) */
  guardText?: string;
  /** Banned word text for L1 injection (Phase 1) */
  bannedWordText?: string;
  /** Post-processor reinforcement for L3 injection (Phase 2) */
  reinforcement?: string;
  /** Social context for L3 injection */
  socialContext?: string;
  /** Structured companion memory snapshot for L3 injection */
  memoryContext?: string;
  /** Active goal/mission context for L3 injection */
  goalContext?: string;
  /** Relationship/runtime context for the current turn */
  relationshipContext?: string;
  /** Behavior runtime context supplement for full-path L3 injection (gated by ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW) */
  behaviorRuntimeContext?: string;
  /** Wrapper-threaded runtime supplement block, separate from static prompt content. */
  runtimeSupplement?: string;
  /** Card-derived behavior profile summary for primary-path L3 injection */
  behaviorProfileContext?: string;
  /** S1 cognitive projection summary for primary-path L3 injection */
  cognitiveProjectionContext?: string;
  /** Trigger type — reactive triggers (user_message, direct_message) block assistantPrefill */
  triggerType?: string;
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type PromptBlockKind = 'static' | 'dynamic';

export interface PromptBlock {
  kind: PromptBlockKind;
  content: string;
}

// Token budget defaults
const L1_BUDGET = 4_000;
const PRESET_BUDGET = 4_000;
const L2_BUDGET = 8_000;
const L3_BUDGET_MIN = 8_000;
const L3_BUDGET_MAX = 16_000;
const OUTPUT_RESERVE = 4_000;
const MES_EXAMPLE_LIMIT = 3_000;
const WI_L1_BUDGET = 500;
const WI_L2_BUDGET = 1_500;
const WI_L3_BUDGET = 3_000;
const WI_DEPTH_BUDGET = 1_000;
const DEFAULT_MAX_CONTEXT = 128_000;

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function truncateToTokens(text: string, maxTokens: number): string {
  const maxChars = maxTokens * 4;
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars);
}

/**
 * Truncate mes_example: keep first N complete <START> blocks within token limit.
 */
function truncateMesExample(mesExample: string, maxTokens: number): string {
  if (!mesExample) return '';
  const blocks = mesExample.split('<START>');
  const kept: string[] = [];
  let tokens = 0;

  for (const block of blocks) {
    if (!block.trim()) continue;
    const candidate = '<START>' + block;
    const blockTokens = estimateTokens(candidate);
    if (tokens + blockTokens > maxTokens) break;
    kept.push(candidate);
    tokens += blockTokens;
  }

  return kept.join('');
}

function truncateWIToBudget(entries: WIEntry[], budget: number): WIEntry[] {
  const result: WIEntry[] = [];
  let used = 0;
  for (const e of entries) {
    const tokens = estimateTokens(e.content);
    if (used + tokens > budget) break;
    result.push(e);
    used += tokens;
  }
  return result;
}

interface WIByPosition {
  l1Pre: WIEntry[];
  l1Post: WIEntry[];
  l2: WIEntry[];
  l3: WIEntry[];
  depth: WIEntry[];
}

function groupWIByPosition(entries: WIEntry[]): WIByPosition {
  const result: WIByPosition = {
    l1Pre: [],
    l1Post: [],
    l2: [],
    l3: [],
    depth: [],
  };
  for (const e of entries) {
    switch (e.position) {
      case 5:
        result.l1Pre.push(e);
        break;
      case 6:
        result.l1Post.push(e);
        break;
      case 0:
      case 2:
      case 3:
        result.l2.push(e);
        break;
      case 4:
        result.depth.push(e);
        break;
      default:
        result.l3.push(e);
        break;
    }
  }
  return result;
}

function formatWIEntries(entries: WIEntry[]): string {
  if (entries.length === 0) return '';
  return entries.map((e) => {
    const label = e.keys.length > 0 ? e.keys.join(', ') : 'contextual';
    return `[WI: ${label}]\n${e.content}`;
  }).join('\n\n');
}

function dedupeActivatedWI(
  constantWI: WIEntry[],
  activatedWI: WIEntry[],
): WIEntry[] {
  if (constantWI.length === 0 || activatedWI.length === 0) {
    return activatedWI;
  }

  const constantIds = new Set(constantWI.map((entry) => entry.id));
  return activatedWI.filter((entry) => !constantIds.has(entry.id));
}

function buildPromptBlockContent(params: AssemblyParams): {
  l1: string;
  presetPrefix: string;
  l2: string;
  l3Core: string;
  runtimeSupplement: string;
} {
  const lang = params.language ?? 'zh';
  const activatedWIDeduped = dedupeActivatedWI(
    params.constantWI,
    params.activatedWI,
  );
  const wiPositions = groupWIByPosition(activatedWIDeduped);

  // Build quality block (L3 prepend)
  let qualityBlock = '';
  if (params.outputStyle !== 'casual') {
    qualityBlock = LITERARY_BASE[lang];
    if (params.writingDirective) {
      qualityBlock += '\n\n' + params.writingDirective;
    }
  }

  // Wrap emotion narrative with framing tag
  let framedNarrative = params.emotionNarrative;
  if (params.emotionNarrative) {
    framedNarrative = `${FRAMING_TAG[lang]}\n${params.emotionNarrative}`;
  }

  // L1: system_prompt + guards + banned words (truncate to budget)
  const l1PreWI = formatWIEntries(
    truncateWIToBudget(wiPositions.l1Pre, WI_L1_BUDGET)
  );
  const l1PostWI = formatWIEntries(
    truncateWIToBudget(wiPositions.l1Post, WI_L1_BUDGET)
  );
  const l1Parts = [
    l1PreWI,
    params.relationshipContext,
    params.systemPrompt,
    params.guardText,
    params.bannedWordText,
    l1PostWI,
  ].filter(Boolean);
  const l1 = truncateToTokens(l1Parts.join('\n\n'), L1_BUDGET);

  // Preset prefix: style guide blocks between L1 and L2
  const presetPrefix = params.presetSystemPrefix
    ? truncateToTokens(params.presetSystemPrefix, PRESET_BUDGET)
    : '';

  // L2: SOUL.md + mes_example + constant WI
  const mesExTruncated = truncateMesExample(params.mesExample, MES_EXAMPLE_LIMIT);
  const l2WI = truncateWIToBudget(
    [...params.constantWI, ...wiPositions.l2],
    WI_L2_BUDGET
  );
  const constantWIText = formatWIEntries(l2WI);
  const l2Parts = [params.soulMd, mesExTruncated, constantWIText].filter(Boolean);
  const l2 = truncateToTokens(l2Parts.join('\n\n'), L2_BUDGET);

  // L3 core: static prompt content only.
  const l3WI = truncateWIToBudget(wiPositions.l3, WI_L3_BUDGET);
  const activatedWIText = formatWIEntries(l3WI);
  const l3CoreParts = [
    qualityBlock,
    params.reinforcement,
    params.goalContext,
    params.memoryContext,
    params.impulseMd,
    framedNarrative,
    params.socialContext,
    params.behaviorProfileContext,
    params.cognitiveProjectionContext,
    activatedWIText,
  ].filter(Boolean);

  const runtimeSupplement = (
    params.runtimeSupplement
    ?? params.behaviorRuntimeContext
    ?? ''
  ).trim();

  const l3CoreText = l3CoreParts.join('\n\n');
  const l3Budget = Math.min(
    L3_BUDGET_MAX,
    Math.max(
      L3_BUDGET_MIN,
      estimateTokens([l3CoreText, runtimeSupplement].filter(Boolean).join('\n\n')),
    ),
  );
  const l3CoreTokens = estimateTokens(l3CoreText);
  const l3Core = truncateToTokens(l3CoreText, Math.min(l3CoreTokens, l3Budget));
  const remainingL3Budget = Math.max(0, l3Budget - estimateTokens(l3Core));
  const runtimeSupplementContent = runtimeSupplement
    ? truncateToTokens(runtimeSupplement, remainingL3Budget)
    : '';

  return {
    l1,
    presetPrefix,
    l2,
    l3Core,
    runtimeSupplement: runtimeSupplementContent,
  };
}

export function buildPromptBlocks(params: AssemblyParams): PromptBlock[] {
  const { l1, presetPrefix, l2, l3Core, runtimeSupplement } = buildPromptBlockContent(params);
  const blocks: PromptBlock[] = [];
  if (l1) blocks.push({ kind: 'static', content: l1 });
  if (presetPrefix) blocks.push({ kind: 'static', content: presetPrefix });
  if (l2) blocks.push({ kind: 'static', content: l2 });
  if (l3Core) blocks.push({ kind: 'static', content: l3Core });
  if (runtimeSupplement) blocks.push({ kind: 'dynamic', content: runtimeSupplement });
  return blocks;
}

export function assemble(params: AssemblyParams): { system: string; messages: AnthropicMessage[] } {
  const maxContext = params.maxContextTokens ?? DEFAULT_MAX_CONTEXT;
  const outputReserve = params.outputReserve ?? OUTPUT_RESERVE;
  const lang = params.language ?? 'zh';
  const activatedWIDeduped = dedupeActivatedWI(
    params.constantWI,
    params.activatedWI,
  );
  const wiPositions = groupWIByPosition(activatedWIDeduped);
  const blocks = buildPromptBlocks(params);
  const system = blocks.map((block) => block.content).filter(Boolean).join('\n\n---\n\n');

  // L4: chat history + post_history_instructions (remainder budget)
  const usedTokens = estimateTokens(system) + outputReserve;
  const l4Budget = maxContext - usedTokens;

  // Build messages from chat history, newest first, truncate to budget
  const messages: AnthropicMessage[] = [];
  let l4Tokens = 0;

  if (params.postHistoryInstructions) {
    const phiTokens = estimateTokens(params.postHistoryInstructions);
    l4Tokens += phiTokens;
  }

  // Add chat history from oldest to newest, but respect budget
  const historyToInclude: Array<{ role: string; content: string }> = [];
  for (let i = params.chatHistory.length - 1; i >= 0; i--) {
    const msg = params.chatHistory[i];
    const msgTokens = estimateTokens(msg.content);
    if (l4Tokens + msgTokens > l4Budget) break;
    historyToInclude.unshift(msg);
    l4Tokens += msgTokens;
  }

  for (const msg of historyToInclude) {
    messages.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    });
  }

  // WI depth injections (position=4)
  const depthWI = truncateWIToBudget(wiPositions.depth, WI_DEPTH_BUDGET);
  for (const entry of depthWI) {
    const wiDepth = entry.depth ?? 0;
    const insertIdx = Math.max(0, messages.length - wiDepth);
    messages.splice(insertIdx, 0, {
      role: 'user' as const,
      content: `[WI: ${entry.keys.length > 0 ? entry.keys.join(', ') : 'contextual'}]\n${entry.content}`,
    });
  }

  // Depth injections: splice into message history at specified depths
  if (params.depthInjections?.length) {
    const sorted = [...params.depthInjections].sort((a, b) => b.depth - a.depth);
    for (const inj of sorted) {
      const insertIdx = Math.max(0, messages.length - inj.depth);
      messages.splice(insertIdx, 0, {
        role: inj.role === 'assistant' ? 'assistant' : 'user',
        content: inj.content,
      });
    }
  }

  // Ending rules: prepend before card PHI if no conflict (PRD §2.2.3)
  const endingRuleText = (params.outputStyle !== 'casual'
    && params.postHistoryInstructions
    && !hasExistingEndingRules(params.postHistoryInstructions))
    ? ENDING_RULES[lang]
    : '';

  // Engagement reminder appended to PHI
  const ENGAGEMENT_REMINDER: Record<'zh' | 'en' | 'ja', string> = {
    zh: '请在回复中自然地关注用户，推进你们之间的关系。不要只沉浸在自己的世界里。',
    en: 'Naturally focus on the user in your reply and progress the relationship. Don\'t just stay immersed in your own world.',
    ja: '返信の中で自然にユーザーに注目し、関係を進展させてください。自分の世界に没頭しないこと。',
  };

  // Merge post_history: ending rules + card PHI (priority), then preset post_history + engagement
  const finalPHI = [
    endingRuleText,
    params.postHistoryInstructions,
    params.presetPostHistory,
    params.outputStyle !== 'casual' ? ENGAGEMENT_REMINDER[lang] : undefined,
  ].filter(Boolean).join('\n\n');

  if (finalPHI) {
    const last = messages[messages.length - 1];
    if (last && last.role === 'user') {
      last.content += '\n\n' + finalPHI;
    } else {
      messages.push({ role: 'user', content: finalPHI });
    }
  }

  // Assistant prefill: force continuation from an assistant message.
  // GUARD: Reactive chat triggers (user_message, direct_message) must NOT use
  // assistantPrefill — it causes the model to continue from its own words
  // instead of responding to the user's latest message. Only allow prefill on
  // non-reactive triggers (heartbeat, proactive, system_event, etc.).
  const isReactiveTrigger = params.triggerType === 'user_message'
    || params.triggerType === 'direct_message'
    || !params.triggerType; // default to reactive if trigger unknown
  if (params.assistantPrefill && !isReactiveTrigger) {
    messages.push({ role: 'assistant', content: params.assistantPrefill });
  }

  return { system, messages };
}
