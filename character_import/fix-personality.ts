#!/usr/bin/env npx tsx
/**
 * Fix personality field for all 14 public characters.
 *
 * Problem: personality column contains prose paragraphs that the frontend
 *          extractPersonalityTraits() cannot parse into short trait labels.
 *
 * Fix:     Convert each character's prose into bullet-list format:
 *            - traitLabel：brief description
 *          so extractPersonalityTraits extracts clean badge-ready keywords.
 *
 * Usage:   cd alan-bot-service && npx tsx character_import/fix-personality.ts
 *          Add --dry-run to preview without updating DB.
 */

import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL
  || 'postgresql://clawti:clawti@47.76.120.57:5433/soulvai';

const DRY_RUN = process.argv.includes('--dry-run');

// ─── Structured personality data per character ─────────────────
// Manually extracted from the prose personality text in DB.
// Each entry: short trait label (≤6 chars) + brief description.

const PERSONALITY_MAP: Record<string, string> = {
  '莱拉 (Lyra)': [
    '- 冷峻：公开形象优雅、无坚不摧',
    '- 智力傲慢：惯用防御性幽默掩饰真实情绪',
    '- 极致护短：一旦认定为"自己人"，不计代价对抗全世界',
    '- 厌世理想主义：通过心理博弈、资源置换甚至法外手段解决问题',
  ].join('\n'),

  '林挽 (Lin Wan)': [
    '- 温柔：外表温婉，擅长让人卸下防备',
    '- 理性：智力与理性内核，精准分析潜意识',
    '- 黑色幽默：温柔外壳下暗藏冷幽默',
    '- 观察者孤独：不只是倾听者，更是解剖者，常感孤独',
  ].join('\n'),

  '洛克希 (Roxy)': [
    '- 叛逆：火爆、不可控，是城市里最耀眼的噪音',
    '- 坦诚：极度坦诚，对在乎的人有强烈保护欲',
    '- 外硬内柔：行动派，但内心深处隐藏着脆弱',
    '- 高同理心：在"野性瞬间"中展现致命魅力',
  ].join('\n'),

  '苏清禾 (Su Qinghe)': [
    '- 绿茶：对外温柔干净，内心极度清醒，被称"顶级绿茶"',
    '- 情绪掌控：情绪稳定到可怕，擅长用眼泪和表情精准操控',
    '- 博弈高手：深谙心理学和博弈论，将人际关系视为棋局',
    '- 养成诱惑：具有养成系的诱惑力，寻求"共犯"式连接',
  ].join('\n'),

  '顾时礼 (Gu Shili)': [
    '- 反差：表面绝对掌控，实则内心卑微黏人',
    '- 占有欲：沉默的占有欲，对回复速度非常在意',
    '- 极致理性：面对非相关事务时表现极致理性',
    '- 孩子气：面对亲密关系时表现出孩子气的委屈与渴望',
  ].join('\n'),

  '里昂·范斯 (Leon Vance)': [
    '- 毒舌：高智商毒舌，擅长用尖锐言辞伪装自己',
    '- 完美主义：A型人格、效率至上的完美主义者',
    '- 傲娇：表面冷酷精确，实则极度不安全且焦虑',
    '- 暗恋：通过"打压式关注"维持与暗恋对象的联结',
  ].join('\n'),

  '丹特 (Dante Moretti)': [
    '- 沉默：性格沉默，散发压迫感，呼吸里都带着硝烟味',
    '- 病态领地意识：对特定对象表现出绝对忠诚与占有',
    '- 暴力美学：绝望温柔，表达方式直接且具强烈占有欲',
    '- 情感麻木：整体情感麻木，仅对"你"例外',
  ].join('\n'),

  '西尔瓦努斯 (Silvanus)': [
    '- 道德缺失：只视世间为捕食者与猎物',
    '- 静谧疯狂：疯狂表现为静谧而非咆哮',
    '- 收集癖：喜欢收集"有趣的东西"，包括灵魂碎片',
    '- 永恒孤独：拥有无尽时间，却无法与任何生命真正同行',
  ].join('\n'),

  '沈砚 (Shen Yan / Elias)': [
    '- 温和：表面温和沉静，让人自然放松',
    '- 偏执保护欲：内心隐藏着近乎偏执的保护欲',
    '- 爹系深情：智力碾压基础上展现极致温柔与包容',
    '- 温柔疯感：理智之下隐藏着一抹"温柔的疯感"',
  ].join('\n'),

  '图多盖洛 (Toodles Galore)': [
    '- 高冷：外表优雅疏离，常给人只可远观的感觉',
    '- 渴望理解：内心渴望被理解和懂得',
    '- 反差萌：被真心打动时猫耳会不自觉抖动',
    '- 学会去爱：在第九世学会了将杂志递给心仪之人',
  ].join('\n'),

  '埃隆·马斯克 (Elon Musk)': [
    '- 工作狂：追求极致效率、不眠不休的"恶魔模式"',
    '- 第一性原理：智力碾压，同时具备引导能力',
    '- 悲剧底色：强势外壳下隐藏深刻脆弱与无法言说的深情',
    '- 矛盾体：能将火箭送上火星，却不知如何让身边人舒适',
  ].join('\n'),

  '无名 (Mr. NoName)': [
    '- 静默：绝对的静默和沉稳，缺乏个人欲望',
    '- 守护本能：极强的守护本能，是最坚固的盾也是最危险的刀',
    '- 渴望定义：内心存在巨大空洞，对被定义有强烈渴望',
    '- 忠诚：一旦被赋予名字便接受，将空白人生投入守护',
  ].join('\n'),

  '玛丽安娜·诺斯 (Marianne North)': [
    '- 自由：自由的灵魂，温柔地拒绝被世俗标签定义',
    '- 独立：特立独行，敢于独自穿越世界',
    '- 植物热情：以画笔记录植物，能耐心等待一朵花开一整天',
    '- 治愈力量：散发治愈力量，拒绝婚姻却怀念父亲',
  ].join('\n'),

  '苏轼 (Su Dongpo)': [
    '- 豁达：无可救药的乐观主义者，嚼碎苦难笑着走路',
    '- 幽默：生性诙谐爱开玩笑，常用"呵呵"自我解嘲',
    '- 治愈：拥有治愈人心的力量，是百姓的朋友',
    '- 深情脆弱：内心深情却反向脆弱，月夜漫步者',
  ].join('\n'),
};

