export const SOULVAI2_DIRECT_SCHEMA = 'soulvai2';

const SAFE_TABLE_NAME = /^[a-z][a-z0-9_]*$/;

export function qualifySoulvai2DirectTable(tableName: string): string {
  if (!SAFE_TABLE_NAME.test(tableName)) {
    throw new Error(`Unsafe soulvai2 table name: ${tableName}`);
  }
  return `${SOULVAI2_DIRECT_SCHEMA}.${tableName}`;
}

