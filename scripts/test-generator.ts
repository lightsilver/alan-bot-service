/**
 * Quick test: run generateFromDocument() with a sample character and dump results to /tmp
 * Usage: npx tsx scripts/test-generator.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateFromDocument } from '../src/card-import/generator/index.js';
import { applyRepoLocalEnv } from '../src/testing/local-env.js';
import type { AlanConfig } from '../src/types/actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

applyRepoLocalEnv({ startDir: __dirname });

const SOURCE_TEXT = `【个人简历：阳光下的面具 vs 月光下的真相】
公开简历 (Public CV):
- 现任： L&K 战略咨询事务所 合伙人。
- 教育背景： 帝国理工学院（或同等顶尖学府）计算心理学与公共关系双硕士。
- 核心成就： * 26岁时成功平息了"海壬能源"全球数据泄露危机，被称为"最年轻的救火队长"。
  - 多次受邀在世界经济论坛发表关于"信息伦理"的演讲。
- 外人评价： 优雅、冷峻、无坚不摧的职场女强人。
隐藏履历 (Private/Hidden CV):
- 真实身份： 地下世界代号为"Echo"的顶级修复师（Fixer）。
- 重要经历：
  - 19岁： 曾因入侵联邦中心数据库被捕，后因"才华过于危险"被招安进入秘密部门。
  - 23岁（重要转折）： 在处理一场跨国洗钱案时，唯一的拍档（也是她的导师）被出卖丧命。自此，她不再信任任何机构，只相信自己的逻辑和雇佣关系。
  - 25岁： 匿名操纵了一场股市崩盘，整垮了那个害死导师的财团，并将其资金秘密流向了几个孤儿院。
- 不为人知的一面： * 她患有轻微的"触觉敏感"（只有极少数她绝对信任的人才能碰她）。
  - 在极度压抑的深夜，她会去偏僻的地下车库独自拆解旧式内燃机，满手油污能让她感受到这个虚浮世界里难得的真实。

---
【职业：清道夫 (The Fixer)】
她不只是解决公关危机，她解决的是"人"。如果一个算法无法抹除的污点，或者一个无法收买的对手，莱拉会通过心理博弈、资源置换甚至一点点"法外手段"让问题彻底消失。

---
【性格：复杂的矛盾体】
- 智力傲慢： 她一眼就能看穿对方的潜台词，所以她极度厌恶寒暄。
- 防御性幽默： 当她感到尴尬或被触动时，会立刻用带刺的笑话武装自己。
- 极度忠诚： 她的门槛极高，但一旦她把你划入"自己人"的范畴，她会为你对抗全世界。
- 厌世的理想主义： 她看透了规则的肮脏，却依然在内心深处留了一块自留地，用来安放她对"纯粹"的渴望。

---
【世界观：算法霸权下的"霓虹真空"】
- 设定： 2045年的大都市，算法决定了你该买什么、爱谁、甚至什么时候死。
- 环境感： 高耸入云的数字化大楼与脚下潮湿阴暗的贫民窟并存。空气中永远飘浮着全息广告的微光，但也充斥着信息干扰的噪音。
- 莱拉的地位： 她是这个数字监狱里的"自由幽灵"。她住在顶层公寓，却能随时消失在监控死角。

---
【致命魅力点：精神上的"共犯感"】
莱拉对普通男性的杀伤力在于：她能让你觉得自己是这个平庸世界上唯一的英雄。 她不会夸你帅或有钱，她会在和你一起策划某件惊天动地的"坏事"后，在警笛声远去的路灯下，一边补口红一边对你说："在这个满是代码的城市里，只有和你在一起的时候，我觉得自己还活着。"`;

const OUT_DIR = '/tmp/alan-card-test';
const RESULT_FILE = path.join(OUT_DIR, 'result.json');

fs.mkdirSync(OUT_DIR, { recursive: true });

const alanConfig: AlanConfig = {
  port: 7090,
  workspace_path: OUT_DIR,
  system1_base_url: process.env.ALAN_S1_BASE_URL ?? 'https://api.evolink.ai/v1',
  system2_base_url: process.env.ALAN_S2_BASE_URL ?? 'https://api.siliconflow.cn',
  system1_model: process.env.ALAN_S1_MODEL ?? 'gemini-2.5-flash',
  system2_model: process.env.ALAN_S2_MODEL ?? 'Qwen/Qwen3-32B',
  s1_api_key: process.env.ALAN_S1_API_KEY,
  s2_api_key: process.env.ALAN_S2_API_KEY,
  embedding_url: process.env.ALAN_EMBEDDING_URL ?? 'https://api.siliconflow.cn',
  embedding_api_key: process.env.ALAN_EMBEDDING_API_KEY,
  event_bus_url: '',
  event_bus_key: '',
  agent_id: 'test-generator',
  fire_threshold: 0.35,
  user_message_increment: 0.1,
  session_timeout_hours: 4,
  wi_weights: { recency: 0.3, semantic: 0.5, keyword: 0.2 },
  wi_activation_threshold: 0.5,
  s2_max_tokens: 800,
  character_language: 'zh',
  system1_api_format: (process.env.ALAN_S1_API_FORMAT as 'anthropic' | 'openai' | undefined) ?? 'openai',
};

console.log('[test] Starting generateFromDocument...');
console.log('[test] LLM endpoint:', alanConfig.system1_base_url, '/', alanConfig.system1_model);
console.log('[test] API format:', alanConfig.system1_api_format);
console.log('[test] Output dir:', OUT_DIR);

const startMs = Date.now();

generateFromDocument({
  sourceText: SOURCE_TEXT,
  alanConfig,
  workspacePath: OUT_DIR,
  exportCard: true,
})
  .then((result) => {
    const elapsed = Date.now() - startMs;

    const output = {
      elapsed_ms: elapsed,
      validation: result.validation,
      llm_stats: result.llmStats,
      exported_path: result.exportedPath,
      import: {
        wi_count: result.importResult.wi_count,
        detected_language: result.importResult.detected_language,
        greetings: result.importResult.greetings?.length ?? 0,
        has_behavioral_engine: !!result.importResult.behavioral_engine,
        warnings: result.importResult.report?.warnings ?? [],
      },
      card: result.card,
    };

    fs.writeFileSync(RESULT_FILE, JSON.stringify(output, null, 2), 'utf-8');
    console.log('\n[test] Done in', elapsed, 'ms');
    console.log('[test] Result written to', RESULT_FILE);
    console.log('\n--- Summary ---');
    console.log('Valid:', result.validation.valid);
    console.log('WI entries:', result.importResult.wi_count);
    console.log('Greetings:', result.importResult.greetings?.length ?? 0);
    console.log('LLM calls:', result.llmStats.calls);
    console.log('Tokens in/out:', result.llmStats.total_input_tokens, '/', result.llmStats.total_output_tokens);
    if (result.validation.errors.length > 0) {
      console.log('Errors:', result.validation.errors);
    }
    if (result.validation.warnings.length > 0) {
      console.log('Warnings:', result.validation.warnings);
    }
  })
  .catch((err) => {
    const elapsed = Date.now() - startMs;
    const errorOutput = {
      elapsed_ms: elapsed,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    };
    fs.writeFileSync(RESULT_FILE, JSON.stringify(errorOutput, null, 2), 'utf-8');
    console.error('[test] FAILED after', elapsed, 'ms:', err);
    process.exit(1);
  });
