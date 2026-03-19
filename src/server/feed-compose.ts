import {
  callLLMDetailed,
  type ApiFormat,
  type NonStreamingDiagnostic,
  type NonStreamingResult,
} from '../llm/adapter.js';
import { loadClawtiWorkspaceProfile } from '../storage/pg/clawti-card-data-pg.js';
import type { AlanConfig } from '../types/actions.js';

export type FeedTriggerSource =
  | 'chat_event'
  | 'milestone_event'
  | 'inactivity_event'
  | 'fallback_cron'
  | 'user_command';

export type FeedPostType = 'spontaneous' | 'milestone' | 'command';

export interface FeedComposePostInput {
  workspaceKey: string;
  triggerSource: FeedTriggerSource;
  extraContext?: string;
  responseLocale?: 'zh' | 'en' | 'ja';
}

export interface FeedComposeReplyInput {
  workspaceKey: string;
  postContent: string;
  commentContent: string;
  responseLocale?: 'zh' | 'en' | 'ja';
}

export interface FeedComposePostResult {
  content: string;
  post_type: FeedPostType;
  cta_enabled: boolean;
  mood: string | null;
  image_prompt: string | null;
  model_name: string;
  latency_ms: number;
  source: 'alan-bot-service';
}

export interface FeedComposeReplyResult {
  content: string;
  model_name: string;
  latency_ms: number;
  source: 'alan-bot-service';
}

type PreparedFeedProfile = {
  name: string;
  identity: string;
  soul: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  locale: 'zh' | 'en' | 'ja';
};

const LOCALE_LABELS: Record<'zh' | 'en' | 'ja', string> = {
  zh: 'Chinese (Simplified)',
  en: 'English',
  ja: 'Japanese',
};

