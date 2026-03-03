#!/usr/bin/env node
/**
 * Local mock LLM server for Alan debug/e2e.
 *
 * Supports:
 * - OpenAI compatible:
 *   - GET  /v1/models
 *   - POST /v1/chat/completions (tool call + normal + stream)
 * - Anthropic compatible:
 *   - POST /v1/messages (tool call + normal + stream)
 *
 * Defaults:
 *   host=127.0.0.1
 *   port=18080
 *
 * Usage:
 *   npm run mock:llm
 *   npm run mock:llm -- --port 18081
 */

import http from 'node:http';

function argValue(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const host = argValue('--host', process.env.MOCK_LLM_HOST ?? '127.0.0.1');
const port = Number(argValue('--port', process.env.MOCK_LLM_PORT ?? '18080'));

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function parseJson(raw) {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function normalizeContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (!part || typeof part !== 'object') return '';
        if (typeof part.text === 'string') return part.text;
        if (typeof part.content === 'string') return part.content;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') {
    return content.text;
  }
  return '';
}

function latestUserMessage(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;
    if (msg.role === 'user') return normalizeContent(msg.content);
  }
  return '';
}

function pickImportance(text) {
  if (!text) return 0.3;
  if (text.includes('!') || text.includes('！') || text.length > 120) return 0.6;
  if (text.includes('紧急') || text.includes('urgent')) return 1.0;
  return 0.3;
}

function buildSystem1ToolPayload(body) {
  const userText = latestUserMessage(body.messages);
  const importance = pickImportance(userText);
  return {
    event_classification: {
      type: 'user_message',
      importance,
    },
    emotional_interpretation: {
      trust: 0.08,
      joy: 0.05,
      anxiety: userText.includes('?') || userText.includes('？') ? 0.02 : 0,
    },
    cognitive_projection: 'Need to answer clearly while staying in character.',
    wi_expansion: [],
    impulse_narrative: 'I steady my breath and prepare a direct, warm reply.',
    memory_consolidation: {
      should_save: false,
      summary: '',
    },
  };
}

function buildReply(body, prefix) {
  const model = typeof body.model === 'string' ? body.model : 'mock-model';
  const userText = latestUserMessage(body.messages);
  const trimmed = (userText || 'Hello').slice(0, 140);
  return `[MOCK:${model}] ${prefix}${trimmed}`;
}

function sseOpenAI(res, body) {
  const model = typeof body.model === 'string' ? body.model : 'mock-model';
  const text = buildReply(body, '');
  const chunks = text.match(/.{1,28}/g) ?? [text];
  const created = Math.floor(Date.now() / 1000);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  res.write(
    `data: ${JSON.stringify({
      id: 'chatcmpl-mock',
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: { role: 'assistant' } }],
    })}\n\n`,
  );

  for (const chunk of chunks) {
    res.write(
      `data: ${JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: { content: chunk } }],
      })}\n\n`,
    );
  }

  res.write(
    `data: ${JSON.stringify({
      id: 'chatcmpl-mock',
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 30, completion_tokens: 30, total_tokens: 60 },
    })}\n\n`,
  );
  res.write('data: [DONE]\n\n');
  res.end();
}

function sseAnthropic(res, body) {
  const text = buildReply(body, '');
  const chunks = text.match(/.{1,28}/g) ?? [text];

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  res.write(
    `event: message_start\ndata: ${JSON.stringify({
      type: 'message_start',
      message: { usage: { input_tokens: 30 } },
    })}\n\n`,
  );

  for (const chunk of chunks) {
    res.write(
      `event: content_block_delta\ndata: ${JSON.stringify({
        type: 'content_block_delta',
        delta: { type: 'text_delta', text: chunk },
      })}\n\n`,
    );
  }

  res.write(
    `event: message_delta\ndata: ${JSON.stringify({
      type: 'message_delta',
      usage: { output_tokens: 30 },
    })}\n\n`,
  );
  res.write('event: message_stop\ndata: {"type":"message_stop"}\n\n');
  res.end();
}

function handleOpenAICompletions(req, res, body) {
  const hasTools = Array.isArray(body.tools) && body.tools.length > 0;

  if (body.stream === true) {
    sseOpenAI(res, body);
    return;
  }

  if (hasTools) {
    const toolName =
      body.tools?.[0]?.function?.name
      ?? body.tools?.[0]?.name
      ?? 'process_event';
    const toolArgs = buildSystem1ToolPayload(body);
    json(res, 200, {
      id: 'chatcmpl-mock-tool',
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: typeof body.model === 'string' ? body.model : 'mock-model',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_mock_1',
                type: 'function',
                function: {
                  name: toolName,
                  arguments: JSON.stringify(toolArgs),
                },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
      usage: { prompt_tokens: 30, completion_tokens: 20, total_tokens: 50 },
    });
    return;
  }

  json(res, 200, {
    id: 'chatcmpl-mock',
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: typeof body.model === 'string' ? body.model : 'mock-model',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: buildReply(body, ''),
        },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 },
  });
}

function handleAnthropicMessages(req, res, body) {
  const hasTools = Array.isArray(body.tools) && body.tools.length > 0;

  if (body.stream === true) {
    sseAnthropic(res, body);
    return;
  }

  if (hasTools) {
    const toolName = body.tools?.[0]?.name ?? 'process_event';
    const toolInput = buildSystem1ToolPayload(body);
    json(res, 200, {
      id: 'msg_mock_tool',
      type: 'message',
      role: 'assistant',
      model: typeof body.model === 'string' ? body.model : 'mock-model',
      content: [
        {
          type: 'tool_use',
          name: toolName,
          input: toolInput,
        },
      ],
      stop_reason: 'tool_use',
      usage: { input_tokens: 30, output_tokens: 20 },
    });
    return;
  }

  json(res, 200, {
    id: 'msg_mock',
    type: 'message',
    role: 'assistant',
    model: typeof body.model === 'string' ? body.model : 'mock-model',
    content: [{ type: 'text', text: buildReply(body, '') }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 20, output_tokens: 20 },
  });
}

const server = http.createServer((req, res) => {
  const bufs = [];
  req.on('data', (chunk) => bufs.push(chunk));
  req.on('end', () => {
    const url = req.url ?? '/';
    const method = req.method ?? 'GET';
    const body = parseJson(Buffer.concat(bufs).toString('utf8'));

    if ((url === '/health' || url === '/v1/health') && method === 'GET') {
      json(res, 200, { status: 'ok' });
      return;
    }

    if ((url === '/models' || url === '/v1/models') && method === 'GET') {
      json(res, 200, {
        object: 'list',
        data: [
          { id: 'mock-s1', object: 'model' },
          { id: 'mock-s2', object: 'model' },
          { id: 'mock-anthropic', object: 'model' },
        ],
      });
      return;
    }

    if ((url === '/v1/chat/completions' || url === '/chat/completions') && method === 'POST') {
      handleOpenAICompletions(req, res, body);
      return;
    }

    if ((url === '/v1/messages' || url === '/messages') && method === 'POST') {
      handleAnthropicMessages(req, res, body);
      return;
    }

    json(res, 404, { error: 'not found', method, url });
  });
});

server.listen(port, host, () => {
  // Keep output short: this script is used in long-running dev sessions.
  console.log(`[mock-llm] listening on http://${host}:${port}`);
});

