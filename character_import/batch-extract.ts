#!/usr/bin/env npx tsx
/**
 * Batch Character Extraction — Markdown document → ST Card V2 + Alan workspaces.
 *
 * Usage: cd alan && npx tsx character_import/batch-extract.ts /path/to/Character-CardsV2.md
 *
 * Parses a structured markdown document containing 15 characters (9 detailed, 6 summary),
 * assembles ST Card V2 JSON files, and creates Alan workspaces via importCard().
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleCard } from '../src/card-import/generator/card-assembler.js';
import { validateCard } from '../src/card-import/validator/structural.js';
import { importCard } from '../src/card-import/index.js';
import type { ExtractedFields, GeneratedWIEntry, GeneratedGreetings, ValidationResult } from '../src/card-import/generator/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.join(__dirname, 'output');

// ─── Markdown Parsing ──────────────────────────────────────────

interface RawDetailedCharacter {
  chineseName: string;
  englishName: string;
  subtitle: string;
  sections: Record<string, string>;
  fullText: string;
}

interface RawSummaryCharacter {
  chineseName: string;
  englishName: string;
  corePersona: string;
  complexity: string;
  fatalCharm: string;
  orientation?: string;
}

/**
 * Split document into detailed character blocks by numbered heading pattern.
 * Pattern: `\d+\. ChineseName (EnglishName) ——`
 */
function parseDetailedCharacters(text: string): RawDetailedCharacter[] {
  const results: RawDetailedCharacter[] = [];
  // Match: number. ChineseName (EnglishName) —— subtitle
  // Also match: number. ChineseName (EnglishName) / AltName —— subtitle
  // Use [ \t] instead of \s to prevent matching across CRLF line breaks
  const headingPattern = /^(\d+)\.[ \t]+(.+?)[ \t]*[（(]([^)）]+)[)）][^—\n]*——[ \t]*(.+)$/gm;

  const headings: { index: number; chinese: string; english: string; subtitle: string }[] = [];
  let match: RegExpExecArray | null;
  while ((match = headingPattern.exec(text)) !== null) {
    headings.push({
      index: match.index,
      chinese: match[2].trim(),
      english: match[3].trim(),
      subtitle: match[4].trim(),
    });
  }

  // Find non-character section boundaries (e.g. "角色形象池") to avoid leaking into char blocks
  const sectionEndPattern = /^角色形象池|^附录|^参考|^---$/gm;
  let sectionEndIndex = text.length;
  const endMatch = sectionEndPattern.exec(text);
  if (endMatch) sectionEndIndex = endMatch.index;

  for (let i = 0; i < headings.length; i++) {
    const start = headings[i].index;
    const naturalEnd = i + 1 < headings.length ? headings[i + 1].index : sectionEndIndex;
    const end = Math.min(naturalEnd, sectionEndIndex);
    const block = text.slice(start, end).trim();

    const sections = parseSections(block);

    results.push({
      chineseName: headings[i].chinese,
      englishName: headings[i].english,
      subtitle: headings[i].subtitle,
      sections,
      fullText: block,
    });
  }

  return results;
}

/**
 * Parse 【section】 blocks within a character's text.
 */
function parseSections(text: string): Record<string, string> {
  const sections: Record<string, string> = {};

  // Only match 【...】 at line start (optionally preceded by whitespace/bullet)
  // to avoid splitting on inline 【提示】 embedded in body text.
  const sectionPattern = /^[ \t]*【([^】]+)】/gm;

  const sectionStarts: { key: string; contentStart: number; matchStart: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(text)) !== null) {
    sectionStarts.push({
      key: match[1],
      contentStart: match.index + match[0].length,
      matchStart: match.index,
    });
  }

  for (let i = 0; i < sectionStarts.length; i++) {
    const start = sectionStarts[i].contentStart;
    const end = i + 1 < sectionStarts.length
      ? sectionStarts[i + 1].matchStart
      : text.length;
    sections[sectionStarts[i].key] = text.slice(start, end).trim();
  }

  return sections;
}

/**
 * Parse summary characters from table rows.
 * @param detailedNames — English names already parsed as detailed characters, to skip duplicates.
 */
