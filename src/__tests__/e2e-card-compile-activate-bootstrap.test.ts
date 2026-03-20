/**
 * E2E test: card import → compile → activate → bootstrap pipeline.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createTempWorkspace, removeTempWorkspace } from '../testkit/tmp-workspace.js';
import { persistCardData } from '../card-import/mapper.js';
import type { CardData } from '../card-import/mapper.js';
import type { STCardV2 } from '../card-import/types.js';
import { compileWorkspaceToCharacterPackage } from '../character-compilation/compiler.js';
import { applyActivationReadiness, evaluateActivationReadiness } from '../character-compilation/activation.js';
import { createEmptyCharacterPackage } from '../character-compilation/types.js';
import { bootstrapRuntimeStateFromPackage } from '../behavior/state/bootstrap-from-package.js';
import { buildPersonalityProfileFromWorkspace } from '../behavior/state/personality-mapper.js';
import type { RuntimeStateIdentity } from '../behavior/state/types.js';

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

let workspacePath = '';

function writeFile(relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

function readJson(relativePath: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(workspacePath, relativePath), 'utf-8'));
}

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

/* ------------------------------------------------------------------ */
/*  Fixtures                                                          */
/* ------------------------------------------------------------------ */

function makeTestCard(): STCardV2 {
  return {
    name: 'Luna',
    description: 'A cheerful, energetic anime girl who loves stargazing.',
    personality: 'Cheerful, warm, enthusiastic, slightly shy when flustered.',
    scenario: 'You are chatting with {{user}} under a starlit sky.',
    first_mes: 'Hey! Look at that constellation!',
    mes_example: '<START>\n{{user}}: What do you like?\n{{char}}: Stars! And warm cocoa!',
    system_prompt: 'You are Luna, a cheerful stargazer.',
    post_history_instructions: 'Stay in character.',
    extensions: {
      behavioral_engine: {
        schema_version: '1.0',
        emotion_baseline: { joy: 0.6 },
      },
    },
  };
}

const TEST_IDENTITY: RuntimeStateIdentity = {
  tenant_id: 'test-tenant',
  character_id: 'luna',
  user_id: 'test-user',
  session_id: 'test-session',
  domain_profile: 'companion_safe',
};

/* ------------------------------------------------------------------ */
/*  1. CardData 字段完整性                                              */
/* ------------------------------------------------------------------ */

describe('CardData 字段完整性', () => {
  it('personality/scenario 写入 card-data.json', () => {
    workspacePath = createTempWorkspace();
    const card = makeTestCard();
    persistCardData(card, workspacePath, 'en');

    const data = readJson('internal/card-data.json') as CardData;
    expect(data.personality).toBe(card.personality);
    expect(data.scenario).toBe(card.scenario);
  });

  it('system_prompt 缺失时 fallback 到 description+personality+scenario', () => {
    workspacePath = createTempWorkspace();
    const card = makeTestCard();
    card.system_prompt = '';
    persistCardData(card, workspacePath, 'en');

    const data = readJson('internal/card-data.json') as CardData;
    const expected = [card.description, card.personality, card.scenario].filter(Boolean).join('\n\n');
    expect(data.system_prompt).toBe(expected);
  });

  it('behavioral_engine extension 保留', () => {
    workspacePath = createTempWorkspace();
    persistCardData(makeTestCard(), workspacePath, 'en');

    const data = readJson('internal/card-data.json') as CardData;
    expect(data.behavioral_engine).toBeDefined();
    expect(data.behavioral_engine!.schema_version).toBe('1.0');
  });

  it('character_book_meta 保留', () => {
    workspacePath = createTempWorkspace();
    const card = makeTestCard();
    card.character_book = { entries: [], name: 'TestBook', scan_depth: 5 };
    persistCardData(card, workspacePath, 'en');

    const data = readJson('internal/card-data.json') as CardData;
    expect(data.character_book_meta).toBeDefined();
    expect(data.character_book_meta!.name).toBe('TestBook');
    expect(data.character_book_meta!.scan_depth).toBe(5);
  });
});

/* ------------------------------------------------------------------ */
/*  2. CanonicalCharacterPackage 编译                                   */
/* ------------------------------------------------------------------ */

