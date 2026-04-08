import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());
import postgres from 'postgres';

async function main() {
  const db = postgres(
    process.env.ALAN_PG_URL || process.env.CLAWTI_PG_URL || process.env.SOULVAI_PG_URL || process.env.DATABASE_URL!,
    { ssl: 'prefer' }
  );
  const traceId = '13ff6ab4-bf41-49dd-b067-936327009949';
  const rows = await db`
    select trace_id, workspace_key, record::text as record
    from soulvai2.alan_observability_trace
    where trace_id = ${traceId}
    limit 1
  `;
  console.log(JSON.stringify(rows, null, 2));
  await db.end();
}
main().catch((err) => { console.error(err); process.exit(1); });