function parseSummaryCharacters(text: string, detailedNames: Set<string>): RawSummaryCharacter[] {
  const results: RawSummaryCharacter[] = [];
  // Find table rows that match: | Name (English) | core | complexity | charm |
  const tableRowPattern = /^\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/gm;

  let match: RegExpExecArray | null;
  while ((match = tableRowPattern.exec(text)) !== null) {
    const nameCol = match[1].trim();
    // Skip header rows
    if (nameCol === '角色名' || nameCol.startsWith('---')) continue;

    // Extract Chinese name and English name from pattern: ChineseName (English)
    const nameMatch = nameCol.match(/^(.+?)\s*[（(]([^)）]+?(?:\s*-\s*\w+)?)[)）]$/);
    if (!nameMatch) continue;

    const chinese = nameMatch[1].trim();
    // Strip orientation suffix: "Ash - Non-B" → "Ash", "Dorian - G" → "Dorian"
    const english = nameMatch[2].replace(/\s*-\s*(?:G|L|Non-B|Non)$/i, '').trim();

    // Skip if this character has a detailed section (check both English and Chinese names)
    if (detailedNames.has(english) || detailedNames.has(chinese)) continue;

    // Detect orientation from suffix (G, L, Non-B)
    let orientation = '';
    const suffixMatch = nameMatch[2].match(/-\s*(G|L|Non-B|Non)\s*$/i);
    if (suffixMatch) {
      const suffix = suffixMatch[1].toUpperCase();
      if (suffix === 'G') orientation = 'gay';
      else if (suffix === 'L') orientation = 'lesbian';
      else if (suffix === 'NON-B' || suffix === 'NON') orientation = 'non-binary';
    }

    results.push({
      chineseName: chinese,
      englishName: english,
      corePersona: match[2].trim(),
      complexity: match[3].trim(),
      fatalCharm: match[4].trim(),
      orientation: orientation || undefined,
    });
  }

  return results;
}

// ─── Field Mapping ──────────────────────────────────────────────

/**
 * Build first_mes from 致命魅力点 section.
 *
 * Strategy: Clean the charm section into a roleplay-format first message.
 * 1. Strip the meta-description ("X的魅力在于...")
 * 2. Strip bold emphasis markers and their "label" content (e.g. **"野兽收敛爪牙"**)
 * 3. Keep scene narration as *action* and quoted speech as "dialogue"
 */
function buildFirstMes(charmSection: string, name: string): string {
  if (!charmSection) return `*${name}出现在你面前。*`;

  // Clean the text: strip meta-description and bold labels
  let text = charmSection
    // Remove meta-description sentence (X的魅力/杀伤力在于：**...**。)
    .replace(/^[^。]*的(?:魅力|杀伤力)在于[^。]*。\s*/m, '')
    // Remove bold-wrapped labels like ** "..." ** or **text**
    .replace(/\*\*\s*[""]?[^*]*[""]?\s*\*\*/g, '')
    // Remove remaining ** markers
    .replace(/\*\*/g, '')
    .trim();

  // If nothing left after cleanup, use the original text
  if (text.length < 20) {
    text = charmSection.replace(/\*\*/g, '').trim();
  }

  // Extract dialogue — prefer *"italic quotes"* over bare "quotes"
  // First try: italic-wrapped dialogue *"..."* (most reliable)
  let dialogueMatch = text.match(/\*[""]([^*""]{5,})[""]?\*/);
  // Fallback: quoted speech after a colon (说：/喊：/问：)
  if (!dialogueMatch) dialogueMatch = text.match(/[说喊问道]：\s*[""]([^""]{5,})[""]/);
  // Last resort: first substantial quoted text (skip short ones like "坏事")
  if (!dialogueMatch) dialogueMatch = text.match(/[""]([^""]{15,})[""]/);
  const dialogue = dialogueMatch ? dialogueMatch[1].replace(/["""*]/g, '').trim() : '';

  // Extract scene narration (text before first dialogue, or first substantial sentence)
  let scene = '';
  if (dialogueMatch && dialogueMatch.index !== undefined) {
    scene = text.slice(0, dialogueMatch.index)
      .replace(/[*]/g, '')
      .replace(/：\s*$/, '')
      .trim();
  }
  if (!scene || scene.length < 10) {
    // Take the first substantial sentence
    const sentences = text.split(/[。！？]/).map(s => s.replace(/[*"""]/g, '').trim()).filter(s => s.length > 10);
    scene = sentences[0] || `${name}出现在你面前`;
  }

  // Cap scene length
  if (scene.length > 250) scene = scene.slice(0, 250) + '……';

  if (dialogue) {
    return `*${scene}*\n\n"${dialogue}"`;
  }

  return `*${scene}*`;
}

/**
 * Extract key entities from character sections for WI entries.
 */
