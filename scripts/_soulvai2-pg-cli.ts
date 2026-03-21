import { resolveClawtiSchemaName } from '../src/storage/pg/clawti-pool.js';
import { applyLocalRegressionPgEnv } from '../src/testing/local-regression-context.js';

export function resolveSoulvai2CliConfig(): {
  connectionString: string;
  schema: string;
} {
  const connectionString = applyLocalRegressionPgEnv();
  return {
    connectionString,
    schema: resolveClawtiSchemaName(connectionString),
  };
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function qualifiedTable(schema: string, table: string): string {
  return `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
}
