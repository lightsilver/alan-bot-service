import { describe, expect, it } from 'vitest';
import {
  SOULVAI2_DIRECT_SCHEMA,
  qualifySoulvai2DirectTable,
} from '../soulvai2-direct-schema';

describe('soulvai2 direct schema helper', () => {
  it('qualifies table names under the soulvai2 schema', () => {
    expect(SOULVAI2_DIRECT_SCHEMA).toBe('soulvai2');
    expect(qualifySoulvai2DirectTable('alan_private_memory_facts')).toBe(
      'soulvai2.alan_private_memory_facts',
    );
    expect(qualifySoulvai2DirectTable('alan_collective_snapshot')).toBe(
      'soulvai2.alan_collective_snapshot',
    );
  });

  it('rejects unsafe table names', () => {
    expect(() => qualifySoulvai2DirectTable('alan_private_memory_facts;drop table x')).toThrow(
      'Unsafe soulvai2 table name',
    );
    expect(() => qualifySoulvai2DirectTable('soulvai2.alan_private_memory_facts')).toThrow(
      'Unsafe soulvai2 table name',
    );
  });
});