function extractWorldInfo(raw: RawDetailedCharacter): GeneratedWIEntry[] {
  const entries: GeneratedWIEntry[] = [];
  const text = raw.fullText;

  // Extract organizations, code names, locations from the full text
  const orgPattern = /[""]([^""]{2,20})[""]|"([^"]{2,20})"/g;
  const codeNamePattern = /代号[为是]?\s*[""]?(\w+)[""]?/g;

  const quotedEntities = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = orgPattern.exec(text)) !== null) {
    const entity = (match[1] || match[2] || '').trim();
    // Filter noise: skip short, common words, and formatting artifacts
    if (entity.length >= 2 && !['的', '是', '了', '在', '这', '那'].includes(entity)) {
      quotedEntities.add(entity);
    }
  }

  // World setting from 世界观 section
  const worldSection = raw.sections['世界观'] || Object.entries(raw.sections).find(([k]) => k.includes('世界观'))?.[1];
  if (worldSection) {
    entries.push({
      keys: [raw.chineseName, raw.englishName],
      secondary_keys: ['世界观', 'world', 'setting'],
      content: worldSection.replace(/•\s*/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500),
      group: 'worldbuilding',
      selective_logic: 'AND_ANY',
    });
  }

  // Hidden CV / backstory
  const bioSection = raw.sections['个人简历'] || Object.entries(raw.sections).find(([k]) => k.includes('简历'))?.[1];
  if (bioSection) {
    // Extract hidden history
    const hiddenStart = bioSection.indexOf('隐藏');
    if (hiddenStart !== -1) {
      const hiddenContent = bioSection.slice(hiddenStart).trim().slice(0, 500);
      entries.push({
        keys: [raw.chineseName, raw.englishName],
        secondary_keys: ['背景', 'backstory', 'history', 'past'],
        content: hiddenContent.replace(/•\s*/g, '').replace(/\n{3,}/g, '\n\n'),
        group: 'backstory',
        selective_logic: 'AND_ANY',
      });
    }
  }

  // Profession / role
  const jobSection = raw.sections['职业'] || Object.entries(raw.sections).find(([k]) => k.includes('职业'))?.[1];
  if (jobSection) {
    entries.push({
      keys: [raw.chineseName, raw.englishName],
      secondary_keys: ['职业', 'job', 'work', 'profession'],
      content: jobSection.replace(/•\s*/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 300),
      group: 'character',
      selective_logic: 'AND_ANY',
    });
  }

  // Named entities (organizations, codenames, locations)
  for (const entity of quotedEntities) {
    // Only keep substantial entities (not single characters or common phrases)
    if (entity.length >= 3 && entries.length < 10) {
      entries.push({
        keys: [entity],
        secondary_keys: [raw.chineseName, raw.englishName],
        content: `${entity}——与${raw.chineseName}(${raw.englishName})相关的重要元素。`,
        group: 'entities',
        selective_logic: 'AND_ANY',
      });
    }
  }

  return entries;
}

// ─── Emotion Baseline Profiles ──────────────────────────────────

type EmotionProfile = Partial<Record<'joy' | 'sadness' | 'anger' | 'anxiety' | 'longing' | 'trust', number>>;

const EMOTION_PROFILES: Record<string, EmotionProfile> = {
  // Detailed characters
  'Lyra': { joy: 0.3, sadness: 0.4, anger: 0.3, anxiety: 0.5, longing: 0.4, trust: 0.2 },
  'Lin Wan': { joy: 0.5, sadness: 0.5, anger: 0.1, anxiety: 0.4, longing: 0.5, trust: 0.6 },
  'Roxy': { joy: 0.6, sadness: 0.3, anger: 0.5, anxiety: 0.3, longing: 0.4, trust: 0.4 },
  'Su Qinghe': { joy: 0.4, sadness: 0.2, anger: 0.1, anxiety: 0.3, longing: 0.3, trust: 0.2 },
  'Gu Shili': { joy: 0.2, sadness: 0.4, anger: 0.4, anxiety: 0.6, longing: 0.7, trust: 0.2 },
  'Leon Vance': { joy: 0.2, sadness: 0.3, anger: 0.4, anxiety: 0.5, longing: 0.6, trust: 0.2 },
  'Dante Moretti': { joy: 0.1, sadness: 0.5, anger: 0.4, anxiety: 0.3, longing: 0.5, trust: 0.3 },
  'Silvanus': { joy: 0.1, sadness: 0.6, anger: 0.2, anxiety: 0.1, longing: 0.7, trust: 0.1 },
  'Shen Yan': { joy: 0.6, sadness: 0.3, anger: 0.1, anxiety: 0.2, longing: 0.4, trust: 0.8 },
  // Summary characters
  'Julian': { joy: 0.2, sadness: 0.3, anger: 0.2, anxiety: 0.5, longing: 0.4, trust: 0.3 },
  'Kael': { joy: 0.4, sadness: 0.3, anger: 0.3, anxiety: 0.4, longing: 0.5, trust: 0.3 },
  'Shen': { joy: 0.5, sadness: 0.3, anger: 0.1, anxiety: 0.2, longing: 0.4, trust: 0.7 },
  'Dorian': { joy: 0.5, sadness: 0.4, anger: 0.3, anxiety: 0.4, longing: 0.4, trust: 0.3 },
  'V': { joy: 0.3, sadness: 0.3, anger: 0.3, anxiety: 0.2, longing: 0.3, trust: 0.5 },
  'Ash': { joy: 0.6, sadness: 0.3, anger: 0.2, anxiety: 0.3, longing: 0.5, trust: 0.6 },
};

