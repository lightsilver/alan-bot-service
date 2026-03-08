import { describe, expect, it } from 'vitest';
import { mergeUserTurnBatch } from '../turn-assembler.js';

const BASE_TIME = '2026-03-07T10:00:00.000Z';

describe('turn assembler', () => {
  it('merges rapid consecutive user messages into one semantic turn', () => {
    const merged = mergeUserTurnBatch([
      {
        type: 'user_message',
        content: '哦',
        timestamp: BASE_TIME,
      },
      {
        type: 'user_message',
        content: '刚才有点事',
        timestamp: '2026-03-07T10:00:05.000Z',
      },
      {
        type: 'user_message',
        content: '别生气',
        timestamp: '2026-03-07T10:00:10.000Z',
      },
    ]);

    expect(merged.first_arrival_at).toBe(BASE_TIME);
    expect(merged.last_arrival_at).toBe('2026-03-07T10:00:10.000Z');
    expect(merged.fragments).toHaveLength(3);
    expect(merged.merged_content).toContain('哦');
    expect(merged.merged_content).toContain('别生气');
  });

  it('returns the original event when only one fragment exists', () => {
    const merged = mergeUserTurnBatch([
      {
        type: 'user_message',
        content: '你好呀',
        timestamp: BASE_TIME,
      },
    ]);

    expect(merged.merged_content).toBe('你好呀');
    expect(merged.fragments).toHaveLength(1);
  });
});
