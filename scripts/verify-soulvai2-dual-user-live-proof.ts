import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Client } from 'pg';
import { applyRepoLocalEnv } from '../src/testing/local-env.js';
import { resolveClawtiSchemaName } from '../src/storage/pg/clawti-pool.js';
import { ClawtiStructuredMemoryPgStore } from '../src/storage/pg/clawti-memory-pg.js';
import { setClawtiProactiveTyping, getClawtiProactiveRuntimeState } from '../src/storage/pg/proactive-pg.js';
import { ClawtiEngine } from '../src/storage/pg/clawti-engine.js';
import { loadConfig } from '../src/server/config.js';

type Candidate = {
  agent_id: string;
  workspace_key: string;
  user_ids: string[];
};

type ServerHandle = {
  child: ChildProcessWithoutNullStreams;
  logs: () => string;
};

const repoRoot = process.cwd();
applyRepoLocalEnv({ repoRoot });

function requirePgUrl(): string {
  const url = process.env.CLAWTI_PG_URL?.trim()
    || process.env.ALAN_PG_URL?.trim()
    || process.env.SOULVAI_PG_URL?.trim();
  if (!url) {
    throw new Error('Missing CLAWTI_PG_URL/ALAN_PG_URL/SOULVAI_PG_URL');
  }
  return url;
}

