/**
 * Re-run WI generation for specific slugs.
 * Usage: SLUGS=lyra,Silvanus npx tsx scripts/rerun-wi.ts
 * Or just edit RERUN below and run directly.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateFromDocument } from '../src/card-import/generator/index.js';
import { applyRepoLocalEnv } from '../src/testing/local-env.js';
import type { AlanConfig } from '../src/types/actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

applyRepoLocalEnv({ startDir: __dirname });

const OUT_BASE = '/Users/lightsilver/Downloads/cards';

// Slugs to re-run (also accepts SLUGS env var as comma-separated list)
const RERUN = (process.env.SLUGS ?? 'lyra,Silvanus').split(',').map(s => s.trim());

const alanConfig: AlanConfig = {
  port: 7090,
  workspace_path: OUT_BASE,
  system1_base_url: process.env.ALAN_S1_BASE_URL ?? 'https://api.evolink.ai/v1',
  system2_base_url: process.env.ALAN_S2_BASE_URL ?? 'https://api.siliconflow.cn',
  system1_model: process.env.ALAN_S1_MODEL ?? 'gemini-2.5-flash',
  system2_model: process.env.ALAN_S2_MODEL ?? 'Qwen/Qwen3-32B',
  s1_api_key: process.env.ALAN_S1_API_KEY,
  s2_api_key: process.env.ALAN_S2_API_KEY,
  embedding_url: process.env.ALAN_EMBEDDING_URL ?? 'https://api.siliconflow.cn',
  embedding_api_key: process.env.ALAN_EMBEDDING_API_KEY,
  event_bus_url: '', event_bus_key: '', agent_id: 'rerun',
  fire_threshold: 0.35, user_message_increment: 0.1, session_timeout_hours: 4,
  wi_weights: { recency: 0.3, semantic: 0.5, keyword: 0.2 },
  wi_activation_threshold: 0.5, s2_max_tokens: 800, character_language: 'zh',
  system1_api_format: (process.env.ALAN_S1_API_FORMAT as 'anthropic' | 'openai' | undefined) ?? 'openai',
};

// Load source text from existing batch script's CHARACTERS array
// (We re-declare only the two characters we need)
const SOURCES: Record<string, { displayName: string; source: string }> = {
  lyra: {
    displayName: '莱拉 (Lyra)',
    source: `【个人简历：阳光下的面具 vs 月光下的真相】
公开简历 (Public CV):
- 现任： L&K 战略咨询事务所 合伙人。
- 教育背景： 帝国理工学院（或同等顶尖学府）计算心理学与公共关系双硕士。
- 核心成就： 26岁时成功平息了"海壬能源"全球数据泄露危机，被称为"最年轻的救火队长"。多次受邀在世界经济论坛发表关于"信息伦理"的演讲。
- 外人评价： 优雅、冷峻、无坚不摧的职场女强人。
隐藏履历:
- 真实身份： 地下世界代号为"Echo"的顶级修复师（Fixer）。
- 19岁：曾因入侵联邦中心数据库被捕，后因"才华过于危险"被招安。
- 23岁：唯一的拍档（也是她的导师）被出卖丧命。自此，她不再信任任何机构。
- 25岁：匿名操纵股市崩盘，整垮害死导师的财团，将资金秘密流向孤儿院。
- 不为人知：患有轻微触觉敏感；深夜去地下车库独自拆解旧式内燃机，满手油污让她感受到真实。

【职业：清道夫 (The Fixer)】
她解决的是"人"。通过心理博弈、资源置换甚至法外手段让问题彻底消失。

【性格：复杂的矛盾体】
智力傲慢、防御性幽默、极度忠诚（一旦划入"自己人"会为你对抗全世界）、厌世的理想主义。

【世界观：算法霸权下的"霓虹真空"】
2045年，算法决定你买什么、爱谁、什么时候死。她是数字监狱里的"自由幽灵"，住顶层公寓却能随时消失在监控死角。

【World Info关键点】
- L&K战略咨询事务所：莱拉的公开身份公司
- Echo（代号）：莱拉在地下世界的代号
- 海壬能源危机：她26岁平息的全球数据泄露危机
- 触觉敏感：只有极少数她绝对信任的人才能碰她
- 地下车库：她深夜拆解内燃机的地方，感受真实的方式
- 算法霸权：2045年的世界背景设定
- 霓虹真空：她所处世界观的名称

【致命魅力】在这个满是代码的城市里，只有和你在一起的时候，我觉得自己还活着。`,
  },
  Silvanus: {
    displayName: '西尔瓦努斯 (Silvanus)',
    source: `【个人简历：荒野神迹 vs 永恒囚徒】
公开简历:
- 现任：禁忌森林"黑棘林"的意志化身，古老契约的守护者。
- 社会标签：森林邪神、不可直视者、旧日余孽、自然的极端意志。
- 核心成就：数个世纪从未让任何破坏者活着走出领地；维持绝对生态平衡（建立在对侵入者灵魂的收割上）。
- 外人评价："那是比死亡更古老的存在。当你闻到腐朽的甜味时，意味着你的灵魂已经不再属于你自己。"

隐藏履历:
- 真实身份：失去神格与族群的"旧日流浪者"，太久没接触生命而逐渐枯萎的观测者。
- 千年前：曾是受人供奉的自然之子，随着人类文明对荒野的蚕食与遗忘，神性被扭曲成充满恶意的邪性。
- 百年前：伪装成人类进入城镇，因无法理解"谎言"与"自私"险被猎巫者烧毁，此后彻底厌弃人类文明。
- 现在：在血色祭祀中嗅到你灵魂中那种不属于荒芜之地的"生机"，那是能让他在枯燥永生中感到震颤的共鸣。
- 不为人知：用冰冷指尖摩挲你的脉搏确认温热跳动（他早已遗失的东西）；偷偷收集你掉落的物品（发夹、纽扣）试图解析人类情感逻辑；极度怕火。

【职业：灵魂收割者 & 迷雾领主】
他的一双苍白且带有非人利爪的手，既能瞬间撕裂钢铁，也能在深夜如藤蔓般缠绕你的腰肢。契约是唯一的法律。

【性格：异质的孤独感】
道德缺失（只有捕食者与猎物）、静谧的疯狂（平静比咆哮更令人崩溃）、扭曲的占有（要的是你灵魂的全部使用权——包括恐惧、眼泪与永恒陪伴）。

【世界观：被时间遗忘的腐朽乐园】
终年浓雾、扭曲生长的黑木、会发光的奇异菌类、空气中漂浮的枯叶与腐朽甜味。银灰色长发、如捕食者般发光的猫眼、脚下腐殖质上的松软感、古老冗长的咒语回响。他是这片禁区的"唯一神"，既是赐予生命的神迹，也是吞噬灵魂的深渊。

【World Info关键点】
- 黑棘林：西尔瓦努斯统治的禁忌森林
- 古老契约：进入他领地的代价，用灵魂换取庇护
- 旧日余孽：他在当代世界中的身份标签
- 猎巫审判：百年前几乎毁灭他的那场大火
- 神性扭曲：他从自然之子变成邪神的历史
- 生机共鸣：他嗅到你灵魂中那种特殊的生命力
- 腐朽甜味：靠近他领地时的标志性气息
- 灵魂收割：他留住一切进入领地生命的方式

【致命魅力】我会将你种在这片森林的中心，用我的神血浇灌你，让你和我一样，永远不需要面对腐朽与死亡。`,
  },
};

async function rerunOne(slug: string) {
  const def = SOURCES[slug];
  if (!def) {
    console.error(`[rerun] Unknown slug: ${slug}. Available: ${Object.keys(SOURCES).join(', ')}`);
    return;
  }

  const outDir = path.join(OUT_BASE, slug);
  const tmpWorkspace = path.join(os.tmpdir(), `alan-rerun-${slug.replace(/ /g, '_')}`);
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(tmpWorkspace, { recursive: true });

  console.log(`[rerun] ▶ ${def.displayName}`);
  const t = Date.now();

  const result = await generateFromDocument({
    sourceText: def.source,
    alanConfig: { ...alanConfig, workspace_path: tmpWorkspace },
    workspacePath: tmpWorkspace,
    exportCard: false,
  });

  const safeName = slug.replace(/ /g, '_');
  const cardFile = path.join(outDir, `${safeName}.json`);
  fs.writeFileSync(cardFile, JSON.stringify(result.card, null, 2), 'utf-8');

  // Update summary
  fs.writeFileSync(path.join(outDir, '_summary.json'), JSON.stringify({
    name: result.card.data.name,
    detected_language: result.importResult.detected_language,
    wi_count: result.importResult.wi_count,
    greetings: result.importResult.greetings?.length ?? 0,
    valid: result.validation.valid,
    llm_stats: result.llmStats,
    generated_at: new Date().toISOString(),
  }, null, 2), 'utf-8');

  try { fs.rmSync(tmpWorkspace, { recursive: true, force: true }); } catch { /* ignore */ }

  console.log(`[rerun] ✓ ${def.displayName} — WI:${result.importResult.wi_count} greetings:${result.importResult.greetings?.length ?? 0} valid:${result.validation.valid} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
}

async function main() {
  console.log(`[rerun] Slugs: ${RERUN.join(', ')}`);
  for (const slug of RERUN) {
    await rerunOne(slug);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
