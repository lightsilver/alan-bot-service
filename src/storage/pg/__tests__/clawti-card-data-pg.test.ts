import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

describe('clawti card data bootstrap', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alanbot-card-bootstrap-'));
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('treats preset.runtime_domain_profile as canonical over agent metadata', async () => {
    clawtiQueryOneMock.mockResolvedValue({
      agent_id: 'agent-1',
      identity: '# Identity',
      soul: '# Soul',
      card_data: { character_name: 'Test' },
      preset: { runtime_domain_profile: 'therapeutic_support' },
      agent_metadata: { domain_profile: 'creator_adult' },
    });

    const { loadClawtiWorkspaceProfile } = await import('../clawti-card-data-pg.js');
    const profile = await loadClawtiWorkspaceProfile('ws-1');

    expect(profile?.domainProfile).toBe('therapeutic_support');
  });

  it('backfills missing domain bootstrap fields on first materialization', async () => {
    clawtiQueryOneMock.mockResolvedValue({
      agent_id: 'agent-2',
      identity: '# Identity',
      soul: '# Soul',
      card_data: { character_name: 'Test' },
      preset: null,
      agent_metadata: null,
    });
    clawtiQueryMock.mockResolvedValue([]);

    const { prepareClawtiCardData } = await import('../clawti-card-data-pg.js');
    const profile = await prepareClawtiCardData(tempDir, 'ws-2');

    expect(profile?.domainProfile).toBe('companion_safe');
    expect(profile?.preset).toEqual({ runtime_domain_profile: 'companion_safe' });
    expect(clawtiQueryMock).toHaveBeenCalledTimes(2);
    expect(String(clawtiQueryMock.mock.calls[0]?.[0]).toLowerCase()).toContain('update clawti.alan_profile');
    expect(String(clawtiQueryMock.mock.calls[1]?.[0]).toLowerCase()).toContain('update clawti.vibe_agent');
    expect(fs.existsSync(path.join(tempDir, 'IDENTITY.md'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'SOUL.md'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'internal', 'card-data.json'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'internal', 'preset.json'))).toBe(true);
  });

  it('mirrors canonical preset domain into agent metadata when metadata is missing', async () => {
    clawtiQueryOneMock.mockResolvedValue({
      agent_id: 'agent-3',
      identity: '# Identity',
      soul: '# Soul',
      card_data: { character_name: 'Test' },
      preset: { runtime_domain_profile: 'companion_safe' },
      agent_metadata: {},
    });
    clawtiQueryMock.mockResolvedValue([]);

    const { loadClawtiWorkspaceProfile } = await import('../clawti-card-data-pg.js');
    const profile = await loadClawtiWorkspaceProfile('ws-3');

    expect(profile?.domainProfile).toBe('companion_safe');
    expect(clawtiQueryMock).toHaveBeenCalledTimes(1);
    expect(String(clawtiQueryMock.mock.calls[0]?.[0]).toLowerCase()).toContain('update clawti.vibe_agent');
  });
});
