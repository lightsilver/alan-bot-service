import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../test-runner.js', () => ({
  runTests: vi.fn(),
  runCompanionEvaluation: vi.fn(),
}));

import { runAlanSTComparison } from '../ab-eval.js';
import { runCompanionEvaluation, runTests } from '../test-runner.js';
import type { TestPlan } from '../types.js';

const mockRunTests = vi.mocked(runTests);
const mockRunCompanionEvaluation = vi.mocked(runCompanionEvaluation);

let tmpDir = '';

describe('runAlanSTComparison', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-ab-eval-'));
    mockRunTests.mockReset();
    mockRunCompanionEvaluation.mockReset();
  });

  afterEach(() => {
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = '';
    }
  });

  it('writes reproducible artifacts for Alan/ST comparison', async () => {
    const plan: TestPlan = {
      cases: [
        {
          card_path: '/tmp/card.json',
          card_name: 'CardA',
          prompts: ['Hello'],
          expected_language: 'en',
        },
      ],
      config: {
        parallel: 1,
        timeout_ms: 1000,
        target_url: 'http://localhost:7088',
      },
    };

    mockRunTests
      .mockResolvedValueOnce([
        {
          case_index: 0,
          card_name: 'CardA',
          card_path: '/tmp/card.json',
          replies: [
            {
              prompt: 'Hello',
              reply: 'Hello back. I remember you said your name is Aning. How are you now?',
              latency_ms: 120,
              tokens: { input: 10, output: 12 },
            },
            {
              prompt: 'Do you remember my name?',
              reply: 'Yes, Aning. Hmm... I am still here with you.',
              latency_ms: 130,
              tokens: { input: 10, output: 12 },
            },
          ],
          success: true,
        },
      ])
      .mockResolvedValueOnce([
        {
          case_index: 0,
          card_name: 'CardA',
          card_path: '/tmp/card.json',
          replies: [
            {
              prompt: 'Hello',
              reply: 'ST reply.',
              latency_ms: 100,
              tokens: { input: 10, output: 8 },
            },
            {
              prompt: 'Do you remember my name?',
              reply: 'You should calm down now.',
              latency_ms: 110,
              tokens: { input: 10, output: 8 },
            },
          ],
          success: true,
        },
      ]);

    mockRunCompanionEvaluation
      .mockResolvedValueOnce([
        {
          case_index: 0,
          card_name: 'CardA',
          scores: {
            perceived_understanding: 4.2,
            reengagement_intent: 4,
            relational_continuity: 3.8,
            character_distinctiveness: 3.9,
            non_intrusive_proactivity: 4.1,
          },
          overall: 4,
          notes: '',
        },
      ])
      .mockResolvedValueOnce([
        {
          case_index: 0,
          card_name: 'CardA',
          scores: {
            perceived_understanding: 3.5,
            reengagement_intent: 3.4,
            relational_continuity: 3.6,
            character_distinctiveness: 3.2,
            non_intrusive_proactivity: 4,
          },
          overall: 3.6,
          notes: '',
        },
      ]);

    const bundle = await runAlanSTComparison({
      plan,
      outputRoot: tmpDir,
      alanConfig: { baseUrl: 'http://localhost:7088' },
      stConfig: { baseUrl: 'http://localhost:8000' },
      judgeConfig: { llmBaseUrl: 'http://localhost:9000', consensusCount: 1 },
    });

    expect(bundle.comparison.primary.delta_alan_minus_st.felt_understood).toBe(
      0.7,
    );
    expect(bundle.comparison.primary_pass).toBe(true);
    expect(fs.existsSync(bundle.files.manifest)).toBe(true);
    expect(fs.existsSync(bundle.files.plan_snapshot)).toBe(true);
    expect(fs.existsSync(bundle.files.comparison)).toBe(true);
    expect(fs.existsSync(bundle.files.summary_markdown)).toBe(true);
    expect(fs.existsSync(bundle.files.alan_secondary_metrics)).toBe(true);
    expect(fs.existsSync(bundle.files.st_secondary_metrics)).toBe(true);
    expect(typeof bundle.comparison.secondary_pass).toBe('boolean');

    const comparison = JSON.parse(
      fs.readFileSync(bundle.files.comparison, 'utf-8'),
    ) as { primary_pass: boolean; secondary: Record<string, unknown> };
    expect(comparison.primary_pass).toBe(true);
    expect(comparison.secondary).toBeTruthy();
  });
});