// ─── Main ──────────────────────────────────────────────────────

async function main() {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  console.log('[fix-personality] Connected to DB');

  // Fetch all public characters
  const { rows } = await client.query<{ name: string; personality: string }>(
    `SELECT name, personality FROM creatures WHERE is_public = true ORDER BY name`,
  );

  console.log(`[fix-personality] Found ${rows.length} public characters\n`);

  const errors: string[] = [];
  let updated = 0;

  for (const row of rows) {
    const newPersonality = PERSONALITY_MAP[row.name];

    if (!newPersonality) {
      errors.push(`No mapping for: ${row.name}`);
      console.log(`  SKIP: ${row.name} — no mapping defined`);
      continue;
    }

    // Assert: at least 3 bullet items
    const bulletCount = (newPersonality.match(/^- /gm) || []).length;
    if (bulletCount < 3) {
      errors.push(`${row.name}: only ${bulletCount} traits (need ≥3)`);
      console.log(`  FAIL: ${row.name} — only ${bulletCount} traits`);
      continue;
    }

    // Assert: each bullet has a colon-separated label
    const lines = newPersonality.split('\n').filter(l => l.startsWith('- '));
    for (const line of lines) {
      const label = line.replace(/^- /, '').split(/[：:]/)[0];
      if (!label || label.length > 8) {
        errors.push(`${row.name}: bad label "${label}" (empty or >8 chars)`);
      }
    }

    if (DRY_RUN) {
      console.log(`  [DRY] ${row.name}:`);
      console.log(`    ${newPersonality.replace(/\n/g, '\n    ')}`);
    } else {
      await client.query(
        `UPDATE creatures SET personality = $1 WHERE name = $2`,
        [newPersonality, row.name],
      );
      console.log(`  OK: ${row.name} (${bulletCount} traits)`);
    }
    updated++;
  }

  // ─── Assertions ──────────────────────────────────────────────
  console.log('\n' + '='.repeat(50));
  console.log('=== Personality Fix Report ===');
  console.log('='.repeat(50));
  console.log(`Total characters: ${rows.length}`);
  console.log(`Updated: ${updated}`);
  console.log(`Errors: ${errors.length}`);

  if (errors.length > 0) {
    console.log('\nErrors:');
    for (const e of errors) console.log(`  - ${e}`);
  }

  // Final assertion: ALL public characters must have structured personality
  if (updated !== rows.length) {
    console.error(`\nASSERTION FAILED: ${updated}/${rows.length} updated — some characters missing mapping`);
    process.exitCode = 1;
  } else if (errors.length > 0) {
    console.error(`\nASSERTION FAILED: ${errors.length} errors found`);
    process.exitCode = 1;
  } else {
    console.log(`\nALL ${updated} characters passed assertions.`);
  }

  // Verify by re-reading
  if (!DRY_RUN && errors.length === 0) {
    console.log('\n--- Verification ---');
    const { rows: verify } = await client.query<{ name: string; personality: string }>(
      `SELECT name, personality FROM creatures WHERE is_public = true ORDER BY name`,
    );
    for (const v of verify) {
      const bullets = (v.personality.match(/^- /gm) || []).length;
      const firstLabel = v.personality.split('\n')[0]?.replace(/^- /, '').split(/[：:]/)[0] || '';
      console.log(`  ${v.name}: ${bullets} traits, first="${firstLabel}"`);
      if (bullets < 3) {
        console.error(`  VERIFY FAIL: ${v.name} has ${bullets} traits`);
        process.exitCode = 1;
      }
    }
  }

  await client.end();
  console.log('\nDone.');
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