describe('CanonicalCharacterPackage 编译', () => {
  function setupAndCompile() {
    workspacePath = createTempWorkspace();
    const card = makeTestCard();
    persistCardData(card, workspacePath, 'en');
    writeFile('IDENTITY.md', `# Luna\n\n## Description\n\n${card.description}\n\n## Personality\n\n${card.personality}\n`);

    return compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'test-tenant',
      character_id: 'luna',
      source_id: 'test-source',
    });
  }

  it('character_name 来自卡片', () => {
    const pkg = setupAndCompile();
    expect(pkg.character_kernel.character_name).toBe('Luna');
  });

  it('personality_profile 从内容推导', () => {
    const pkg = setupAndCompile();
    const pp = pkg.character_kernel.personality_profile;
    // 'cheerful, warm, enthusiastic' triggers English keyword rule → expressivity up.
    // The card also contains "shy" which triggers +inhibition/−initiative, so the net
    // profile is NOT all-50-defaults. We verify expressivity rose and the profile diverged.
    const allFifty = pp.initiative === 50 && pp.inhibition === 50 && pp.expressivity === 50
      && pp.attachment_need === 50 && pp.boundary_sensitivity === 50 && pp.conflict_reactivity === 50;
    expect(allFifty).toBe(false);
    expect(pp.expressivity).toBeGreaterThan(50);
  });

  it('relationship_seed 默认 safe_default', () => {
    const pkg = setupAndCompile();
    expect(pkg.character_kernel.relationship_seed).toBe('safe_default');
  });

  it('runtime_domain_profile 默认 companion_safe', () => {
    const pkg = setupAndCompile();
    expect(pkg.boundary_and_risk.runtime_domain_profile).toBe('companion_safe');
  });

  it('provenance_map 填充正确来源', () => {
    const pkg = setupAndCompile();
    expect(pkg.provenance_map).toBeDefined();
    const pm = pkg.provenance_map!;
    expect(pm['character_kernel.character_name']).toBeDefined();
    expect(pm['character_kernel.personality_profile']).toBeDefined();
    expect(pm['character_kernel.relationship_seed']).toBeDefined();
    expect(pm['boundary_and_risk.runtime_domain_profile']).toBeDefined();
    expect(pm['boundary_and_risk.boundary_profile']).toBeDefined();
  });
});

/* ------------------------------------------------------------------ */
/*  3. 激活门控                                                        */
/* ------------------------------------------------------------------ */

describe('激活门控', () => {
  it('safe_default seed → activation_ready', () => {
    workspacePath = createTempWorkspace();
    persistCardData(makeTestCard(), workspacePath, 'en');
    writeFile('IDENTITY.md', '# Luna\n\nA cheerful stargazer.');

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'test-tenant',
      character_id: 'luna',
      source_id: 'test-source',
    });

    const activated = applyActivationReadiness(pkg);
    expect(activated.activation_state.lifecycle_state).toBe('activation_ready');
  });

  it('review_required boundary → blocked', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'test-tenant',
      character_id: 'luna',
      source_id: 'test-source',
    });
    pkg.boundary_and_risk.boundary_profile = 'review_required';

    const state = evaluateActivationReadiness(pkg);
    expect(state.lifecycle_state).toBe('blocked');
  });

  it('lifecycle_state 正确转换', () => {
    workspacePath = createTempWorkspace();
    persistCardData(makeTestCard(), workspacePath, 'en');
    writeFile('IDENTITY.md', '# Luna\n\nA cheerful stargazer.');

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'test-tenant',
      character_id: 'luna',
      source_id: 'test-source',
    });

    const activated = applyActivationReadiness(pkg);
    expect(activated.policy_resolution.lifecycle_state).toBe('policy_resolved');
    expect(activated.policy_resolution.activation_ready).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/*  4. RuntimeState 初始化                                              */
/* ------------------------------------------------------------------ */

