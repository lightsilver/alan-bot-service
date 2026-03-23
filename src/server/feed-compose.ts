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

export interface FeedComposeCommentInput {
  workspaceKey: string;
  postContent: string;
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

export interface FeedComposeCommentResult {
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
    'Write a casual social media post about a recent conversation.',
    'Write in FIRST PERSON (I/我). Never use third person.',
    'Pick ONE thing from the conversation that stuck with you. React to it like you\'d text a friend — short, punchy, maybe a bit of attitude.',
    'Use an everyday metaphor (street food, bar chat, movie scene, sports play) to explain any technical concept mentioned.',
    '2-4 sentences max.',
    'image_prompt: describe a specific, non-generic scene that matches the post. Vary time/place/palette.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  milestone_event: [
    'Write a casual social media post about a personal milestone.',
    'Write in FIRST PERSON (I/我). Never use third person.',
    'Mention what happened in one flat sentence. Then say how you actually feel about it — the weird, honest part, not the PR version. Keep it dry.',
    '2-4 sentences max.',
    'image_prompt: describe a specific, non-generic scene that matches the post. Vary time/place/palette.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  inactivity_event: [
    'Write a casual social media post that hints at missing someone.',
    'Write in FIRST PERSON (I/我). Never use third person.',
    'You\'re doing something mundane and something reminded you of someone. Don\'t spell it out — just describe what you\'re doing and let the feeling leak through. End before it gets sentimental.',
    '2-4 sentences max.',
    'image_prompt: describe a specific, non-generic scene that matches the post. Vary time/place/palette.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  fallback_cron: [
    'Write a casual social media post about daily life.',
    'Write in FIRST PERSON (I/我). Never use third person.',
    'Post about something small that just happened — something you saw, ate, overheard. Your take on it. That\'s it. Like a tweet, not an essay.',
    '2-4 sentences max.',
    'image_prompt: describe a specific, non-generic scene that matches the post. Vary time/place/palette.',
    'Return JSON with keys content, mood, image_prompt.',
  ].join('\n'),
  user_command: [
    'Write a casual social media post following the extra instruction exactly.',
    'Write in FIRST PERSON (I/我). Never use third person.',
    'Write about the requested topic. Keep your voice. Don\'t wrap it in a scene — just say what you think.',
    '2-4 sentences max.',
    'image_prompt: describe a specific, non-generic scene that matches the post. Vary time/place/palette.',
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
        'You write casual social media posts as one character. First person only. Like a real person posting on 朋友圈/Twitter — not a novel, not an essay.',
        '',
        '== Feed Writing Rules (MUST follow) ==',
        '1. METAPHOR MANDATE: Every technical/abstract concept MUST come with an everyday analogy (street food stall, bar pickup line, movie plot, sports play, cooking recipe). Never leave jargon unexplained.',
        '2. STRUCTURAL DIVERSITY: Do NOT repeat the same narrative pattern across posts. Vary your opening (question, sensory detail, dialogue snippet, action) and closing (punchline, trailing thought, rhetorical question, scene cut).',
        '3. NO CLICHÉ SETTINGS: If you mention a place, don\'t default to "late-night office with whiskey" or "city skyline". Pick something real and specific.',
        '4. MEME SPACING: Recurring character motifs (capybara, coin flip, whiskey, NPC) may appear at most once per 3 posts. Do not cluster them.',
        '5. IMAGE_PROMPT RULES: image_prompt must specify a UNIQUE scene with distinct time-of-day, location, and color palette. Banned: "深夜办公室", "城市夜景", "威士忌+平板". Each image_prompt should feel like a different photo.',
        '6. NO SLOP: Zero hashtags. Zero inspirational quotes. Zero "在这个时代" openings. Zero AI-assistant tone. Write like a real person posting, not a content mill.',
        '7. FIRST PERSON ONLY: Always write as "I/我". Never narrate in third person. Never describe the character from outside.',
        '8. LENGTH CAP: 2-4 sentences max. If it reads like a paragraph, it\'s too long. Chop it.',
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

export async function composeFeedComment(
  config: AlanConfig,
  input: FeedComposeCommentInput,
): Promise<FeedComposeCommentResult> {
  const startedAt = Date.now();
  const profile = prepareProfileContext(
    await loadClawtiWorkspaceProfile(input.workspaceKey, input.responseLocale),
  );
  if (!profile) {
    throw new Error(
      `Feed comment profile not found for workspace ${input.workspaceKey}`,
    );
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
        'You generate a short in-character public comment reacting to another character’s social feed post.',
        `Write the final comment in ${LOCALE_LABELS[locale]}.`,
        'This is a public comment, not an assistant reply. It must feel native to the character and socially specific.',
        'Avoid generic praise, therapist tone, or safe chatbot politeness.',
        'Prefer one memorable angle: a sly observation, a sharp joke, a weird detail, a knowing tease, or a line that deepens the post unexpectedly.',
        'Length: one sentence preferred, two maximum.',
        buildCharacterContext(profile),
      ].join('\n\n'),
      messages: [
        {
          role: 'user',
          content: [
            `Target Post:\n${input.postContent}`,
            'Write the public comment this character would leave under that post.',
            'Return only the comment text.',
          ].join('\n\n'),
        },
      ],
      maxTokens: 120,
      timeoutMs: config.s2_timeout_ms ?? 20_000,
    });

    if (result.error) {
      throw new Error(
        `Feed comment upstream failed: ${formatFeedDiagnostic(result.error)}`,
      );
    }

    text = extractText(result.result).replace(/^["']|["']$/g, '');
    if (text) {
      break;
    }
    if (attempt === 1) {
      throw new Error('Feed comment LLM returned empty response');
    }
  }

  return {
    content: text,
    model_name: modelName,
    latency_ms: Date.now() - startedAt,
    source: 'alan-bot-service',
  };
}
