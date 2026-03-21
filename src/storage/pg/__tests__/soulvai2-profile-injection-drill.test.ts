import { describe, expect, it } from 'vitest';
import {
  parseProfileInjectionDrillArgs,
  selectProfileInjectionTargets,
} from '../soulvai2-profile-injection-drill.js';

describe('soulvai2 profile injection drill helpers', () => {
  it('defaults to traversing the latest 14 active cards', () => {
    expect(parseProfileInjectionDrillArgs([])).toEqual({
      latestCount: 14,
    });
  });

  it('supports overriding the traversal count', () => {
    expect(parseProfileInjectionDrillArgs(['--latest=6'])).toEqual({
      latestCount: 6,
    });
  });

  it('selects the latest N targets without dropping valid rows', () => {
    const targets = selectProfileInjectionTargets([
      { agent_id: 'a-1', workspace_key: 'ws-1', mode: 'enhanced', card_source: 'import', user_id: 'u-1', email: 'a@example.com', identity_len: 10, soul_len: 20 },
      { agent_id: 'a-2', workspace_key: 'ws-2', mode: 'classic', card_source: 'simple', user_id: 'u-2', email: 'b@example.com', identity_len: 10, soul_len: 20 },
      { agent_id: 'a-3', workspace_key: 'ws-3', mode: 'classic', card_source: 'simple', user_id: 'u-3', email: 'c@example.com', identity_len: 10, soul_len: 20 },
    ], 2);

    expect(targets.map((row) => row.agent_id)).toEqual(['a-1', 'a-2']);
  });
});