describe('RuntimeState 初始化', () => {
  function makeActivatedPackage() {
    workspacePath = createTempWorkspace();
    persistCardData(makeTestCard(), workspacePath, 'en');
    writeFile('IDENTITY.md', '# Luna\n\nA cheerful stargazer.');

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'test-tenant',
      character_id: 'luna',
      source_id: 'test-source',
    });
    return applyActivationReadiness(pkg);
  }

  it('identity 字段正确', () => {
    const pkg = makeActivatedPackage();
    const state = bootstrapRuntimeStateFromPackage({ identity: TEST_IDENTITY, pkg });

    expect(state.identity.tenant_id).toBe('test-tenant');
    expect(state.identity.character_id).toBe('luna');
    expect(state.identity.user_id).toBe('test-user');
    expect(state.identity.session_id).toBe('test-session');
  });

  it('personality_profile 从 package 传递', () => {
    const pkg = makeActivatedPackage();
    // Override personality to verify passthrough
    pkg.character_kernel.personality_profile = {
      initiative: 80,
      inhibition: 20,
      expressivity: 90,
      attachment_need: 60,
      boundary_sensitivity: 30,
      conflict_reactivity: 40,
    };

    const state = bootstrapRuntimeStateFromPackage({ identity: TEST_IDENTITY, pkg });
    expect(state.personality_profile.initiative).toBe(80);
    expect(state.personality_profile.expressivity).toBe(90);
    expect(state.personality_profile.inhibition).toBe(20);
  });

  it('relationship_profile 从 seed 派生', () => {
    const pkg = makeActivatedPackage();
    // safe_default seed → trust_score = 55, safety_score = 60
    const state = bootstrapRuntimeStateFromPackage({ identity: TEST_IDENTITY, pkg });

    expect(state.relationship_profile.trust_score).toBe(55);
    expect(state.relationship_profile.safety_score).toBe(60);
  });

  it('creator_adult 域创建 domain_extensions', () => {
    const pkg = makeActivatedPackage();
    pkg.boundary_and_risk.runtime_domain_profile = 'creator_adult';

    const state = bootstrapRuntimeStateFromPackage({
      identity: { ...TEST_IDENTITY, domain_profile: 'creator_adult' },
      pkg,
    });

    expect(state.domain_extensions).toBeDefined();
    expect(state.domain_extensions!.creator_adult).toBeDefined();
    expect(state.domain_extensions!.creator_adult!.intimacy_score).toBe(0);
  });

  it('非 activation_ready 时抛异常', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'test-tenant',
      character_id: 'luna',
      source_id: 'test-source',
    });

    expect(() =>
      bootstrapRuntimeStateFromPackage({ identity: TEST_IDENTITY, pkg }),
    ).toThrow(/activation-ready/);
  });
});

/* ------------------------------------------------------------------ */
/*  5. Personality Mapper                                              */
/* ------------------------------------------------------------------ */

describe('Personality Mapper', () => {
  it('英文卡 "cheerful, energetic" → expressivity/initiative 高', () => {
    workspacePath = createTempWorkspace();
    writeFile('IDENTITY.md', '# TestChar\n\n## Personality\n\ncheerful energetic');

    const profile = buildPersonalityProfileFromWorkspace(workspacePath);
    expect(profile.expressivity).toBeGreaterThan(50);
    expect(profile.initiative).toBeGreaterThan(50);
  });

  it('英文卡 "shy, withdrawn" → inhibition 高, initiative 低', () => {
    workspacePath = createTempWorkspace();
    writeFile('IDENTITY.md', '# TestChar\n\n## Personality\n\nshy withdrawn');

    const profile = buildPersonalityProfileFromWorkspace(workspacePath);
    expect(profile.inhibition).toBeGreaterThan(50);
    expect(profile.initiative).toBeLessThan(50);
  });

  it('中文卡 冷冽 → inhibition 高', () => {
    workspacePath = createTempWorkspace();
    writeFile('IDENTITY.md', '# 测试角色\n\n## Personality\n\n冷冽的性格');

    const profile = buildPersonalityProfileFromWorkspace(workspacePath);
    expect(profile.inhibition).toBeGreaterThan(50);
  });

  it('MBTI preset 覆盖 baseline', () => {
    workspacePath = createTempWorkspace();
    writeFile('IDENTITY.md', '# TestChar\n\nA normal character.');

    const profile = buildPersonalityProfileFromWorkspace(workspacePath, { mbti: 'INFP' });
    expect(profile.initiative).toBe(35);
  });
});

/* ------------------------------------------------------------------ */
/*  6. 错误用例                                                        */
/* ------------------------------------------------------------------ */

describe('错误用例', () => {
  it('畸形卡（缺 name）仍可产出', () => {
    workspacePath = createTempWorkspace();
    const card = makeTestCard();
    card.name = '';
    persistCardData(card, workspacePath, 'en');
    writeFile('IDENTITY.md', '# \n\nA cheerful stargazer.');

    expect(() =>
      compileWorkspaceToCharacterPackage({
        workspace_path: workspacePath,
        tenant_id: 'test-tenant',
        character_id: 'fallback-id',
        source_id: 'test-source',
      }),
    ).not.toThrow();

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'test-tenant',
      character_id: 'fallback-id',
      source_id: 'test-source',
    });
    // Empty name '' is stored in card-data.json; ?? only falls back on null/undefined,
    // so the compiler preserves the empty string. Verify it does not throw.
    expect(typeof pkg.character_kernel.character_name).toBe('string');
  });

  it('空 personality/scenario 处理为 undefined', () => {
    workspacePath = createTempWorkspace();
    const card = makeTestCard();
    card.personality = '';
    card.scenario = '';
    persistCardData(card, workspacePath, 'en');

    const data = readJson('internal/card-data.json') as CardData;
    expect(data.personality).toBeUndefined();
    expect(data.scenario).toBeUndefined();
  });
});