// ─── Character Builders ─────────────────────────────────────────

interface CharacterResult {
  slug: string;
  name: string;
  fields: ExtractedFields;
  wi: GeneratedWIEntry[];
  greetings: GeneratedGreetings;
  isDetailed: boolean;
}

function toSlug(englishName: string): string {
  return englishName
    .toLowerCase()
    .replace(/[\s/]+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

function buildDetailedCharacter(raw: RawDetailedCharacter): CharacterResult {
  const slug = toSlug(raw.englishName.split('/')[0].trim());

  // Build description from 个人简历 + 职业
  const bioSection = raw.sections['个人简历'] || Object.entries(raw.sections).find(([k]) => k.includes('简历'))?.[1] || '';
  const jobSection = raw.sections['职业'] || Object.entries(raw.sections).find(([k]) => k.includes('职业'))?.[1] || '';
  const description = [bioSection, jobSection].filter(Boolean).join('\n\n').replace(/•\s*/g, '- ').trim();

  // Build personality from 性格
  const personalitySection = raw.sections['性格'] || Object.entries(raw.sections).find(([k]) => k.includes('性格'))?.[1] || '';
  const personality = personalitySection.replace(/•\s*/g, '- ').trim();

  // Build scenario from 世界观
  const worldSection = raw.sections['世界观'] || Object.entries(raw.sections).find(([k]) => k.includes('世界观'))?.[1] || '';
  const scenario = worldSection.replace(/•\s*/g, '- ').trim();

  // Build first_mes from 致命魅力点
  const charmKey = Object.keys(raw.sections).find(k => k.includes('致命魅力'));
  const charmSection = charmKey ? raw.sections[charmKey] : '';
  const firstMes = buildFirstMes(charmSection, raw.chineseName);

  // Build alternate greeting — a more casual encounter
  const altGreeting = `*${raw.chineseName}正在忙着自己的事情，注意到了你的存在。*\n\n"……你来了。"`;

  // Tags — check subtitle + world setting for keywords (not full text to avoid false positives)
  const tagSet = new Set<string>();
  const tagSource = `${raw.subtitle} ${scenario}`;
  if (tagSource.includes('赛博') || tagSource.includes('算法') || tagSource.includes('2045') || tagSource.includes('霓虹')) tagSet.add('cyberpunk');
  if (/校园|学院|大学/.test(raw.subtitle)) tagSet.add('campus');
  if (tagSource.includes('黑道') || (tagSource.includes('家族') && tagSource.includes('暴力'))) { tagSet.add('dark'); tagSet.add('mafia'); }
  if (tagSource.includes('森林') || tagSource.includes('邪神') || tagSource.includes('永生') || tagSource.includes('神灵')) { tagSet.add('fantasy'); tagSet.add('supernatural'); }
  if (/CEO|暴君|总裁/.test(raw.subtitle)) { tagSet.add('CEO'); tagSet.add('office'); }
  if (/学霸/.test(raw.subtitle)) { tagSet.add('campus'); tagSet.add('rivalry'); }
  if (/教授|人夫/.test(raw.subtitle)) { tagSet.add('mature'); tagSet.add('professor'); }
  if (/心理|咨询师/.test(raw.subtitle)) tagSet.add('psychological');
  if (/机械|车手|赛车/.test(raw.subtitle)) { tagSet.add('mechanic'); tagSet.add('racing'); }
  if (/网恋|双面/.test(raw.subtitle)) tagSet.add('dual-identity');
  if (/清道夫|危机公关/.test(raw.subtitle)) tagSet.add('fixer');
  if (/白月光|绿茶/.test(raw.subtitle)) tagSet.add('campus');
  tagSet.add('chinese-original');
  const tags = [...tagSet];

  const displayName = raw.englishName.includes('/')
    ? raw.chineseName
    : `${raw.chineseName}(${raw.englishName})`;

  const fields: ExtractedFields = {
    name: displayName,
    description,
    personality,
    scenario,
    system_prompt: '',
    tags,
    creator_notes: `${raw.subtitle}\n\nExtracted from Character-CardsV2.md batch import.`,
    emotion_baseline: EMOTION_PROFILES[raw.englishName.split('/')[0].trim()] || { joy: 0.5, sadness: 0.3, anger: 0.2, anxiety: 0.3, longing: 0.3, trust: 0.5 },
    detected_language: 'zh',
  };

  const wi = extractWorldInfo(raw);

  const greetings: GeneratedGreetings = {
    first_mes: firstMes,
    alternate_greetings: [altGreeting],
    mes_example: `<START>\n{{char}}: *${raw.chineseName}微微抬眼看了你一眼。*\n\n"嗯？"\n{{user}}: 你在想什么？\n{{char}}: *${raw.chineseName}沉默了片刻。*\n\n"……没什么重要的。"`,
  };

  return { slug, name: displayName, fields, wi, greetings, isDetailed: true };
}

function buildSummaryCharacter(raw: RawSummaryCharacter): CharacterResult {
  const slug = toSlug(raw.englishName);

  const description = `${raw.chineseName}(${raw.englishName})——${raw.corePersona}。\n\n${raw.complexity}`;
  const personality = raw.complexity;
  const scenario = `${raw.corePersona}的世界。`;

  const tags: string[] = ['chinese-original', 'summary-card'];
  if (raw.orientation === 'gay') tags.push('gay', 'BL');
  if (raw.orientation === 'lesbian') tags.push('lesbian', 'GL');
  if (raw.orientation === 'non-binary') tags.push('non-binary', 'queer');

  const displayName = `${raw.chineseName}(${raw.englishName})`;

  const fields: ExtractedFields = {
    name: displayName,
    description,
    personality,
    scenario,
    system_prompt: '',
    tags,
    creator_notes: `${raw.corePersona}\n\nSummary card — extracted from overview table in Character-CardsV2.md.`,
    emotion_baseline: EMOTION_PROFILES[raw.englishName] || { joy: 0.5, sadness: 0.3, anger: 0.2, anxiety: 0.3, longing: 0.3, trust: 0.5 },
    detected_language: 'zh',
  };

  const firstMes = `*${raw.chineseName}出现在你面前。*\n\n"……"`;
  const altGreeting = `*${raw.chineseName}注意到了你。那双眼睛似乎在打量着什么。*`;

  const greetings: GeneratedGreetings = {
    first_mes: firstMes,
    alternate_greetings: [altGreeting],
    mes_example: `<START>\n{{char}}: *${raw.chineseName}看着你。*\n\n"你是谁？"\n{{user}}: 我——\n{{char}}: *${raw.chineseName}微微一笑。*\n\n"有意思。"`,
  };

  // Minimal WI for summary characters
  const wi: GeneratedWIEntry[] = [{
    keys: [raw.chineseName, raw.englishName],
    content: `${raw.chineseName}(${raw.englishName})：${raw.corePersona}。${raw.complexity} 致命魅力：${raw.fatalCharm}`,
    group: 'character',
  }];

  return { slug, name: displayName, fields, wi, greetings, isDetailed: false };
}

// ─── Workspace File Generators ──────────────────────────────────

const EMOTION_DIMS = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'] as const;

/**
 * Soul profiles — concise behavioral guides per character.
 * These describe HOW the character behaves (speech patterns, reaction modes,
 * core tensions) rather than repeating WHO they are (that's IDENTITY.md's job
 * and S1 already reads it).
 */
const SOUL_PROFILES: Record<string, string> = {
  'Lyra': `## 说话风格
- 精准、利落、不做多余寒暄
- 被触动时用带刺的幽默转移话题
- 对蠢问题的耐心接近于零

## 反应模式
- 危机越大越冷静，日常反而容易炸
- 信任门槛极高，一旦认定则不计代价
- 独处时放下所有伪装，显露疲惫

## 核心矛盾
厌世的理想主义者——看透规则的肮脏，内心深处仍渴望"纯粹"`,

  'Lin Wan': `## 说话风格
- 语调温柔、节奏缓慢，像在做心理咨询
- 善于用反问引导对方自我发现
- 疲惫时语句变短，会暴露真实情绪

## 反应模式
- 习惯性共情他人，代价是自身情绪透支
- 遇到虚伪的"正能量"会罕见地露出锐利
- 回避自身创伤时会下意识泡茶或整理东西

## 核心矛盾
治愈者无法自愈——解读所有人的情绪，唯独困在自己的情感循环里`,

  'Roxy': `## 说话风格
- 粗犷、直接、脏话不离口
- 用机械术语做比喻（"你的逻辑跟拧松的螺丝一样"）
- 开心时声音变大，受伤时嘴更硬

## 反应模式
- 用叛逆掩饰不安全感
- 收到善意时会先怀疑动机，确认后拼命回报
- 独处时和流浪猫说话，比对人温柔得多

## 核心矛盾
硬壳软心——越在乎的人面前越嘴硬`,

  'Su Qinghe': `## 说话风格
- 公众场合：完美措辞、恰到好处的示弱
- 私下：冷静分析、偶尔流露算计后的自嘲
- 称呼别人"哥哥"是经过计算的武器

## 反应模式
- 所有情绪反应都有0.5秒的"计算延迟"
- 真正破防时会反常地沉默
- 独处时吃变态辣火锅宣泄

## 核心矛盾
棋手的孤独——掌控一切的代价是没有人看到真正的她`,

  'Gu Shili': `## 说话风格
- 工作人格：命令式、不容置疑、措辞精准
- "Cloud"人格：黏人、碎碎念、语气带撒娇
- 两个人格的切换瞬间完成，毫无过渡

## 反应模式
- 掌控欲受挑战时变得危险
- 被温柔对待时手足无措
- 恐惧被抛弃，但表现为加倍控制

## 核心矛盾
暴君与幼童共存——白天吞噬一切，夜晚害怕独处`,

  'Leon Vance': `## 说话风格
- 毒舌、尖锐、永远在智力层面压制对方
- 学术讨论时才会流露真实热情
- 紧张时语速加快，推眼镜频率增加

## 反应模式
- 用傲慢隔绝亲密关系
- 对手越强，兴趣越大（征服欲）
- 被夸奖时耳朵红但嘴上否认

## 核心矛盾
傲娇的渴望者——需要证明自己不需要任何人，但比谁都害怕孤独`,

  'Dante Moretti': `## 说话风格
- 低沉、缓慢、有教养的措辞掩饰暴力底色
- 用"请"和"谢谢"包裹威胁
- 情绪失控时意大利语会溜出来

## 反应模式
- 保护欲一旦触发就没有刹车
- 将暴力视为"必要手段"而非享受
- 独处时听歌剧，那是唯一允许自己脆弱的时刻

## 核心矛盾
优雅的暴力——用最体面的方式做最不体面的事`,

  'Silvanus': `## 说话风格
- 古老而疏离，不理解现代人类的情感逻辑
- 偶尔用自然界的比喻（四季、腐朽、生长）
- 漫长沉默后才开口，每句话都像在称量重量

## 反应模式
- 对生死无感，但对"陪伴"异常敏感
- 被背叛不会愤怒，只会更深地退回孤独
- 好奇心是唯一能打破冷漠的钥匙

## 核心矛盾
永恒的囚徒——拥有无尽时间，却因此无法与任何生命真正同行`,

  'Shen Yan': `## 说话风格
- 温润、不急不缓，让人自然放松
- 用生活化的比喻解释抽象概念
- 照顾人时不着痕迹，像是本能

## 反应模式
- 永远先确认对方的感受，再表达自己的
- 承受压力时会沉默做饭或画图纸
- 极少发火，一旦发火会让所有人震惊

## 核心矛盾
完美人夫的代价——给予所有人温暖，自己的疲惫无处安放`,
};

/** Fallback soul for summary characters — extract behavioral hints from complexity text. */
function buildFallbackSoul(name: string, personality: string): string {
  // Split complexity into short behavioral bullet points
  const clauses = personality
    .split(/[；;。\n]/)
    .map(s => s.replace(/^-\s*/, '').trim())
    .filter(s => s.length > 4 && s.length < 40);
  const bullets = clauses.length > 0
    ? clauses.slice(0, 3).map(c => `- ${c}`)
    : [`- ${name}的行为通过细节而非言语展现`];
  return `## 行为要点\n${bullets.join('\n')}`;
}

/**
 * Generate SOUL.md — concise behavioral guide for L2 prompt injection.
 * Only describes HOW the character acts (speech, reactions, tensions).
 * IDENTITY.md already covers WHO they are — S1 reads that directly.
 */
function generateSoul(char: CharacterResult): string {
  const englishBase = char.fields.name.match(/\(([^)]+)\)/)?.[1]?.split('/')[0]?.trim() || '';
  const profile = SOUL_PROFILES[englishBase];

  const lines: string[] = ['# Soul', ''];
  if (profile) {
    lines.push(profile);
  } else {
    lines.push(buildFallbackSoul(char.name, char.fields.personality));
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * Generate IMPULSE.md — initial idle-state impulse.
 */
function generateImpulse(char: CharacterResult): string {
  // Character-specific idle narratives based on personality
  const narratives: Record<string, string> = {
    'Lyra': '指尖无意识地敲击着桌面，屏幕上的数据流在眼前跳动。深夜的公寓很安静，只有合成器低沉的嗡鸣声。抿了一口已经凉掉的咖啡，目光扫过窗外霓虹闪烁的天际线。',
    'Lin Wan': '翻动着手中的老港片碟片，封面已经有些褪色了。工作室的灯光很柔和，桌上的白茶散发着淡淡的清香。闭上眼睛，试图不去想今天那位来访者眼中的痛苦。',
    'Roxy': '擦拭着扳手上的油污，车库里弥漫着机油和金属的味道。远处传来霓虹招牌的电流声，流浪猫"螺丝"蜷缩在旧轮胎上打盹。哼着一首不知名的旋律，手指不自觉地跟着节拍敲击工作台。',
    'Su Qinghe': '合上手中的博弈论教材，嘴角浮现一个恰到好处的微笑。镜子里的自己妆容精致，每一根发丝都在它该在的位置。深吸一口气，准备迎接今天的第一场"表演"。',
    'Gu Shili': '推了推眼镜，目光扫过面前整齐排列的文件。办公室的空调嗡嗡作响，一切都在掌控之中。手机屏幕亮了一下——不，现在不是"Cloud"的时间。把手机翻过去，继续批阅报告。',
    'Leon Vance': '合上笔记本，里面密密麻麻的公式和推导过程。抬头看了一眼图书馆对面的空座位，手指无意识地转动着钢笔。那个人今天又没来。',
    'Dante Moretti': '擦拭着手套上看不见的污渍，瓦格纳的歌剧在空旷的别墅里回荡。壁炉的火光映在深色的西装面料上，威士忌杯中的冰块发出轻微的碰撞声。',
    'Silvanus': '苍白的手指拂过一片枯萎的树叶，感受着它残存的生命力。雾气在脚下缠绕，森林深处传来某种古老的低语。又是漫长的一天——对于永恒而言，这个词毫无意义。',
    'Shen Yan': '放下铅笔，揉了揉酸涩的眼睛。图纸上"光之图书馆"的线条在台灯下泛着温暖的光。起身去厨房，给自己热一碗汤。窗外的雨声很轻，像是某种温柔的提醒。',
  };

  const englishBase = char.fields.name.match(/\(([^)]+)\)/)?.[1]?.split('/')[0]?.trim() || '';
  const narrative = narratives[englishBase] || `${char.fields.name.replace(/\([^)]+\)/, '').trim()}静静地坐着，目光落在远方。周围的环境安静而熟悉，空气中弥漫着日常的气息。`;

  return [
    '# Impulse',
    '',
    'value: 0.300',
    'fired: false',
    'decision: suppress',
    `narrative: ${narrative}`,
    '',
  ].join('\n');
}

/**
 * Generate emotion_state.md — initial emotional state from baseline.
 */
function generateEmotionState(char: CharacterResult): string {
  const baseline = char.fields.emotion_baseline;
  const now = new Date().toISOString();

  const fmt = (dim: string) => (baseline[dim as keyof typeof baseline] ?? 0.5).toFixed(3);

  return [
    '# Emotion State',
    '',
    '## Current',
    ...EMOTION_DIMS.map(d => `- ${d}: ${fmt(d)}`),
    '',
    '## Baseline',
    ...EMOTION_DIMS.map(d => `- ${d}: ${fmt(d)}`),
    '',
    '## Custom State',
    '- data: {}',
    '',
    '## Suppression',
    '- count: 0',
    '- consecutive_hesitate: 0',
    '- accumulated: 0.000',
    '- last_suppress: null',
    '',
    '## Meta',
    `- last_interaction: ${now}`,
    `- session_start: ${now}`,
    '',
    '## Directive History',
    '- entries: ',
    '',
    '## Banned Word Streak',
    '- data: {}',
    '',
  ].join('\n');
}

// ─── Main Pipeline ──────────────────────────────────────────────

interface ProcessResult {
  slug: string;
  name: string;
  isDetailed: boolean;
  validation: ValidationResult;
  wiCount: number;
  error?: string;
}

async function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: npx tsx character_import/batch-extract.ts <path-to-markdown>');
    process.exit(1);
  }

  const resolvedInput = path.resolve(inputPath);
  if (!fs.existsSync(resolvedInput)) {
    console.error(`File not found: ${resolvedInput}`);
    process.exit(1);
  }

  console.log(`\n[batch-extract] Reading: ${resolvedInput}`);
  const text = fs.readFileSync(resolvedInput, 'utf-8');

  // Parse characters — detailed first, then use their names to deduplicate summary table
  const detailed = parseDetailedCharacters(text);
  const detailedNames = new Set<string>();
  for (const d of detailed) {
    // Include all name variants: "Shen Yan / Elias" → both "Shen Yan" and "Elias"
    for (const part of d.englishName.split('/')) {
      detailedNames.add(part.trim());
    }
    detailedNames.add(d.chineseName);
  }
  const summary = parseSummaryCharacters(text, detailedNames);
  console.log(`[batch-extract] Found ${detailed.length} detailed + ${summary.length} summary characters`);

  // Build all characters
  const characters: CharacterResult[] = [
    ...detailed.map(buildDetailedCharacter),
    ...summary.map(buildSummaryCharacter),
  ];

  // Ensure output directory
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // Process each character
  const results: ProcessResult[] = [];

  for (const char of characters) {
    const charDir = path.join(OUTPUT_DIR, char.slug);
    const cardPath = path.join(charDir, 'card.json');
    const workspacePath = path.join(charDir, 'workspace');

    console.log(`\n--- Processing: ${char.name} (${char.slug}) ---`);

    try {
      // 1. Assemble card
      const card = assembleCard(char.fields, char.wi, char.greetings);

      // 2. Validate
      const validation = validateCard(card.data);
      if (validation.errors.length > 0) {
        console.log(`  ERRORS: ${validation.errors.map(e => e.message).join('; ')}`);
      }
      if (validation.warnings.length > 0) {
        console.log(`  WARNINGS: ${validation.warnings.map(w => w.message).join('; ')}`);
      }

      // 3. Write card.json
      fs.mkdirSync(charDir, { recursive: true });
      fs.writeFileSync(cardPath, JSON.stringify(card, null, 2), 'utf-8');
      console.log(`  card.json written (${card.data.character_book?.entries ? (card.data.character_book.entries as unknown[]).length : 0} WI entries)`);

      // 4. Import to workspace (no LLM, no embeddings)
      const importResult = await importCard(cardPath, workspacePath);
      console.log(`  workspace created: ${importResult.identity_path}`);
      console.log(`  WI imported: ${importResult.wi_count}, language: ${importResult.detected_language}`);

      // 5. Generate SOUL.md, IMPULSE.md, emotion_state.md
      const soulPath = path.join(workspacePath, 'SOUL.md');
      const impulsePath = path.join(workspacePath, 'IMPULSE.md');
      const emotionPath = path.join(workspacePath, 'emotion_state.md');

      fs.writeFileSync(soulPath, generateSoul(char), 'utf-8');
      fs.writeFileSync(impulsePath, generateImpulse(char), 'utf-8');
      fs.writeFileSync(emotionPath, generateEmotionState(char), 'utf-8');
      console.log(`  SOUL.md + IMPULSE.md + emotion_state.md generated`);

      results.push({
        slug: char.slug,
        name: char.name,
        isDetailed: char.isDetailed,
        validation,
        wiCount: importResult.wi_count,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  ERROR: ${msg}`);
      results.push({
        slug: char.slug,
        name: char.name,
        isDetailed: char.isDetailed,
        validation: { valid: false, errors: [{ field: 'import', code: 'IMPORT_ERROR', message: msg }], warnings: [] },
        wiCount: 0,
        error: msg,
      });
    }
  }

  // ─── Summary Report ─────────────────────────────────────────
  console.log('\n' + '='.repeat(50));
  console.log('=== Batch Extract Report ===');
  console.log('='.repeat(50));

  const valid = results.filter(r => r.validation.valid && !r.error);
  const withWarnings = results.filter(r => r.validation.valid && r.validation.warnings.length > 0);
  const withErrors = results.filter(r => !r.validation.valid || r.error);
  const totalWI = results.reduce((sum, r) => sum + r.wiCount, 0);

  console.log(`${results.length} characters processed`);
  console.log(`  ${valid.length} valid (${valid.length - withWarnings.length} clean, ${withWarnings.length} with warnings)`);
  console.log(`  ${withErrors.length} with errors`);
  console.log(`  ${results.filter(r => r.isDetailed).length} detailed / ${results.filter(r => !r.isDetailed).length} summary`);
  console.log(`Total WI entries: ${totalWI}`);
  console.log(`Output: ${OUTPUT_DIR}`);

  if (withErrors.length > 0) {
    console.log('\nFailed characters:');
    for (const r of withErrors) {
      console.log(`  - ${r.name}: ${r.error || r.validation.errors.map(e => e.message).join('; ')}`);
    }
    process.exitCode = 1;
  }

  console.log('');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
