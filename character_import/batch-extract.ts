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
  const sectionPattern = /【([^】]+)】/g;

  const sectionStarts: { key: string; index: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(text)) !== null) {
    sectionStarts.push({ key: match[1], index: match.index + match[0].length });
  }

  for (let i = 0; i < sectionStarts.length; i++) {
    const start = sectionStarts[i].index;
    const end = i + 1 < sectionStarts.length
      ? text.lastIndexOf('【', sectionStarts[i + 1].index)
      : text.length;
    sections[sectionStarts[i].key] = text.slice(start, end).trim();
  }

  return sections;
}

/**
 * Parse summary characters from table rows.
 */
function parseSummaryCharacters(text: string): RawSummaryCharacter[] {
  const results: RawSummaryCharacter[] = [];
  // Find table rows that match: | Name (English) | core | complexity | charm |
  const tableRowPattern = /^\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/gm;

  // Track which English names have detailed entries
  const detailedNames = new Set([
    'Lyra', 'Lin Wan', 'Roxy', 'Su Qinghe', 'Gu Shili',
    'Leon Vance', 'Dante Moretti', 'Silvanus', 'Shen Yan',
    'Elias',
  ]);

  // Detect orientation context
  let currentOrientation = '';
  const lines = text.split('\n');
  for (const line of lines) {
    if (line.includes('面向男性') || line.includes('For Male')) currentOrientation = 'male-oriented';
    if (line.includes('面向女性') || line.includes('For Female')) currentOrientation = 'female-oriented';
    if (line.includes('LGBT') || line.includes('Gay/Les')) currentOrientation = 'lgbt';
  }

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

    // Skip if this character has a detailed section
    if (detailedNames.has(english)) continue;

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

  // Simple first_mes from fatal charm description
  const charmClean = raw.fatalCharm.replace(/["""]/g, '').trim();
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
 * Generate SOUL.md — behavioral guide for the character.
 * Built from personality + description + scenario data.
 */
function generateSoul(char: CharacterResult): string {
  const { fields } = char;
  const lines: string[] = ['# Soul', ''];

  // Core identity
  lines.push(`_${fields.name}的灵魂核心_`, '');

  // Speech & behavioral patterns from personality
  if (fields.personality) {
    lines.push('## 性格特质');
    lines.push('');
    const traits = fields.personality
      .split(/\n/)
      .map(l => l.trim())
      .filter(l => l.length > 5);
    for (const trait of traits) {
      lines.push(trait);
    }
    lines.push('');
  }

  // World context from scenario
  if (fields.scenario) {
    lines.push('## 世界观与背景');
    lines.push('');
    const scenarioLines = fields.scenario
      .split(/\n/)
      .map(l => l.trim())
      .filter(l => l.length > 5)
      .slice(0, 10);
    for (const line of scenarioLines) {
      lines.push(line);
    }
    lines.push('');
  }

  // Behavioral consistency rules
  lines.push('## 角色一致性');
  lines.push('');
  lines.push(`- 始终以${fields.name}的身份回应，保持角色特质的一致性`);
  lines.push('- 对话中自然地融入角色的世界观和价值观');
  lines.push('- 情绪表达应与当前情感状态相符');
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

  // Parse characters
  const detailed = parseDetailedCharacters(text);
  const summary = parseSummaryCharacters(text);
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
  }

  console.log('');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
