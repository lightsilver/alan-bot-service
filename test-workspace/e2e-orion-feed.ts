/**
 * E2E Feed / 朋友圈 test for 陆曜 (Orion)
 *
 * Tests composeFeedPost() with 5 trigger sources and composeFeedReply() with 2 comments.
 * Mocks loadClawtiWorkspaceProfile via ESM loader hook to use local workspace files.
 *
 * Usage: npx tsx test-workspace/e2e-orion-feed.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

// ── Workspace path ───────────────────────────────────────────────────────
const TENANT_WS = path.join(
  PROJECT_ROOT,
  'test-workspace/data/e2e-orion-v2/tenants/default',
);

// ── LLM env (S2 fallback for replies) ────────────────────────────────────
process.env.ALAN_S2_BASE_URL = 'https://api.siliconflow.cn/v1';
process.env.ALAN_S2_MODEL = 'Qwen/Qwen3.5-397B-A17B';
process.env.ALAN_S2_API_KEY = 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw';
process.env.ALAN_S2_API_FORMAT = 'openai';

// ── Feed compose: EvoLink GPT (faster, more capable) ────────────────────
process.env.ALAN_FEED_COMPOSE_BASE_URL = 'https://api.evolink.ai/v1';
process.env.ALAN_FEED_COMPOSE_MODEL = 'gpt-5.4';
process.env.ALAN_FEED_COMPOSE_API_KEY = 'sk-3gHOPANxCKbSDcJPj0g7RUKbdb7aRwOuMWuXRwhwVcNd3XXr';
process.env.ALAN_FEED_COMPOSE_API_FORMAT = 'openai';

// ── Build mock profile and pass to loader via data channel ───────────────
const mockProfile = {
  identity: fs.readFileSync(path.join(TENANT_WS, 'IDENTITY.md'), 'utf-8'),
  soul: fs.readFileSync(path.join(TENANT_WS, 'SOUL.md'), 'utf-8'),
  cardData: JSON.parse(
    fs.readFileSync(path.join(TENANT_WS, 'internal/card-data.json'), 'utf-8'),
  ),
  localeUsed: 'zh',
  sourceLocale: 'zh',
  preset: {},
  agentMetadata: {},
};

register('./_feed-mock-loader.mjs', import.meta.url, {
  data: { mockProfileJson: JSON.stringify(mockProfile) },
});

// ── Now import the real module (PG calls will be intercepted) ────────────
const { composeFeedPost, composeFeedReply } = await import(
  '../src/server/feed-compose.js'
);
import type {
  FeedComposePostInput,
  FeedComposeReplyInput,
  FeedComposePostResult,
  FeedComposeReplyResult,
  FeedTriggerSource,
} from '../src/server/feed-compose.js';
import type { AlanConfig } from '../src/types/actions.js';

// ── Card data for display ────────────────────────────────────────────────
const cardData = mockProfile.cardData;

// ── Minimal AlanConfig ───────────────────────────────────────────────────
const config: Partial<AlanConfig> = {
  system2_base_url: process.env.ALAN_S2_BASE_URL!,
  system2_model: process.env.ALAN_S2_MODEL!,
  s2_api_key: process.env.ALAN_S2_API_KEY!,
  system2_api_format: process.env.ALAN_S2_API_FORMAT as 'openai',
  s2_timeout_ms: 120_000,
};

// ── 5 Feed post test cases ───────────────────────────────────────────────
const postCases: { triggerSource: FeedTriggerSource; extraContext?: string; label: string }[] = [
  {
    triggerSource: 'chat_event',
    extraContext: '刚跟一个想创业的年轻人聊了两小时',
    label: 'chat_event — 创业聊天',
  },
  {
    triggerSource: 'milestone_event',
    extraContext: '今天的推演模型准确率突破了97.3%',
    label: 'milestone_event — 模型突破',
  },
  {
    triggerSource: 'inactivity_event',
    label: 'inactivity_event — 想念',
  },
  {
    triggerSource: 'fallback_cron',
    label: 'fallback_cron — 日常',
  },
  {
    triggerSource: 'user_command',
    extraContext: '发一条关于深夜独自推演时的感悟',
    label: 'user_command — 深夜推演',
  },
];

// ── 2 Reply test cases ───────────────────────────────────────────────────
const replyCases = [
  { postIndex: 0, comment: '又在装酷了吧哈哈', label: 'reply to chat_event' },
  { postIndex: 2, comment: '你是不是在想我？', label: 'reply to inactivity_event' },
];

// ── Result types ─────────────────────────────────────────────────────────
interface FeedResults {
  meta: {
    character: string;
    model: string;
    timestamp: string;
    workspace: string;
  };
  posts: (FeedComposePostResult & { triggerSource: string; label: string })[];
  replies: (FeedComposeReplyResult & {
    postIndex: number;
    comment: string;
    label: string;
  })[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Main ─────────────────────────────────────────────────────────────────
async function main() {
  console.log('╔══════════════════════════════════════════════╗');
  console.log('║  陆曜 Feed / 朋友圈 E2E Test                ║');
  console.log('╚══════════════════════════════════════════════╝');
  console.log(`Compose Model: ${process.env.ALAN_FEED_COMPOSE_MODEL ?? config.system2_model}`);
  console.log(`Reply Model:   ${config.system2_model}`);
  console.log(`Character: ${cardData.character_name}`);
  console.log();

  const results: FeedResults = {
    meta: {
      character: cardData.character_name ?? 'Unknown',
      model: process.env.ALAN_FEED_COMPOSE_MODEL ?? config.system2_model!,
      timestamp: new Date().toISOString(),
      workspace: TENANT_WS,
    },
    posts: [],
    replies: [],
  };

  // ── Posts (with retry + cooldown for rate-limited APIs) ────────────────
  for (let i = 0; i < postCases.length; i++) {
    const c = postCases[i];
    if (i > 0) {
      console.log('  (cooling down 5s...)');
      await sleep(5000);
    }
    console.log(`▸ [${i + 1}/${postCases.length}] Composing post: ${c.label} ...`);
    const input: FeedComposePostInput = {
      workspaceKey: 'e2e-orion-local',
      triggerSource: c.triggerSource,
      extraContext: c.extraContext,
      responseLocale: 'zh',
    };

    let succeeded = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const t0 = Date.now();
      try {
        const result = await composeFeedPost(config as AlanConfig, input);
        const preview = result.content.length > 60
          ? result.content.slice(0, 60) + '…'
          : result.content;
        console.log(`  ✓ ${result.latency_ms}ms — ${preview}`);
        results.posts.push({
          ...result,
          triggerSource: c.triggerSource,
          label: c.label,
        });
        succeeded = true;
        break;
      } catch (err: any) {
        if (attempt === 0 && err.message.includes('aborted')) {
          console.log(`  ⟳ Timeout, retrying after 10s...`);
          await sleep(10_000);
          continue;
        }
        console.error(`  ✗ FAILED: ${err.message}`);
        results.posts.push({
          content: `[ERROR] ${err.message}`,
          post_type: 'spontaneous',
          cta_enabled: false,
          mood: null,
          image_prompt: null,
          model_name: config.system2_model!,
          latency_ms: Date.now() - t0,
          source: 'alan-bot-service',
          triggerSource: c.triggerSource,
          label: c.label,
        });
      }
    }
  }

  // ── Replies (with retry + cooldown) ─────────────────────────────────
  console.log();
  for (let i = 0; i < replyCases.length; i++) {
    const r = replyCases[i];
    if (i > 0) await sleep(5000);
    const post = results.posts[r.postIndex];
    if (!post || post.content.startsWith('[ERROR]')) {
      console.log(`▸ Skipping reply "${r.label}" — source post failed`);
      continue;
    }
    console.log(`▸ Composing reply: ${r.label} ...`);
    console.log(`  Post: "${post.content.slice(0, 40)}…"`);
    console.log(`  Comment: "${r.comment}"`);
    const input: FeedComposeReplyInput = {
      workspaceKey: 'e2e-orion-local',
      postContent: post.content,
      commentContent: r.comment,
      responseLocale: 'zh',
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      const t0 = Date.now();
      try {
        const result = await composeFeedReply(config as AlanConfig, input);
        const preview = result.content.length > 60
          ? result.content.slice(0, 60) + '…'
          : result.content;
        console.log(`  ✓ ${result.latency_ms}ms — ${preview}`);
        results.replies.push({
          ...result,
          postIndex: r.postIndex,
          comment: r.comment,
          label: r.label,
        });
        break;
      } catch (err: any) {
        if (attempt === 0 && err.message.includes('aborted')) {
          console.log(`  ⟳ Timeout, retrying after 10s...`);
          await sleep(10_000);
          continue;
        }
        console.error(`  ✗ FAILED: ${err.message}`);
        results.replies.push({
          content: `[ERROR] ${err.message}`,
          model_name: config.system2_model!,
          latency_ms: Date.now() - t0,
          source: 'alan-bot-service',
          postIndex: r.postIndex,
          comment: r.comment,
          label: r.label,
        });
      }
    }
  }

  // ── Save results ──────────────────────────────────────────────────────
  const outDir = '/mnt/nas/vault/tasks/active/orion-e2e-v2/results';
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'feed-results.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf-8');

  console.log();
  console.log('════════════════════════════════════════════════');
  const okPosts = results.posts.filter(p => !p.content.startsWith('[ERROR]')).length;
  const okReplies = results.replies.filter(r => !r.content.startsWith('[ERROR]')).length;
  console.log(`Posts:   ${results.posts.length} (${okPosts} ok)`);
  console.log(`Replies: ${results.replies.length} (${okReplies} ok)`);
  console.log(`Saved:   ${outPath}`);
  console.log('════════════════════════════════════════════════');
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
