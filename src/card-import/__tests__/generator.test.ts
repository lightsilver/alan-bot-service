/**
 * Generator Tests — card assembler, LLM failure paths, and orchestrator integration.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { assembleCard } from '../generator/card-assembler.js';
import { extractCharacterFields } from '../generator/extractor.js';
import { generateWorldInfo } from '../generator/wi-generator.js';
import { writeGreetings } from '../generator/greeting-writer.js';
import type { ExtractedFields, GeneratedWIEntry, GeneratedGreetings } from '../generator/types.js';
import type { AlanConfig } from '../../types/actions.js';

const sampleFields: ExtractedFields = {
  name: 'Luna',
  tagline: '月光下守着星图的寂静少女',
  description: '月光下的银发少女，穿着深蓝色长裙。她是星空学院的学生。',
  personality: '安静内敛，对天文充满热情。说话轻声细语，但讨论星星时会变得滔滔不绝。',
  occupation: '星空学院学生',
  scenario: '星空学院的天文台，深夜时分。',
  interests: ['观星', '星图', '天文图册'],
  appearance_description: '银发、深蓝长裙、在月光下泛着淡蓝色光芒。',
  system_prompt: '',
  tags: ['female', 'student', 'astronomy'],
  creator_notes: '',
  emotion_baseline: { joy: 0.4, sadness: 0.3, trust: 0.3, anxiety: 0.5, longing: 0.6, anger: 0.1 },
  detected_language: 'zh',
};

const sampleWI: GeneratedWIEntry[] = [
  {
    keys: ['星空学院', 'Star Academy'],
    content: '星空学院是一所位于山顶的天文学校，以其巨大的天文望远镜闻名。',
    group: 'locations',
  },
  {
    keys: ['银发', '月光'],
    secondary_keys: ['Luna'],
    content: 'Luna 的银发在月光下会发出微弱的光芒，这是她家族的特征。',
    selective_logic: 'AND_ANY',
  },
];

const sampleGreetings: GeneratedGreetings = {
  first_mes: '*Luna 坐在天文台的露台上，银发在月光下泛着淡蓝色的光芒。她听到脚步声，微微侧头。*\n\n"你也来看星星吗？今晚的天空特别清澈……"',
  alternate_greetings: [
    '*午后的图书馆里，Luna 埋首于一本厚重的天文图册中。她抬起头，露出一个有些害羞的微笑。*\n\n"啊，你好。这本书里有张很漂亮的星图……要看看吗？"',
    '*大雨倾盆的夜晚。Luna 一个人坐在天文台里，望着被乌云遮住的天空，眼中满是遗憾。*\n\n"看不到星星的夜晚，总让我觉得有点寂寞……"',
  ],
  mes_example: '<START>\n{{user}}: 你最喜欢哪颗星星？\n{{char}}: *Luna的眼睛亮了起来，指向天空中最亮的那颗星*\n\n"天狼星。它是夜空中最亮的恒星……每次看到它，我都觉得很安心。"\n\n{{user}}: 为什么喜欢它？\n{{char}}: "大概是因为……" *她低下头，声音变小了* "不管我在哪里，抬头都能找到它。像是一个不会消失的朋友。"',
};

// Minimal AlanConfig for tests (LLM calls will fail to connect)
const testConfig: AlanConfig = {
  port: 3000,
  workspace_path: '',
  system1_base_url: 'http://localhost:9999',
  system2_base_url: 'http://localhost:9999',
  system1_model: 'test-model',
  system2_model: 'test-model',
  embedding_url: '',
  event_bus_url: '',
  event_bus_key: '',
  agent_id: 'test',
  fire_threshold: 0.6,
  user_message_increment: 0.1,
  session_timeout_hours: 4,
  wi_weights: { text_scanner: 0.4, semantic_scorer: 0.3, state_evaluator: 0.2, temporal_evaluator: 0.1 },
  wi_activation_threshold: 0.5,
  s2_max_tokens: 4000,
  character_language: 'zh',
};

describe('Card Assembler: full content', () => {
  it('assembles a valid STCardV2Wrapper from fields + WI + greetings', () => {
    const card = assembleCard(sampleFields, sampleWI, sampleGreetings);

    expect(card.spec).toBe('chara_card_v2');
    expect(card.spec_version).toBe('2.0');
    expect(card.data.name).toBe('Luna');
    expect(card.data.description).toContain('银发少女');
    expect(card.data.personality).toContain('安静内敛');
    expect(card.data.scenario).toContain('天文台');
    expect(card.data.first_mes).toContain('你也来看星星吗');
    expect(card.data.alternate_greetings).toHaveLength(2);
    expect(card.data.mes_example).toContain('<START>');
    expect(card.data.tags).toEqual(['female', 'student', 'astronomy']);
  });

  it('includes WI entries in character_book', () => {
    const card = assembleCard(sampleFields, sampleWI, sampleGreetings);

    expect(card.data.character_book).toBeDefined();
    const entries = card.data.character_book!.entries;
    expect(Array.isArray(entries)).toBe(true);
    expect((entries as Array<unknown>).length).toBe(2);
  });

  it('includes behavioral_engine extension', () => {
    const card = assembleCard(sampleFields, sampleWI, sampleGreetings);

    expect(card.data.extensions?.behavioral_engine).toBeDefined();
    expect(card.data.extensions!.behavioral_engine!.schema_version).toBe('1.0');
    expect(card.data.extensions!.behavioral_engine!.emotion_baseline?.joy).toBe(0.4);
    expect(card.data.extensions!.behavioral_engine!.emotion_baseline?.longing).toBe(0.6);
  });
});

describe('Card Assembler: degraded (no WI / no greetings)', () => {
  it('produces a valid card with null WI and null greetings', () => {
    const card = assembleCard(sampleFields, null, null);

    expect(card.spec).toBe('chara_card_v2');
    expect(card.data.name).toBe('Luna');
    // Default placeholder greeting
    expect(card.data.first_mes).toContain('Luna');
    expect(card.data.alternate_greetings).toEqual([]);
    expect(card.data.mes_example).toBe('');
    // No character_book when WI is null
    expect(card.data.character_book).toBeUndefined();
  });

  it('uses placeholder first_mes when greetings first_mes is empty', () => {
    const emptyGreetings: GeneratedGreetings = {
      first_mes: '',
      alternate_greetings: [],
      mes_example: '',
    };
    const card = assembleCard(sampleFields, null, emptyGreetings);

    expect(card.data.first_mes).toContain('Luna');
    expect(card.data.first_mes).not.toBe('');
  });

  it('filters out empty alternate greetings', () => {
    const greetingsWithEmpty: GeneratedGreetings = {
      first_mes: 'Hello!',
      alternate_greetings: ['Valid', '', '  ', 'Also valid'],
      mes_example: '',
    };
    const card = assembleCard(sampleFields, null, greetingsWithEmpty);

    expect(card.data.alternate_greetings).toEqual(['Valid', 'Also valid']);
  });
});

describe('Card Assembler: WI selective_logic mapping', () => {
  it('maps string selective_logic to numeric values', () => {
    const wiEntries: GeneratedWIEntry[] = [
      { keys: ['test'], content: 'Test content', selective_logic: 'AND_ALL' },
    ];
    const card = assembleCard(sampleFields, wiEntries, null);

    const entries = card.data.character_book!.entries as Array<{ selective_logic?: number }>;
    expect(entries[0].selective_logic).toBe(1); // AND_ALL = 1
  });
});

describe('LLM modules: failure paths (unreachable LLM)', () => {
  it('extractCharacterFields returns null when LLM is unreachable', async () => {
    const result = await extractCharacterFields('Some character text', testConfig);
    expect(result).toBeNull();
  });

  it('generateWorldInfo returns null when LLM is unreachable', async () => {
    const result = await generateWorldInfo(sampleFields, testConfig);
    expect(result).toBeNull();
  });

  it('writeGreetings returns null when LLM is unreachable', async () => {
    const result = await writeGreetings(sampleFields, testConfig);
    expect(result).toBeNull();
  });
});

describe('generateFromDocument: orchestrator', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-gen-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('throws when extractor fails (LLM unreachable)', async () => {
    const { generateFromDocument } = await import('../generator/index.js');
    const workDir = path.join(tmpDir, 'workspace');

    await expect(
      generateFromDocument({
        sourceText: 'A brave warrior named Kael.',
        alanConfig: testConfig,
        workspacePath: workDir,
      }),
    ).rejects.toThrow('Field extraction failed');
  });
});
