/**
 * Generator Alan Tests — alan-assembler, soul-writer failure path, and generateAlanCard orchestrator.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { assembleAlanCard } from '../generator/alan-assembler.js';
import { exportAlanCard } from '../alan-format.js';
import { writeSoul } from '../generator/soul-writer.js';
import type { ExtractedFields, GeneratedWIEntry, GeneratedGreetings, SoulWriterResult } from '../generator/types.js';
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
  first_mes: '*Luna 坐在天文台的露台上，银发在月光下泛着淡蓝色的光芒。*\n\n"你也来看星星吗？"',
  alternate_greetings: [
    '*午后的图书馆里，Luna 埋首于一本天文图册中。*\n\n"啊，你好。"',
  ],
  mes_example: '<START>\n{{user}}: 你最喜欢哪颗星星？\n{{char}}: "天狼星。"',
};

const sampleSoul: SoulWriterResult = {
  soul_md: '# Luna 行为指南\n\n## 说话风格\n- 轻声细语，语速缓慢\n- 讨论星星时语速加快，用词更丰富\n\n## 反应模式\n- 被突然搭话时会微微一惊\n- 被夸奖时低头，耳朵微红',
  impulse_md: '又是一个清澈的夜晚……今晚能看到天狼星吗？希望不会有人来打扰。',
  emotion_baseline: { joy: 0.35, sadness: 0.25, trust: 0.4, anxiety: 0.45, longing: 0.55, anger: 0.05 },
  stats: { calls: 1, total_input_tokens: 2000, total_output_tokens: 800 },
};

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

describe('Alan Assembler: full content', () => {
  it('assembles a valid AlanCardV1 from fields + soul + WI + greetings', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    expect(card.spec).toBe('alan_card_v1');
    expect(card.spec_version).toBe('1.0');
    expect(card.compiled_at).toBeTruthy();
    expect(card.identity_md).toContain('# Luna');
    expect(card.identity_md).toContain('银发少女');
    expect(card.identity_md).toContain('安静内敛');
    expect(card.identity_md).toContain('天文台');
    expect(card.soul_md).toContain('行为指南');
    expect(card.soul_md).toContain('说话风格');
    expect(card.impulse_md).toContain('又是一个清澈的夜晚');
    expect(card.card_data.character_name).toBe('Luna');
    expect(card.card_data.detected_language).toBe('zh');
    expect(card.card_data.relationship_context).toEqual({
      xp: 0,
      level: 1,
      effective_level: 1,
      warmth_boosted: false,
      installed_skills: [],
      active_scenario: null,
    });
    expect(card.card_data.emotion_dials).toEqual({
      intensity: 50,
      resilience: 50,
      expressiveness: 50,
      restraint: 50,
    });
  });

  it('builds greetings array with first_mes + alternates', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    expect(card.greetings).toHaveLength(2);
    expect(card.greetings[0]).toContain('你也来看星星吗');
    expect(card.greetings[1]).toContain('午后的图书馆');
  });

  it('includes behavioral_engine extension with merged emotion baseline', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    const ext = card.extensions as { behavioral_engine: { schema_version: string; emotion_baseline: Record<string, number> } };
    expect(ext.behavioral_engine.schema_version).toBe('1.0');
    // Soul-writer baseline should take precedence
    expect(ext.behavioral_engine.emotion_baseline.joy).toBe(0.35);
    expect(ext.behavioral_engine.emotion_baseline.anger).toBe(0.05);
  });

  it('copies behavioral_engine baseline into card_data for runtime import', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    expect(card.card_data.behavioral_engine).toEqual({
      schema_version: '1.0',
      emotion_baseline: {
        joy: 0.35,
        sadness: 0.25,
        trust: 0.4,
        anxiety: 0.45,
        longing: 0.55,
        anger: 0.05,
      },
    });
  });
});

describe('Alan Assembler: WI entries', () => {
  it('generates correct id sequence (wi-0, wi-1, ...)', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    expect(card.wi_entries).toHaveLength(2);
    expect(card.wi_entries[0].id).toBe('wi-0');
    expect(card.wi_entries[1].id).toBe('wi-1');
  });

  it('sets embedding to null for all entries', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    for (const entry of card.wi_entries) {
      expect(entry.embedding).toBeNull();
    }
  });

  it('preserves secondary_keys and selective_logic', () => {
    const card = assembleAlanCard(sampleFields, sampleSoul, sampleWI, sampleGreetings);

    expect(card.wi_entries[0].group).toBe('locations');
    expect(card.wi_entries[0].secondary_keys).toBeUndefined();
    expect(card.wi_entries[1].secondary_keys).toEqual(['Luna']);
    expect(card.wi_entries[1].selective_logic).toBe('AND_ANY');
  });
});

describe('Alan Assembler: degraded (no soul / no WI / no greetings)', () => {
  it('produces a valid card with all nulls', () => {
    const card = assembleAlanCard(sampleFields, null, null, null);

    expect(card.spec).toBe('alan_card_v1');
    expect(card.identity_md).toContain('# Luna');
    expect(card.soul_md).toBe('');
    expect(card.impulse_md).toContain('Waiting...');
    expect(card.greetings).toHaveLength(1);
    expect(card.greetings[0]).toContain('Luna');
    expect(card.wi_entries).toEqual([]);
  });

  it('uses extractor emotion_baseline when soul is null', () => {
    const card = assembleAlanCard(sampleFields, null, null, null);

    const ext = card.extensions as { behavioral_engine: { emotion_baseline: Record<string, number> } };
    expect(ext.behavioral_engine.emotion_baseline.joy).toBe(0.4);
    expect(ext.behavioral_engine.emotion_baseline.longing).toBe(0.6);
  });
});

describe('Soul Writer: failure path (unreachable LLM)', () => {
  it('returns null when LLM is unreachable', async () => {
    const result = await writeSoul('Some character text', sampleFields, testConfig);
    expect(result).toBeNull();
  });
});

describe('generateAlanCard: orchestrator', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-gen-alan-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('throws when extractor fails (LLM unreachable)', async () => {
    const { generateAlanCard } = await import('../generator/index.js');
    const workDir = path.join(tmpDir, 'workspace');

    await expect(
      generateAlanCard({
        sourceText: 'A brave warrior named Kael.',
        alanConfig: testConfig,
        workspacePath: workDir,
      }),
    ).rejects.toThrow('Field extraction failed');
  });

  it('sanitizes exported alan filenames derived from extracted character names', async () => {
    vi.resetModules();
    vi.doMock('../generator/extractor.js', () => ({
      extractCharacterFields: vi.fn(async () => ({
        fields: {
          ...sampleFields,
          name: '../../危険/テスト:foo',
        },
        stats: { calls: 1, total_input_tokens: 10, total_output_tokens: 10 },
      })),
    }));
    vi.doMock('../generator/wi-generator.js', () => ({
      generateWorldInfo: vi.fn(async () => null),
    }));
    vi.doMock('../generator/greeting-writer.js', () => ({
      writeGreetings: vi.fn(async () => null),
    }));
    vi.doMock('../generator/soul-writer.js', () => ({
      writeSoul: vi.fn(async () => null),
    }));
    vi.doMock('../../embedding/backfill.js', () => ({
      backfillEmbeddings: vi.fn(async () => undefined),
    }));

    const { generateAlanCard } = await import('../generator/index.js');
    const workDir = path.join(tmpDir, 'workspace-sanitized');
    const result = await generateAlanCard({
      sourceText: 'Luna profile',
      alanConfig: testConfig,
      workspacePath: workDir,
      exportCard: true,
    });

    const expectedSafeName = '../../危険/テスト:foo'
      .replace(
        /[^a-zA-Z0-9_\-\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff]/g,
        '_',
      );

    expect(result.exportedPath).toBe(
      path.join(workDir, `${expectedSafeName}.alan.json`),
    );
    expect(path.dirname(result.exportedPath!)).toBe(workDir);
    expect(fs.existsSync(result.exportedPath!)).toBe(true);
  });

  it('returns the same final card that exportAlanCard reads back from workspace state', async () => {
    vi.resetModules();
    vi.doMock('../generator/extractor.js', () => ({
      extractCharacterFields: vi.fn(async () => ({
        fields: sampleFields,
        stats: { calls: 1, total_input_tokens: 10, total_output_tokens: 10 },
      })),
    }));
    vi.doMock('../generator/wi-generator.js', () => ({
      generateWorldInfo: vi.fn(async () => ({ entries: sampleWI, stats: { calls: 1, total_input_tokens: 10, total_output_tokens: 10 } })),
    }));
    vi.doMock('../generator/greeting-writer.js', () => ({
      writeGreetings: vi.fn(async () => ({ greetings: sampleGreetings, stats: { calls: 1, total_input_tokens: 10, total_output_tokens: 10 } })),
    }));
    vi.doMock('../generator/soul-writer.js', () => ({
      writeSoul: vi.fn(async () => sampleSoul),
    }));
    vi.doMock('../../embedding/backfill.js', () => ({
      backfillEmbeddings: vi.fn(async () => undefined),
    }));

    const { generateAlanCard, generateAlanCardFromFields } = await import('../generator/index.js');
    const workDir = path.join(tmpDir, 'workspace-final-card');
    const result = await generateAlanCard({
      sourceText: 'Luna profile',
      alanConfig: testConfig,
      workspacePath: workDir,
      exportCard: true,
    });

    const exported = exportAlanCard(workDir);
    expect(result.raw_card).toBeDefined();
    expect(result.card).toEqual({
      ...exported,
      compiled_at: result.card.compiled_at,
    });

    const structuredWorkDir = path.join(tmpDir, 'workspace-final-card-structured');
    const structured = await generateAlanCardFromFields({
      fields: sampleFields,
      sourceText: [
        `Name: ${sampleFields.name}`,
        `Description: ${sampleFields.description}`,
        `Personality: ${sampleFields.personality}`,
        `Occupation: ${sampleFields.occupation}`,
        `Scenario: ${sampleFields.scenario}`,
      ].join('\n'),
      alanConfig: testConfig,
      workspacePath: structuredWorkDir,
      exportCard: true,
    });
    const structuredExported = exportAlanCard(structuredWorkDir);
    expect(structured.card).toEqual({
      ...structuredExported,
      compiled_at: structured.card.compiled_at,
    });
  });
});
