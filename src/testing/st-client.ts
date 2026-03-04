/**
 * ST HTTP Client -- sends messages to SillyTavern's API.
 */

export interface STClientConfig {
  baseUrl: string;
  apiKey?: string;
  mode?: 'st-chat' | 'openai-chat-completions';
  endpoint?: string;
  model?: string;
  headers?: Record<string, string>;
}

export interface STResponse {
  text: string;
  latency_ms: number;
  tokens: { input: number; output: number };
}

export async function sendMessage(
  content: string,
  config: STClientConfig,
  characterName?: string,
): Promise<STResponse> {
  const start = Date.now();
  const mode = config.mode ?? 'st-chat';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...config.headers,
  };
  if (config.apiKey) {
    headers['Authorization'] = `Bearer ${config.apiKey}`;
  }

  let endpoint = config.endpoint;
  let body: Record<string, unknown>;
  if (mode === 'openai-chat-completions') {
    endpoint = endpoint ?? '/v1/chat/completions';
    body = {
      model: config.model ?? 'default',
      stream: false,
      messages: [{ role: 'user', content }],
    };
  } else {
    endpoint = endpoint ?? '/api/chats/message';
    body = {
      message: content,
    };
    if (characterName) {
      body.character_name = characterName;
    }
  }

  const response = await fetch(
    `${config.baseUrl.replace(/\/$/, '')}${endpoint}`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    },
  );

  if (!response.ok) {
    throw new Error(`ST API error: ${response.status} ${response.statusText}`);
  }

  const json = await response.json() as Record<string, unknown>;
  const reply =
    mode === 'openai-chat-completions'
      ? extractOpenAIContent(json)
      : extractSTChatReply(json);
  const latency_ms = Date.now() - start;

  return {
    text: reply,
    latency_ms,
    tokens: {
      input: Math.ceil(content.length / 4),
      output: Math.ceil(reply.length / 4),
    },
  };
}

function extractSTChatReply(json: Record<string, unknown>): string {
  return typeof json.reply === 'string' ? json.reply : '';
}

function extractOpenAIContent(json: Record<string, unknown>): string {
  const choices = json.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return '';
  }
  const first = choices[0];
  if (!first || typeof first !== 'object') {
    return '';
  }
  const msg = (first as Record<string, unknown>).message;
  if (msg && typeof msg === 'object') {
    const content = (msg as Record<string, unknown>).content;
    if (typeof content === 'string') {
      return content;
    }
    if (Array.isArray(content)) {
      return content
        .map((item) => {
          if (!item || typeof item !== 'object') return '';
          const text = (item as Record<string, unknown>).text;
          return typeof text === 'string' ? text : '';
        })
        .filter(Boolean)
        .join('\n');
    }
  }
  const text = (first as Record<string, unknown>).text;
  return typeof text === 'string' ? text : '';
}
