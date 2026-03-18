import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createTempWorkspace, removeTempWorkspace } from '../testkit/tmp-workspace.js';
import { importCard } from '../card-import/index.js';
import { parseCardFile } from '../card-import/png-parser.js';
import type { CardData } from '../card-import/mapper.js';
import { compileWorkspaceToCharacterPackage } from '../character-compilation/compiler.js';
import { applyActivationReadiness } from '../character-compilation/activation.js';
import { bootstrapRuntimeStateFromPackage } from '../behavior/state/bootstrap-from-package.js';
import { buildPersonalityProfileFromWorkspace } from '../behavior/state/personality-mapper.js';
import type { RuntimeStateIdentity } from '../behavior/state/types.js';

const LUCY_CARD = path.resolve(import.meta.dirname, '../../e2e-results/lucy-edgerunner.png');
const WITCHER_CARD = path.resolve(import.meta.dirname, '../../e2e-results/witcher3.png');

describe('Real card import E2E', () => {
  let workspacePath = '';

  function readJson(relativePath: string): unknown {
    return JSON.parse(fs.readFileSync(path.join(workspacePath, relativePath), 'utf-8'));
  }

  afterEach(() => {
    if (workspacePath) {
      removeTempWorkspace(workspacePath);
      workspacePath = '';
    }
  });

  describe('PNG parsing', () => {
    it('parses Lucy card from PNG', () => {
      const card = parseCardFile(LUCY_CARD);
      expect(card.name).toBe('露西2');
      expect(card.description.length).toBeGreaterThan(1000);
      expect(card.personality).toBe('');
      expect(card.scenario).toBe('');
    });

    it('parses Witcher3 card from PNG', () => {
      const card = parseCardFile(WITCHER_CARD);
      expect(card.name).toBe('巫师3');
      expect(card.description.length).toBeGreaterThan(100);
      expect(card.first_mes.length).toBeGreaterThan(5000);
      expect(card.character_book?.entries?.length).toBe(113);
    });
  });

  describe('importCard pipeline — Lucy', () => {
    it('imports Lucy card and creates correct workspace files', async () => {
      workspacePath = createTempWorkspace();
      const result = await importCard(LUCY_CARD, workspacePath);

      expect(result.detected_language).toBe('zh');
      expect(result.wi_count).toBeGreaterThanOrEqual(17);
      expect(result.report.wi_total_in_card).toBe(18);

      expect(fs.existsSync(path.join(workspacePath, 'IDENTITY.md'))).toBe(true);
      expect(fs.existsSync(path.join(workspacePath, 'internal/card-data.json'))).toBe(true);
      expect(fs.existsSync(path.join(workspacePath, 'internal/greetings.json'))).toBe(true);
      expect(fs.existsSync(path.join(workspacePath, 'internal/extensions.json'))).toBe(true);

      const cardData = readJson('internal/card-data.json') as CardData;
      expect(cardData.character_name).toBe('露西2');
      expect(cardData.system_prompt.length).toBeGreaterThan(1000);
      expect(cardData.personality).toBeUndefined();
      expect(cardData.scenario).toBeUndefined();

      const identity = fs.readFileSync(path.join(workspacePath, 'IDENTITY.md'), 'utf-8');
      expect(identity).toContain('露西');

      const greetings = readJson('internal/greetings.json') as string[];
      expect(greetings.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('importCard pipeline — Witcher3', () => {
    it('imports Witcher3 card and creates correct workspace files', async () => {
      workspacePath = createTempWorkspace();
      const result = await importCard(WITCHER_CARD, workspacePath);

      expect(result.detected_language).toBe('zh');
      expect(result.wi_count).toBeGreaterThan(0);

      const cardData = readJson('internal/card-data.json') as CardData;
      expect(cardData.character_name).toBe('巫师3');
      expect(cardData.system_prompt.length).toBeGreaterThan(100);
      expect(cardData.personality).toBeUndefined();
      expect(cardData.scenario).toBeUndefined();
    });
  });

  describe('compile → activate → bootstrap — Lucy', () => {
    it('compiles Lucy workspace to character package', async () => {
      workspacePath = createTempWorkspace();
      await importCard(LUCY_CARD, workspacePath);

      const pkg = compileWorkspaceToCharacterPackage({
        workspace_path: workspacePath,
        tenant_id: 'test-tenant',
        character_id: 'lucy',
        source_id: 'e2e-test',
      });

      expect(pkg.character_kernel.character_name).toBe('露西2');
      expect(pkg.character_kernel.relationship_seed).toBe('safe_default');
      expect(pkg.boundary_and_risk.runtime_domain_profile).toBe('companion_safe');

      const pp = pkg.character_kernel.personality_profile;
      expect(pp).toBeDefined();
    });

    it('activates and bootstraps Lucy runtime state', async () => {
      workspacePath = createTempWorkspace();
      await importCard(LUCY_CARD, workspacePath);

      const pkg = compileWorkspaceToCharacterPackage({
        workspace_path: workspacePath,
        tenant_id: 'test-tenant',
        character_id: 'lucy',
        source_id: 'e2e-test',
      });

      const activated = applyActivationReadiness(pkg);
      expect(activated.activation_state.lifecycle_state).toBe('activation_ready');

      const identity: RuntimeStateIdentity = {
        tenant_id: 'test-tenant',
        character_id: 'lucy',
        user_id: 'test-user',
        session_id: 'test-session',
        domain_profile: 'companion_safe',
      };

      const state = bootstrapRuntimeStateFromPackage({ identity, pkg: activated });
      expect(state.identity.character_id).toBe('lucy');
      expect(state.personality_profile).toBeDefined();
      expect(state.relationship_profile.trust_score).toBe(55);
    });
  });

  describe('compile → activate → bootstrap — Witcher3', () => {
    it('compiles Witcher3 workspace to character package', async () => {
      workspacePath = createTempWorkspace();
      await importCard(WITCHER_CARD, workspacePath);

      const pkg = compileWorkspaceToCharacterPackage({
        workspace_path: workspacePath,
        tenant_id: 'test-tenant',
        character_id: 'witcher3',
        source_id: 'e2e-test',
      });

      expect(pkg.character_kernel.character_name).toBe('巫师3');
    });

    it('activates and bootstraps Witcher3 runtime state', async () => {
      workspacePath = createTempWorkspace();
      await importCard(WITCHER_CARD, workspacePath);

      const pkg = compileWorkspaceToCharacterPackage({
        workspace_path: workspacePath,
        tenant_id: 'test-tenant',
        character_id: 'witcher3',
        source_id: 'e2e-test',
      });

      const activated = applyActivationReadiness(pkg);
      expect(activated.activation_state.lifecycle_state).toBe('activation_ready');

      const identity: RuntimeStateIdentity = {
        tenant_id: 'test-tenant',
        character_id: 'witcher3',
        user_id: 'test-user',
        session_id: 'test-session',
        domain_profile: 'companion_safe',
      };

      const state = bootstrapRuntimeStateFromPackage({ identity, pkg: activated });
      expect(state.identity.character_id).toBe('witcher3');
      expect(state.personality_profile).toBeDefined();
    });
  });

  describe('personality profile inference from card description', () => {
    it('Lucy description triggers keyword rules', async () => {
      workspacePath = createTempWorkspace();
      await importCard(LUCY_CARD, workspacePath);

      const profile = buildPersonalityProfileFromWorkspace(workspacePath);
      expect(profile).toBeDefined();
      expect(typeof profile.initiative).toBe('number');
      expect(profile.inhibition).toBeGreaterThan(50);
      expect(profile.boundary_sensitivity).toBeGreaterThan(50);
    });
  });
});
