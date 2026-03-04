import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../ab-eval.js', () => ({
  runAlanSTComparison: vi.fn(),
}));

import { runAlanSTComparison } from '../ab-eval.js';
import { runAlanSTSuite } from '../suite-eval.js';
import type { CardIndex } from '../types.js';

const mockRunAlanSTComparison = vi.mocked(runAlanSTComparison);

let tmpDir = '';

describe('runAlanSTSuite', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-suite-eval-'));
    mockRunAlanSTComparison.mockReset();
  });

  afterEach(() => {
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = '';
    }
  });

  it('runs multi-scenario suite and writes aggregate artifacts', async () => {
    const index: CardIndex = {
      entries: [
        {
          path: '/tmp/cards/a.json',
          name: 'A',
          format: 'json',
          size: 1200,
          nsfw: false,
          detected_language: 'zh',
          token_estimate: 1000,
          tags: [],
          has_lorebook: true,
          wi_count: 12,
        },
        {
          path: '/tmp/cards/b.json',
          name: 'B',
          format: 'json',
          size: 1300,
          nsfw: false,
          detected_language: 'en',
          token_estimate: 1100,
          tags: [],
          has_lorebook: false,
          wi_count: 0,
        },
        {
          path: '/tmp/cards/c.json',
          name: 'C',
          format: 'json',
          size: 1400,
          nsfw: true,
          detected_language: 'zh',
          token_estimate: 1200,
          tags: [],
          has_lorebook: false,
          wi_count: 0,
        },
      ],
      metadata: {
        scan_date: new Date().toISOString(),
        scan_path: '/tmp/cards',
        total: 3,
        by_language: { zh: 2, en: 1 },
        by_format: { json: 3 },
        errors: 0,
      },
    };

    let seq = 0;
    mockRunAlanSTComparison.mockImplementation(async (config) => {
      seq += 1;
      const key = config.plan.cases[0]?.prompts[0] ?? '';
      const runDir = path.join(config.outputRoot, `ab-mock-${seq}`);
      fs.mkdirSync(runDir, { recursive: true });

      if (key === 'SCENARIO_A') {
        return {
          run_id: `run-${seq}`,
          run_dir: runDir,
          comparison: {
            primary_pass: true,
            primary_failed_axes: [],
            secondary_pass: true,
            secondary_failed_axes: [],
            full: {
              pass: false,
              failed_axes: ['relational_continuity'],
              deltas: {
                perceived_understanding: 0.4,
                reengagement_intent: 0.3,
                relational_continuity: 0.1,
                character_distinctiveness: 0.3,
                non_intrusive_proactivity: 0.1,
                overall: 0.24,
              },
            },
            primary: {
              delta_alan_minus_st: {
                felt_understood: 0.4,
                continue_chat_intent: 0.3,
                character_distinctiveness: 0.3,
                primary_overall: 0.33,
              },
            },
            secondary: {
              delta_alan_minus_st: {
                memory_continuity_correctness: 0.2,
                proactive_timing_naturalness: 0.1,
                suppress_hesitate_realism: 0.1,
                secondary_overall: 0.13,
              },
            },
          },
        } as never;
      }

      return {
        run_id: `run-${seq}`,
        run_dir: runDir,
        comparison: {
          primary_pass: false,
          primary_failed_axes: ['felt_understood'],
          secondary_pass: true,
          secondary_failed_axes: [],
          full: {
            pass: true,
            failed_axes: [],
            deltas: {
              perceived_understanding: -0.1,
              reengagement_intent: 0,
              relational_continuity: 0.2,
              character_distinctiveness: 0.1,
              non_intrusive_proactivity: 0.1,
              overall: 0.06,
            },
          },
          primary: {
            delta_alan_minus_st: {
              felt_understood: -0.1,
              continue_chat_intent: 0,
              character_distinctiveness: 0.1,
              primary_overall: 0,
            },
          },
          secondary: {
            delta_alan_minus_st: {
              memory_continuity_correctness: 0,
              proactive_timing_naturalness: 0.2,
              suppress_hesitate_realism: 0.1,
              secondary_overall: 0.1,
            },
          },
        },
      } as never;
    });

    const suite = await runAlanSTSuite({
      cardIndex: index,
      cardIndexPath: '/tmp/card-index.json',
      outputRoot: tmpDir,
      maxCards: 2,
      targetUrl: 'http://localhost:7088',
      scenarios: [
        { name: 'scenario_a', prompts: ['SCENARIO_A', 'follow-up'] },
        { name: 'scenario_b', prompts: ['SCENARIO_B', 'follow-up'] },
      ],
      includeNsfw: false,
      seed: 20260304,
      alanConfig: { baseUrl: 'http://localhost:7088' },
      stConfig: { baseUrl: 'http://localhost:8000' },
      judgeConfig: { llmBaseUrl: 'http://localhost:9000', consensusCount: 1 },
    });

    expect(mockRunAlanSTComparison).toHaveBeenCalledTimes(2);
    const firstCall = mockRunAlanSTComparison.mock.calls[0]?.[0];
    const secondCall = mockRunAlanSTComparison.mock.calls[1]?.[0];
    expect(firstCall?.plan.cases).toHaveLength(2);
    expect(firstCall?.plan.cases[0]?.prompts[0]).toBe('SCENARIO_A');
    expect(secondCall?.plan.cases[0]?.prompts[0]).toBe('SCENARIO_B');

    expect(suite.selected_cards).toHaveLength(2);
    expect(suite.summary.overall.primary_pass_all).toBe(false);
    expect(suite.summary.overall.secondary_pass_all).toBe(true);
    expect(suite.summary.overall.full_pass_all).toBe(false);
    expect(suite.summary.overall.core_pass_all).toBe(false);
    expect(suite.summary.overall.strict_pass_all).toBe(false);
    expect(suite.summary.failed_scenarios.primary).toEqual(['scenario_b']);
    expect(suite.summary.failed_scenarios.full).toEqual(['scenario_a']);
    expect(suite.summary.mean_delta_alan_minus_st.primary.primary_overall).toBe(0.17);
    expect(fs.existsSync(suite.files.manifest)).toBe(true);
    expect(fs.existsSync(suite.files.summary)).toBe(true);
    expect(fs.existsSync(suite.files.summary_markdown)).toBe(true);
  });
});
