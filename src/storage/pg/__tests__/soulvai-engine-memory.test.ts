import { describe, expect, it, vi } from 'vitest';
import type { CoordinatorEvent } from '../../../coordinator/types.js';
import type { Action } from '../../../types/actions.js';
import {
  ingestUpdateMemoryActions,
  maybeCloseCommitmentFromEvent,
} from '../soulvai-engine.js';

describe('soulvai memory hooks', () => {
  it('auto-closes commitment for user completion event and writes closure episode', () => {
    const autoClose = vi.fn(() => ({
      id: 10,
      content: '提醒我明天面试结束后告诉你',
      due_at: '2026-03-04T10:00:00.000Z',
      status: 'done' as const,
      created_at: '2026-03-03T08:00:00.000Z',
      completed_at: '2026-03-04T11:00:00.000Z',
      source: 'seed',
      last_reminded_at: null,
    }));
    const addEpisode = vi.fn();

    const event: CoordinatorEvent = {
      trigger: 'user_message',
      content: '面试已经结束了，我搞定了。',
      timestamp: '2026-03-04T11:00:00.000Z',
    };

    const closed = maybeCloseCommitmentFromEvent(
      {
        autoCloseCommitmentFromUserMessage: autoClose,
        addEpisode,
      },
      event,
    );

    expect(closed?.status).toBe('done');
    expect(autoClose).toHaveBeenCalledWith(
      '面试已经结束了，我搞定了。',
      { nowIso: '2026-03-04T11:00:00.000Z' },
    );
    expect(addEpisode).toHaveBeenCalledTimes(1);
    const episodeArgs = addEpisode.mock.calls[0] as [string, Record<string, unknown>];
    expect(episodeArgs[0]).toContain('Commitment closed by user confirmation');
    expect(episodeArgs[1].source).toBe('commitment_auto_close');
  });

  it('ingests only non-empty update_memory actions', () => {
    const ingest = vi.fn();
    const actions: Action[] = [
      { type: 'reply', content: 'hello' },
      { type: 'update_memory', content: '用户喜欢散步。' },
      { type: 'update_memory', content: '   ' },
      { type: 'hesitate' },
      { type: 'update_memory', content: '记得下周体检。' },
    ];

    const written = ingestUpdateMemoryActions(
      { ingest },
      actions,
      '2026-03-05T09:00:00.000Z',
    );

    expect(written).toBe(2);
    expect(ingest).toHaveBeenCalledTimes(2);
    expect(ingest).toHaveBeenNthCalledWith(1, '用户喜欢散步。', {
      timestamp: '2026-03-05T09:00:00.000Z',
      source: 'update_memory_action',
    });
    expect(ingest).toHaveBeenNthCalledWith(2, '记得下周体检。', {
      timestamp: '2026-03-05T09:00:00.000Z',
      source: 'update_memory_action',
    });
  });
});