function parseArgs(argv: string[]) {
  let port = Number(process.env.ALAN_DUAL_USER_PROOF_PORT ?? 7203);
  let workspaceRoot = path.join(repoRoot, '.tmp-soulvai2-dual-user-live-proof');
  let agentId: string | undefined;
  let workspaceKey: string | undefined;
  let userA: string | undefined;
  let userB: string | undefined;

  for (const arg of argv) {
    if (arg.startsWith('--port=')) {
      port = Number.parseInt(arg.slice('--port='.length), 10);
      continue;
    }
    if (arg.startsWith('--workspace-root=')) {
      workspaceRoot = path.resolve(arg.slice('--workspace-root='.length));
      continue;
    }
    if (arg.startsWith('--agent-id=')) {
      agentId = arg.slice('--agent-id='.length).trim() || undefined;
      continue;
    }
    if (arg.startsWith('--workspace-key=')) {
      workspaceKey = arg.slice('--workspace-key='.length).trim() || undefined;
      continue;
    }
    if (arg.startsWith('--user-a=')) {
      userA = arg.slice('--user-a='.length).trim() || undefined;
      continue;
    }
    if (arg.startsWith('--user-b=')) {
      userB = arg.slice('--user-b='.length).trim() || undefined;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!Number.isFinite(port) || port <= 0) {
    throw new Error(`Invalid --port: ${port}`);
  }

  return {
    port,
    workspaceRoot,
    agentId,
    workspaceKey,
    userA,
    userB,
  };
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function tableRef(schema: string, table: string): string {
  return `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth(baseUrl: string): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 45_000) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // Ignore and retry.
    }
    await sleep(500);
  }
  throw new Error('server health timeout');
}

function startServer(input: {
  port: number;
  workspaceRoot: string;
  serviceKey: string;
}): ServerHandle {
  const child = spawn('npx', ['tsx', 'src/server/index.ts'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      ALAN_PORT: String(input.port),
      ALAN_WORKSPACE_ROOT: input.workspaceRoot,
      ALAN_WORKSPACE: input.workspaceRoot,
      ALAN_SERVICE_KEY: input.serviceKey,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const chunks: string[] = [];
  child.stdout.on('data', (buf) => chunks.push(buf.toString('utf-8')));
  child.stderr.on('data', (buf) => chunks.push(`[stderr] ${buf.toString('utf-8')}`));

  return {
    child,
    logs: () => chunks.join(''),
  };
}

async function stopServer(child: ChildProcessWithoutNullStreams | null): Promise<void> {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => child.once('exit', () => resolve()));
}

async function apiRequest<T>(input: {
  baseUrl: string;
  serviceKey: string;
  pathname: string;
  body?: unknown;
}): Promise<T> {
  const response = await fetch(`${input.baseUrl}${input.pathname}`, {
    method: input.body === undefined ? 'GET' : 'POST',
    headers: {
      'x-service-key': input.serviceKey,
      ...(input.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: input.body === undefined ? undefined : JSON.stringify(input.body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${input.pathname} failed ${response.status}: ${text}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

function resolveMemoryScopeKey(workspaceKey: string, userId: string): string {
  return `${workspaceKey}::user:${encodeURIComponent(userId)}`;
}

async function seedMemory(input: {
  workspaceKey: string;
  userId: string;
  factKey: string;
  factValue: string;
  episode: string;
  affective: string;
  commitment: string;
  tag: string;
}): Promise<void> {
  const store = new ClawtiStructuredMemoryPgStore(
    resolveMemoryScopeKey(input.workspaceKey, input.userId),
  );
  await store.preload();
  const nowIso = new Date().toISOString();
  store.upsertFact(input.factKey, input.factValue, {
    updatedAt: nowIso,
    source: `dual-user-live-proof:${input.tag}`,
  });
  store.addEpisode(input.episode, {
    createdAt: nowIso,
    source: `dual-user-live-proof:${input.tag}`,
    tags: [input.tag, 'dual-user-live-proof'],
  });
  store.addAffectiveTrace('joy', input.affective, {
    createdAt: nowIso,
    source: `dual-user-live-proof:${input.tag}`,
  });
  store.addCommitment(input.commitment, {
    createdAt: nowIso,
    source: `dual-user-live-proof:${input.tag}`,
  });
  for (let index = 0; index < 30; index += 1) {
    await Promise.resolve();
  }
}

async function selectCandidate(client: Client, schema: string): Promise<Candidate> {
  const result = await client.query<{
    agent_id: string;
    workspace_key: string;
    user_id: string;
  }>(
    `
      with ranked_agents as (
        select
          a.id as agent_id,
          a.workspace_key,
          count(distinct vc.user_id) as distinct_users,
          count(distinct vc.user_id) filter (where vc.user_id like 'guest_%') as guest_users,
          max(vm.created_at) as last_message_at
        from ${tableRef(schema, 'vibe_agent')} a
        join ${tableRef(schema, 'vibe_conversation')} vc
          on vc.agent_id = a.id and vc.status = 'active'
        join ${tableRef(schema, 'vibe_message')} vm
          on vm.conversation_id = vc.id
        join ${tableRef(schema, 'alan_profile')} p
          on p.workspace_key = a.workspace_key
        where a.status = 'active'
          and p.identity is not null
          and p.soul is not null
          and p.card_data is not null
        group by a.id, a.workspace_key
        having count(distinct vc.user_id) >= 2
        order by guest_users desc, last_message_at desc
        limit 1
      )
      select ra.agent_id, ra.workspace_key, vc.user_id
      from ranked_agents ra
      join ${tableRef(schema, 'vibe_conversation')} vc
        on vc.agent_id = ra.agent_id and vc.status = 'active'
      group by ra.agent_id, ra.workspace_key, vc.user_id
      order by (vc.user_id like 'guest_%') desc, vc.user_id asc
    `,
  );

  if (result.rows.length < 2) {
    throw new Error('No active soulvai2 agent with at least two distinct chat users was found');
  }

  const { agent_id, workspace_key } = result.rows[0];
  return {
    agent_id,
    workspace_key,
    user_ids: result.rows.slice(0, 2).map((row) => row.user_id),
  };
}

async function queryMarkerRows(client: Client, schema: string, input: {
  workspaceKey: string;
  userA: string;
  userB: string;
  proactiveA: string;
  proactiveB: string;
  factAKey: string;
  factBKey: string;
  episodeA: string;
  episodeB: string;
  affectiveA: string;
  affectiveB: string;
  commitmentA: string;
  commitmentB: string;
}) {
  return client.query<{
    table_name: string;
    user_id: string;
    marker: string | null;
  }>(
    `
      with targets as (
        select 'fault'::text as table_name, user_id, state->>'force_reply_text' as marker
        from ${tableRef(schema, 'alan_private_fault_state')}
        where workspace_key = $1 and user_id in ($2, $3)
        union all
        select 'emotion', user_id,
               case when snapshot ? 'impulse_text' then 'has_impulse_text' else 'missing_impulse_text' end
        from ${tableRef(schema, 'alan_private_emotion')}
        where workspace_key = $1 and user_id in ($2, $3)
        union all
        select 'behavior', user_id, schema_version::text
        from ${tableRef(schema, 'alan_behavior_state')}
        where workspace_key = $1 and user_id in ($2, $3)
        union all
        select 'goal', user_id, state->'active'->>'primary_goal_id'
        from ${tableRef(schema, 'alan_goal_user_state')}
        where workspace_key = $1 and user_id in ($2, $3)
        union all
        select 'proactive_runtime', user_id, coalesce(state->>'is_typing', 'null')
        from ${tableRef(schema, 'alan_proactive_user_runtime')}
        where workspace_key = $1 and user_id in ($2, $3)
        union all
        select 'proactive_message', user_id, content
        from ${tableRef(schema, 'alan_proactive_user_messages')}
        where workspace_key = $1 and user_id in ($2, $3) and content in ($4, $5)
        union all
        select 'memory_fact', user_id, key || ':' || value
        from ${tableRef(schema, 'alan_private_memory_facts')}
        where workspace_key = $1 and user_id in ($2, $3) and key in ($6, $7)
        union all
        select 'memory_episode', user_id, summary
        from ${tableRef(schema, 'alan_private_memory_episodes')}
        where workspace_key = $1 and user_id in ($2, $3) and summary in ($8, $9)
        union all
        select 'memory_affective', user_id, summary
        from ${tableRef(schema, 'alan_private_memory_affective_traces')}
        where workspace_key = $1 and user_id in ($2, $3) and summary in ($10, $11)
        union all
        select 'memory_commitment', user_id, content
        from ${tableRef(schema, 'alan_private_memory_commitments')}
        where workspace_key = $1 and user_id in ($2, $3) and content in ($12, $13)
      )
      select * from targets order by table_name, user_id, marker
    `,
    [
      input.workspaceKey,
      input.userA,
      input.userB,
      input.proactiveA,
      input.proactiveB,
      input.factAKey,
      input.factBKey,
      input.episodeA,
      input.episodeB,
      input.affectiveA,
      input.affectiveB,
      input.commitmentA,
      input.commitmentB,
    ],
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const connectionString = requirePgUrl();
  const schema = resolveClawtiSchemaName(connectionString);
  const serviceKey = process.env.ALAN_SERVICE_KEY?.trim()
    || process.env.CLAWTI_SERVICE_KEY?.trim()
    || process.env.SOULVAI_SERVICE_KEY?.trim();
  if (!serviceKey) {
    throw new Error('Missing ALAN_SERVICE_KEY/CLAWTI_SERVICE_KEY/SOULVAI_SERVICE_KEY');
  }
  const client = new Client({ connectionString });
  await client.connect();

  let serverA: ServerHandle | null = null;
  let serverB: ServerHandle | null = null;

  try {
    const candidate = args.agentId && args.workspaceKey && args.userA && args.userB
      ? {
          agent_id: args.agentId,
          workspace_key: args.workspaceKey,
          user_ids: [args.userA, args.userB],
        }
      : await selectCandidate(client, schema);

    const [userA, userB] = candidate.user_ids;
    const workspaceKey = candidate.workspace_key;
    const characterId = candidate.agent_id;

    const baseUrl = `http://127.0.0.1:${args.port}`;

    const goalAId = `proof_goal_a_${Date.now().toString(36)}`;
    const goalBId = `proof_goal_b_${Date.now().toString(36)}`;
    const msgA = `[dual-user-live-proof] chat-A ${Date.now().toString(36)}`;
    const msgB = `[dual-user-live-proof] chat-B ${Date.now().toString(36)}`;
    const cannedA = `[dual-user-live-proof] canned-A ${Date.now().toString(36)}`;
    const cannedB = `[dual-user-live-proof] canned-B ${Date.now().toString(36)}`;
    const proactiveA = `proactive-A-${Date.now().toString(36)}`;
    const proactiveB = `proactive-B-${Date.now().toString(36)}`;
    const factAKey = `proof.userA.name.${Date.now().toString(36)}`;
    const factBKey = `proof.userB.name.${Date.now().toString(36)}`;
    const factAValue = `userA-name-${Date.now().toString(36)}`;
    const factBValue = `userB-name-${Date.now().toString(36)}`;
    const episodeA = `episode-userA-${Date.now().toString(36)}`;
    const episodeB = `episode-userB-${Date.now().toString(36)}`;
    const affectiveA = `affective-userA-${Date.now().toString(36)}`;
    const affectiveB = `affective-userB-${Date.now().toString(36)}`;
    const commitmentA = `commitment-userA-${Date.now().toString(36)}`;
    const commitmentB = `commitment-userB-${Date.now().toString(36)}`;

    fs.rmSync(args.workspaceRoot, { recursive: true, force: true });
    serverA = startServer({
      port: args.port,
      workspaceRoot: args.workspaceRoot,
      serviceKey,
    });
    await waitForHealth(baseUrl);

    await apiRequest({
      baseUrl,
      serviceKey,
      pathname: '/api/v1/testing/reply-mode',
      body: {
        product: 'soulvai2',
        workspace_key: workspaceKey,
        character_id: characterId,
        user_id: userA,
        mode: 'force_canned',
        canned_text: cannedA,
      },
    });
    await apiRequest({
      baseUrl,
      serviceKey,
      pathname: '/api/v1/testing/reply-mode',
      body: {
        product: 'soulvai2',
        workspace_key: workspaceKey,
        character_id: characterId,
        user_id: userB,
        mode: 'force_canned',
        canned_text: cannedB,
      },
    });

    const [chatA, chatB] = await Promise.all([
      apiRequest<{ reply: string }>({
        baseUrl,
        serviceKey,
        pathname: '/soulvai2/chat',
        body: {
          workspace_key: workspaceKey,
          character_id: characterId,
          user_id: userA,
          message: msgA,
        },
      }),
      apiRequest<{ reply: string }>({
        baseUrl,
        serviceKey,
        pathname: '/soulvai2/chat',
        body: {
          workspace_key: workspaceKey,
          character_id: characterId,
          user_id: userB,
          message: msgB,
        },
      }),
    ]);
    assert(chatA.reply === cannedA, `chatA reply mismatch: ${chatA.reply}`);
    assert(chatB.reply === cannedB, `chatB reply mismatch: ${chatB.reply}`);

    const engine = new ClawtiEngine(loadConfig());
    await engine.saveGoalConfig({
      workspace_key: workspaceKey,
      raw: {
        purchase_window_days: 7,
        baseline: { primary_goal_id: goalAId },
        goals: {
          [goalAId]: {
            title: 'Proof Goal A',
            description: 'dual-user-live-proof A',
            success_criteria: ['a'],
          },
          [goalBId]: {
            title: 'Proof Goal B',
            description: 'dual-user-live-proof B',
            success_criteria: ['b'],
          },
        },
      },
    });

    const [goalStateA, goalStateB] = await Promise.all([
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: '/api/v1/goals/mission',
        body: {
          product: 'soulvai2',
          workspace_key: workspaceKey,
          character_id: characterId,
          user_id: userA,
          primary_goal_id: goalAId,
        },
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: '/api/v1/goals/mission',
        body: {
          product: 'soulvai2',
          workspace_key: workspaceKey,
          character_id: characterId,
          user_id: userB,
          primary_goal_id: goalBId,
        },
      }),
    ]);
    assert(goalStateA.ok === true, 'goalStateA mission call failed');
    assert(goalStateB.ok === true, 'goalStateB mission call failed');

    const [goalA, goalB] = await Promise.all([
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/goals/state?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userA}`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/goals/state?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userB}`,
      }),
    ]);
    assert(goalA.data.active?.primary_goal_id === goalAId, 'goalA user scope mismatch');
    assert(goalB.data.active?.primary_goal_id === goalBId, 'goalB user scope mismatch');

    await apiRequest({
      baseUrl,
      serviceKey,
      pathname: '/api/v1/proactive/messages',
      body: {
        product: 'soulvai2',
        workspace_key: workspaceKey,
        character_id: characterId,
        user_id: userA,
        content: proactiveA,
      },
    });
    await apiRequest({
      baseUrl,
      serviceKey,
      pathname: '/api/v1/proactive/messages',
      body: {
        product: 'soulvai2',
        workspace_key: workspaceKey,
        character_id: characterId,
        user_id: userB,
        content: proactiveB,
      },
    });

    const [proMsgsA, proMsgsB] = await Promise.all([
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/proactive/messages?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userA}&limit=10`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/proactive/messages?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userB}&limit=10`,
      }),
    ]);
    const listA = (proMsgsA.data.messages ?? []).map((item: any) => item.content);
    const listB = (proMsgsB.data.messages ?? []).map((item: any) => item.content);
    assert(listA.includes(proactiveA) && !listA.includes(proactiveB), 'proactive A leaked');
    assert(listB.includes(proactiveB) && !listB.includes(proactiveA), 'proactive B leaked');

    await setClawtiProactiveTyping({
      workspace_key: workspaceKey,
      user_id: userA,
      typing: true,
    });
    await setClawtiProactiveTyping({
      workspace_key: workspaceKey,
      user_id: userB,
      typing: false,
    });
    const [runtimeA, runtimeB] = await Promise.all([
      getClawtiProactiveRuntimeState(workspaceKey, userA),
      getClawtiProactiveRuntimeState(workspaceKey, userB),
    ]);
    assert(runtimeA.is_typing === true, 'proactive runtime A mismatch');
    assert(runtimeB.is_typing === false, 'proactive runtime B mismatch');

    await seedMemory({
      workspaceKey,
      userId: userA,
      factKey: factAKey,
      factValue: factAValue,
      episode: episodeA,
      affective: affectiveA,
      commitment: commitmentA,
      tag: 'userA',
    });
    await seedMemory({
      workspaceKey,
      userId: userB,
      factKey: factBKey,
      factValue: factBValue,
      episode: episodeB,
      affective: affectiveB,
      commitment: commitmentB,
      tag: 'userB',
    });

    const [memA, memB] = await Promise.all([
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/memory/snapshot?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userA}&fact_limit=20&episode_limit=20&affective_limit=20&commitment_limit=20&include_expired_facts=true`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/memory/snapshot?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userB}&fact_limit=20&episode_limit=20&affective_limit=20&commitment_limit=20&include_expired_facts=true`,
      }),
    ]);
    const factsA = (memA.data.facts ?? []).map((item: any) => `${item.key}:${item.value}`);
    const factsB = (memB.data.facts ?? []).map((item: any) => `${item.key}:${item.value}`);
    const episodesA = (memA.data.episodes ?? []).map((item: any) => item.summary);
    const episodesB = (memB.data.episodes ?? []).map((item: any) => item.summary);
    const affectiveAList = (memA.data.affective ?? []).map((item: any) => item.summary);
    const affectiveBList = (memB.data.affective ?? []).map((item: any) => item.summary);
    const commitmentsAList = (memA.data.commitments ?? []).map((item: any) => item.content);
    const commitmentsBList = (memB.data.commitments ?? []).map((item: any) => item.content);
    assert(
      factsA.some((item: string) => item.includes(`${factAKey}:${factAValue}`))
      && !factsA.some((item: string) => item.includes(factBValue)),
      'memory facts leaked for A',
    );
    assert(
      factsB.some((item: string) => item.includes(`${factBKey}:${factBValue}`))
      && !factsB.some((item: string) => item.includes(factAValue)),
      'memory facts leaked for B',
    );
    assert(episodesA.includes(episodeA) && !episodesA.includes(episodeB), 'memory episodes leaked for A');
    assert(episodesB.includes(episodeB) && !episodesB.includes(episodeA), 'memory episodes leaked for B');
    assert(affectiveAList.includes(affectiveA) && !affectiveAList.includes(affectiveB), 'memory affective leaked for A');
    assert(affectiveBList.includes(affectiveB) && !affectiveBList.includes(affectiveA), 'memory affective leaked for B');
    assert(commitmentsAList.includes(commitmentA) && !commitmentsAList.includes(commitmentB), 'memory commitments leaked for A');
    assert(commitmentsBList.includes(commitmentB) && !commitmentsBList.includes(commitmentA), 'memory commitments leaked for B');

    await stopServer(serverA.child);
    fs.rmSync(args.workspaceRoot, { recursive: true, force: true });

    serverB = startServer({
      port: args.port,
      workspaceRoot: args.workspaceRoot,
      serviceKey,
    });
    await waitForHealth(baseUrl);

    const engine2 = new ClawtiEngine(loadConfig());
    const [
      historyARestart,
      historyBRestart,
      goalARestart,
      goalBRestart,
      proMsgsARestart,
      proMsgsBRestart,
      memARestart,
      memBRestart,
    ] = await Promise.all([
      engine2.getChatHistory({ workspace_key: workspaceKey, user_id: userA, limit: 10 }),
      engine2.getChatHistory({ workspace_key: workspaceKey, user_id: userB, limit: 10 }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/goals/state?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userA}`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/goals/state?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userB}`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/proactive/messages?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userA}&limit=10`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/proactive/messages?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userB}&limit=10`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/memory/snapshot?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userA}&fact_limit=20&episode_limit=20&affective_limit=20&commitment_limit=20&include_expired_facts=true`,
      }),
      apiRequest<any>({
        baseUrl,
        serviceKey,
        pathname: `/api/v1/memory/snapshot?product=soulvai2&workspace_key=${workspaceKey}&character_id=${characterId}&user_id=${userB}&fact_limit=20&episode_limit=20&affective_limit=20&commitment_limit=20&include_expired_facts=true`,
      }),
    ]);
    assert(historyARestart.some((row: any) => row.content === msgA) && historyARestart.some((row: any) => row.content === cannedA), 'chat restart failed for A');
    assert(historyBRestart.some((row: any) => row.content === msgB) && historyBRestart.some((row: any) => row.content === cannedB), 'chat restart failed for B');
    assert(goalARestart.data.active?.primary_goal_id === goalAId && goalBRestart.data.active?.primary_goal_id === goalBId, 'goal restart failed');
    assert((proMsgsARestart.data.messages ?? []).some((item: any) => item.content === proactiveA) && !(proMsgsARestart.data.messages ?? []).some((item: any) => item.content === proactiveB), 'proactive restart leaked for A');
    assert((proMsgsBRestart.data.messages ?? []).some((item: any) => item.content === proactiveB) && !(proMsgsBRestart.data.messages ?? []).some((item: any) => item.content === proactiveA), 'proactive restart leaked for B');
    assert((memARestart.data.facts ?? []).some((item: any) => item.key === factAKey) && !(memARestart.data.facts ?? []).some((item: any) => item.key === factBKey), 'memory restart leaked for A');
    assert((memBRestart.data.facts ?? []).some((item: any) => item.key === factBKey) && !(memBRestart.data.facts ?? []).some((item: any) => item.key === factAKey), 'memory restart leaked for B');

    const markerRows = (
      await queryMarkerRows(client, schema, {
        workspaceKey,
        userA,
        userB,
        proactiveA,
        proactiveB,
        factAKey,
        factBKey,
        episodeA,
        episodeB,
        affectiveA,
        affectiveB,
        commitmentA,
        commitmentB,
      })
    ).rows;
    console.log(JSON.stringify({
      ok: true,
      candidate: {
        characterId,
        workspaceKey,
        userA,
        userB,
      },
      markers: {
        goals: { userA: goalAId, userB: goalBId },
        proactiveMessages: { userA: proactiveA, userB: proactiveB },
        memory: { factAKey, factBKey, episodeA, episodeB, affectiveA, affectiveB, commitmentA, commitmentB },
      },
      markerRows,
    }, null, 2));
  } catch (error) {
    console.error('[dual-user-live-proof] failed:', error);
    if (serverA) console.error('=== SERVER A LOGS ===\n' + serverA.logs());
    if (serverB) console.error('=== SERVER B LOGS ===\n' + serverB.logs());
    process.exitCode = 1;
  } finally {
    await stopServer(serverA?.child ?? null);
    await stopServer(serverB?.child ?? null);
    await client.end();
    fs.rmSync(args.workspaceRoot, { recursive: true, force: true });
  }
}

await main();
