import { callLLM, type ApiFormat, type NonStreamingResult } from '../llm/adapter.js';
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
  chat_event:
    'Write a short in-character social feed post reflecting on a recent conversation. Keep it personal, grounded, and non-generic. Return JSON with keys content, mood, image_prompt.',
  milestone_event:
    'Write a short in-character social feed post about a meaningful personal milestone. Let it feel lived-in rather than promotional. Return JSON with keys content, mood, image_prompt.',
  inactivity_event:
    'Write a short in-character social feed post that hints at missing someone or wondering about them without sounding clingy. Return JSON with keys content, mood, image_prompt.',
  fallback_cron:
    'Write a short in-character daily-life social feed post from a believable moment, observation, or routine. Return JSON with keys content, mood, image_prompt.',
  user_command:
    'Write a short in-character social feed post following the extra instruction exactly while staying natural. Return JSON with keys content, mood, image_prompt.',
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

  const result = await callLLM({
    baseUrl: resolveFeedBaseUrl(config, 'feed_compose'),
    apiKey: resolveFeedApiKey(config, 'feed_compose'),
    model: modelName,
    format: resolveFeedApiFormat(config, 'feed_compose'),
    system: `You generate in-character social feed text for one character.\n\n${buildCharacterContext(profile)}`,
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 280,
    timeoutMs: config.s2_timeout_ms ?? 20_000,
  });
  const text = extractText(result);
  if (!text) {
    throw new Error('Feed compose LLM returned empty response');
  }

  const parsed = parsePostPayload(text, input.triggerSource);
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
  const result = await callLLM({
    baseUrl: resolveFeedBaseUrl(config, 'feed_reply'),
    apiKey: resolveFeedApiKey(config, 'feed_reply'),
    model: modelName,
    format: resolveFeedApiFormat(config, 'feed_reply'),
    system: [
      `You generate a short in-character reply to a social feed comment.`,
      `Write the final reply in ${LOCALE_LABELS[locale]}.`,
      'Keep it natural, specific, and non-generic. Avoid assistant-sounding filler.',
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
  const text = extractText(result).replace(/^["']|["']$/g, '');
  if (!text) {
    throw new Error('Feed reply LLM returned empty response');
  }

  return {
    content: text,
    model_name: modelName,
    latency_ms: Date.now() - startedAt,
    source: 'alan-bot-service',
  };
}
