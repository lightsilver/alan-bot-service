import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateReport } from '../report-generator.js';

let tmpDir = '';

afterEach(() => {
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = '';
  }
});

describe('report-generator', () => {
  it('renders companion aggregate summary in html report', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-report-'));

    const reportPath = generateReport(
      {
        timestamp: '2026-03-03T00:00:00.000Z',
        config: {},
        results: [
          {
            case_index: 0,
            card_name: 'Test',
            card_path: '/tmp/test.json',
            replies: [
              {
                prompt: 'hi',
                reply: 'hello',
                latency_ms: 120,
                tokens: { input: 10, output: 20 },
              },
            ],
            success: true,
          },
        ],
        companionVerdicts: [
          {
            case_index: 0,
            card_name: 'Test',
            scores: {
              perceived_understanding: 4,
              reengagement_intent: 5,
              relational_continuity: 4,
              character_distinctiveness: 3,
              non_intrusive_proactivity: 5,
            },
            overall: 4.2,
            notes: 'good',
          },
        ],
      },
      tmpDir,
    );

    expect(fs.existsSync(reportPath)).toBe(true);
    const html = fs.readFileSync(reportPath, 'utf-8');
    expect(html).toContain('Companion Scores');
    expect(html).toContain('perceived_understanding');
    expect(html).toContain('4.20');
  });
});