const TRIGGER_PROMPTS: Record<FeedTriggerSource, string> = {
  chat_event: [
    'Write a short in-character social feed post about a recent conversation.',
    'Narrative arc: Start from one concrete detail of the conversation → your emotional/intellectual reaction → a broader worldview reflection.',
    'Scene constraint: Set the scene where the conversation happened (café, rooftop, car ride, walk) — NOT an office or desk.',
    'image_prompt guidance: Depict the conversation setting with warm, lived-in details. Vary lighting and color palette.',
    'Use an everyday metaphor (street food, bar chat, movie scene, sports play) to explain any technical concept mentioned.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  milestone_event: [
    'Write a short in-character social feed post about a meaningful personal milestone.',
    'Narrative arc: State the achievement in a flat, understated way → reveal an unexpected emotion or ironic contrast → close with a philosophical aside.',
    'Scene constraint: Set it at the moment of realization (not a celebration) — a quiet corner, a transit stop, staring at a screen in an unlikely place.',
    'image_prompt guidance: Capture the quiet epiphany moment. Avoid triumphant or corporate imagery. Use muted, contemplative tones.',
    'Let it feel lived-in rather than promotional. Downplay the achievement; amplify the feeling.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  inactivity_event: [
    'Write a short in-character social feed post that hints at missing someone.',
    'Narrative arc: A sensory trigger (a sound, smell, texture, or object) → associative memory of that person → a tsundere/proud pullback at the end.',
    'Scene constraint: You are in the middle of a specific activity (cooking, walking the dog, browsing a bookstore, fixing something) — NOT sitting idle at a desk.',
    'image_prompt guidance: Show the activity and the sensory trigger object. Warm or nostalgic color palette. No office, no city skyline.',
    'Never sound clingy or sentimental. The longing should leak through the cracks, not be stated.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  fallback_cron: [
    'Write a short in-character daily-life social feed post.',
    'Narrative arc: A specific micro-event (something you saw, tasted, overheard, or bumped into) → your unique angle or hot take on it → a punchy closing line.',
    'Scene constraint: A real daily-life location (market, gym, subway, kitchen, park bench, convenience store) — NOT an office or desk.',
    'image_prompt guidance: Depict the specific scene and micro-event. Vary time of day (morning, afternoon, golden hour, rainy day). No night-office-whiskey cliché.',
    'The post should feel like a candid snapshot, not a crafted essay.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  user_command: [
    'Write a short in-character social feed post following the extra instruction exactly.',
    'Narrative arc: Ground the requested topic in a specific sensory scene → weave in your character voice → deliver the core message naturally.',
    'Scene constraint: Wrap the content in concrete sensory details (what you see, hear, smell, touch). Pick a fitting physical setting.',
    'image_prompt guidance: Match the scene to the topic. Use vivid, specific imagery rather than generic atmospheric shots.',
    'Stay natural. The instruction is what to write about, not how to write it.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
};

function getPostType(triggerSource: FeedTriggerSource): FeedPostType {
  if (triggerSource === 'milestone_event') return 'milestone';
  if (triggerSource === 'user_command') return 'command';
  return 'spontaneous';
}

function getCtaEnabled(triggerSource: FeedTriggerSource): boolean {
  return triggerSource !== 'milestone_event';
}

function normalizeLocale(value: string | undefined): 'zh' | 'en' | 'ja' {
  return value === 'zh' || value === 'ja' ? value : 'en';
}

function resolveFeedModel(
  config: AlanConfig,
  kind: 'feed_compose' | 'feed_reply',
): string {
  if (kind === 'feed_compose' && process.env.ALAN_FEED_COMPOSE_MODEL?.trim()) {
    return process.env.ALAN_FEED_COMPOSE_MODEL.trim();
  }
  if (kind === 'feed_reply' && process.env.ALAN_FEED_REPLY_MODEL?.trim()) {
    return process.env.ALAN_FEED_REPLY_MODEL.trim();
  }
  return config.system2_model;
}

function resolveFeedApiFormat(
  config: AlanConfig,
  kind: 'feed_compose' | 'feed_reply',
): ApiFormat {
  const override = kind === 'feed_compose'
    ? process.env.ALAN_FEED_COMPOSE_API_FORMAT?.trim()
    : process.env.ALAN_FEED_REPLY_API_FORMAT?.trim();
  if (override === 'anthropic' || override === 'openai') {
    return override;
  }
  return config.system2_api_format ?? 'anthropic';
}

function resolveFeedBaseUrl(
  config: AlanConfig,
  kind: 'feed_compose' | 'feed_reply',
): string {
  const override = kind === 'feed_compose'
    ? process.env.ALAN_FEED_COMPOSE_BASE_URL?.trim()
    : process.env.ALAN_FEED_REPLY_BASE_URL?.trim();
  return override || config.system2_base_url;
}

function resolveFeedApiKey(
  config: AlanConfig,
  kind: 'feed_compose' | 'feed_reply',
): string | undefined {
  const override = kind === 'feed_compose'
    ? process.env.ALAN_FEED_COMPOSE_API_KEY?.trim()
    : process.env.ALAN_FEED_REPLY_API_KEY?.trim();
  return override || config.s2_api_key;
}

function extractText(result: NonStreamingResult | null): string {
  if (!result?.content?.length) return '';
  return result.content
    .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();
}

function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

function formatFeedDiagnostic(error: NonStreamingDiagnostic): string {
  if (error.kind === 'http_error') {
    const body = error.body?.trim();
    return `HTTP ${error.status}${body ? `: ${body}` : ''}`;
  }
  return error.message;
}

function prepareProfileContext(profile: Awaited<ReturnType<typeof loadClawtiWorkspaceProfile>>): PreparedFeedProfile | null {
  if (!profile) return null;
  const locale = normalizeLocale(profile.localeUsed);
  return {
    name: profile.cardData.character_name?.trim() || 'Character',
    identity: profile.identity?.trim() || '',
    soul: profile.soul?.trim() || '',
    systemPrompt: profile.cardData.system_prompt?.trim() || '',
    postHistoryInstructions: profile.cardData.post_history_instructions?.trim() || '',
    locale,
  };
}

function buildCharacterContext(profile: PreparedFeedProfile): string {
  return [
    `Character Name: ${profile.name}`,
    profile.identity && `Identity:\n${profile.identity}`,
    profile.soul && `Soul:\n${profile.soul}`,
    profile.systemPrompt && `System Prompt:\n${profile.systemPrompt}`,
    profile.postHistoryInstructions
      && `Post History Instructions:\n${profile.postHistoryInstructions}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function parsePostPayload(
  text: string,
  triggerSource: FeedTriggerSource,
): {
  content: string;
  mood: string | null;
  image_prompt: string | null;
} {
  const fallback = text.trim().replace(/^["']|["']$/g, '');
  const jsonCandidate = extractFirstJsonObject(text);
  if (!jsonCandidate) {
    if (!fallback) {
      throw new Error('Feed compose returned empty content');
    }
    return {
      content: fallback,
      mood: null,
      image_prompt: triggerSource === 'chat_event' || triggerSource === 'inactivity_event'
        ? null
        : null,
    };
  }

  const parsed = JSON.parse(jsonCandidate) as {
    content?: unknown;
    mood?: unknown;
    image_prompt?: unknown;
    imagePrompt?: unknown;
  };
  if (typeof parsed.content !== 'string' || !parsed.content.trim()) {
    throw new Error('Feed compose returned invalid content payload');
  }

  const rawImagePrompt =
    typeof parsed.image_prompt === 'string'
      ? parsed.image_prompt
      : typeof parsed.imagePrompt === 'string'
        ? parsed.imagePrompt
        : null;

  return {
    content: parsed.content.trim().replace(/^["']|["']$/g, ''),
    mood: typeof parsed.mood === 'string' && parsed.mood.trim()
      ? parsed.mood.trim()
      : null,
    image_prompt: rawImagePrompt && rawImagePrompt.trim()
      ? rawImagePrompt.trim()
      : null,
  };
}

export async function composeFeedPost(
  config: AlanConfig,
  input: FeedComposePostInput,
): Promise<FeedComposePostResult> {
  const startedAt = Date.now();
  const profile = prepareProfileContext(
    await loadClawtiWorkspaceProfile(input.workspaceKey, input.responseLocale),
  );
  if (!profile) {
    throw new Error(`Feed compose profile not found for workspace ${input.workspaceKey}`);
  }

  const locale = input.responseLocale ?? profile.locale;
  const modelName = resolveFeedModel(config, 'feed_compose');
  const prompt = [
    TRIGGER_PROMPTS[input.triggerSource],
    `Write the final post content in ${LOCALE_LABELS[locale]}.`,
    'Stay fully in character. Avoid generic gratitude slogans, AI-assistant phrasing, hashtags, and meta-commentary.',
    input.extraContext ? `Extra Context:\n${input.extraContext}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  let parsed:
    | {
      content: string;
      mood: string | null;
      image_prompt: string | null;
    }
    | null = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await callLLMDetailed({
      baseUrl: resolveFeedBaseUrl(config, 'feed_compose'),
      apiKey: resolveFeedApiKey(config, 'feed_compose'),
      model: modelName,
      format: resolveFeedApiFormat(config, 'feed_compose'),
      system: [
        'You generate in-character social feed text for one character.',
        '',
        '== Feed Writing Rules (MUST follow) ==',
        '1. METAPHOR MANDATE: Every technical/abstract concept MUST come with an everyday analogy (street food stall, bar pickup line, movie plot, sports play, cooking recipe). Never leave jargon unexplained.',
        '2. STRUCTURAL DIVERSITY: Do NOT repeat the same narrative pattern across posts. Vary your opening (question, sensory detail, dialogue snippet, action) and closing (punchline, trailing thought, rhetorical question, scene cut).',
        '3. SCENE ROTATION: Each post MUST be set in a different physical location. Banned defaults: "late-night office", "desk with whiskey", "floor-to-ceiling windows overlooking city lights".',
        '4. MEME SPACING: Recurring character motifs (capybara, coin flip, whiskey, NPC) may appear at most once per 3 posts. Do not cluster them.',
        '5. IMAGE_PROMPT RULES: image_prompt must specify a UNIQUE scene with distinct time-of-day, location, and color palette. Banned: "深夜办公室", "城市夜景", "威士忌+平板". Each image_prompt should feel like a different photo.',
        '6. NO SLOP: Zero hashtags. Zero inspirational quotes. Zero "在这个时代" openings. Zero AI-assistant tone. Write like a real person posting, not a content mill.',
        '',
        buildCharacterContext(profile),
      ].join('\n'),
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 1024,
      timeoutMs: config.s2_timeout_ms ?? 20_000,
    });

    if (result.error) {
      throw new Error(
        `Feed compose upstream failed: ${formatFeedDiagnostic(result.error)}`,
      );
    }

    const text = extractText(result.result);
    if (!text) {
      if (attempt === 0) continue;
      throw new Error('Feed compose LLM returned empty response');
    }

    try {
      parsed = parsePostPayload(text, input.triggerSource);
      break;
    } catch (err) {
      if (attempt === 0) continue;
      throw err;
    }
  }

  if (!parsed) {
    throw new Error('Feed compose LLM returned empty response');
  }

  return {
    content: parsed.content,
    mood: parsed.mood,
    image_prompt: parsed.image_prompt,
    post_type: getPostType(input.triggerSource),
    cta_enabled: getCtaEnabled(input.triggerSource),
    model_name: modelName,
    latency_ms: Date.now() - startedAt,
    source: 'alan-bot-service',
  };
}

export async function composeFeedReply(
  config: AlanConfig,
  input: FeedComposeReplyInput,
): Promise<FeedComposeReplyResult> {
  const startedAt = Date.now();
  const profile = prepareProfileContext(
    await loadClawtiWorkspaceProfile(input.workspaceKey, input.responseLocale),
  );
  if (!profile) {
    throw new Error(`Feed reply profile not found for workspace ${input.workspaceKey}`);
  }

  const locale = input.responseLocale ?? profile.locale;
  const modelName = resolveFeedModel(config, 'feed_reply');
  let text = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await callLLMDetailed({
      baseUrl: resolveFeedBaseUrl(config, 'feed_reply'),
      apiKey: resolveFeedApiKey(config, 'feed_reply'),
      model: modelName,
      format: resolveFeedApiFormat(config, 'feed_reply'),
      system: [
        'You generate a short in-character reply to a social feed comment.',
        `Write the final reply in ${LOCALE_LABELS[locale]}.`,
        'Keep it natural, specific, and non-generic. Avoid assistant-sounding filler.',
        'Use everyday analogies (street food, bar banter, movie scenes) instead of raw jargon when explaining anything technical.',
        'Match your reply energy to the comment energy: playful comment → witty reply; serious comment → grounded reply; teasing → banter back.',
        buildCharacterContext(profile),
      ].join('\n\n'),
      messages: [
        {
          role: 'user',
          content: [
            `Original Post:\n${input.postContent}`,
            `User Comment:\n${input.commentContent}`,
            'Write a brief reply in 1-2 sentences.',
          ].join('\n\n'),
        },
      ],
      maxTokens: 140,
      timeoutMs: config.s2_timeout_ms ?? 20_000,
    });

    if (result.error) {
      throw new Error(
        `Feed reply upstream failed: ${formatFeedDiagnostic(result.error)}`,
      );
    }

    text = extractText(result.result).replace(/^["']|["']$/g, '');
    if (text) {
      break;
    }
    if (attempt === 1) {
      throw new Error('Feed reply LLM returned empty response');
    }
  }

  return {
    content: text,
    model_name: modelName,
    latency_ms: Date.now() - startedAt,
    source: 'alan-bot-service',
  };
}
