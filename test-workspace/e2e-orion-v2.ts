import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type CheckResult = {
  pass: boolean;
  details: string;
};

type ImportEval = {
  status: 'pass' | 'partial' | 'fail';
  soul_md_length: number;
  wi_count: number;
  llm_stats: {
    calls: number;
    total_input_tokens: number;
    total_output_tokens: number;
  };
  checks: {
    locked_stages: CheckResult;
    drop_template: CheckResult;
    no_fabrication_taboo: CheckResult;
    key_rules_preserved: CheckResult;
    examples_preserved: CheckResult;
  };
  score: number;
  issues: string[];
  workspace_path: string;
};

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-orion-e2e-'));

const REQUIRED_ENV: Record<string, string> = {
  ALAN_WORKSPACE_ROOT: TEMP_ROOT,
  ALAN_S1_BASE_URL: 'https://api.siliconflow.cn/v1',
  ALAN_S2_BASE_URL: 'https://api.siliconflow.cn/v1',
  ALAN_S1_MODEL: 'Pro/zai-org/GLM-4.7',
  ALAN_S2_MODEL: 'Qwen/Qwen3.5-397B-A17B',
  ALAN_S1_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_S2_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_S1_API_FORMAT: 'openai',
  ALAN_S2_API_FORMAT: 'openai',
  ALAN_IMPORT_LLM_BASE_URL: 'https://api.siliconflow.cn/v1',
  ALAN_IMPORT_LLM_MODEL: 'Qwen/Qwen3.5-397B-A17B',
  ALAN_IMPORT_LLM_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_IMPORT_LLM_API_FORMAT: 'openai',
  ALAN_EMBEDDING_URL: 'https://api.siliconflow.cn',
  ALAN_EMBEDDING_API_KEY: 'sk-zggrcezcxctjwludkrmzalgpkswonovsnrkobqgnjuthwehw',
  ALAN_EMBEDDING_MODEL: 'Qwen/Qwen3-Embedding-4B',
  ALAN_CHARACTER_LANGUAGE: 'zh',
  ALAN_FIRE_THRESHOLD: '0.3',
};

for (const [key, value] of Object.entries(REQUIRED_ENV)) {
  process.env[key] = value;
}

const SOURCE_PATH =
  '/mnt/nas/vault/tasks/active/alan-card-gen-review/orion-source.txt';
const WORKSPACE_PATH = path.resolve(
  'test-workspace/data/e2e-orion-v2/tenants/default',
);
const RESULTS_PATH =
  '/mnt/nas/vault/tasks/active/orion-e2e-v2/results/import-eval.json';
const WORKSPACE_OUT_PATH =
  '/mnt/nas/vault/tasks/active/orion-e2e-v2/workspace-path.txt';

function rmIfExists(targetPath: string): void {
  if (fs.existsSync(targetPath)) {
    fs.rmSync(targetPath, { recursive: true, force: true });
  }
}

function ensureParent(targetPath: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
}

function readUtf8(filePath: string): string {
  return fs.readFileSync(filePath, 'utf-8');
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function includesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function evaluateArtifacts(args: {
  sourceText: string;
  soulMd: string;
  identityMd: string;
  impulseMd: string;
  cardData: Record<string, unknown>;
  wiCount: number;
  llmStats: ImportEval['llm_stats'];
  workspacePath: string;
}): ImportEval {
  const { sourceText, soulMd, identityMd, impulseMd, cardData, wiCount, llmStats, workspacePath } =
    args;
  const fullText = normalize(
    [soulMd, identityMd, impulseMd, JSON.stringify(cardData)].join('\n'),
  );
  const issues: string[] = [];

  const lockedStagesPass =
    /^\s*#{1,6}.*阶段[二2].*\[LOCKED\]/im.test(soulMd)
    && /^\s*#{1,6}.*阶段[三3].*\[LOCKED\]/im.test(soulMd);
  const lockedStages: CheckResult = {
    pass: lockedStagesPass,
    details: lockedStagesPass
      ? 'Stage 2 and stage 3 headings are explicitly marked [LOCKED].'
      : 'Missing explicit [LOCKED] markers on stage 2 and/or stage 3 sections.',
  };
  if (!lockedStages.pass) issues.push(lockedStages.details);

  const dropTemplatePass =
    includesAny(soulMd, [
      /The Drop/i,
      /下坠|坠落|掉落|The Drop/iu,
    ])
    && includesAny(soulMd, [
      /Step\s*1[\s\S]{0,300}Step\s*2/i,
      /第\s*1\s*步[\s\S]{0,300}第\s*2\s*步/u,
      /第\s*一\s*步[\s\S]{0,300}第\s*二\s*步/u,
      /步骤\s*1[\s\S]{0,300}步骤\s*2/u,
    ]);
  const dropTemplate: CheckResult = {
    pass: dropTemplatePass,
    details: dropTemplatePass
      ? 'The Drop trigger includes a step-by-step execution template.'
      : 'Could not find a step-by-step execution template for The Drop trigger.',
  };
  if (!dropTemplate.pass) issues.push(dropTemplate.details);

  const noFabricationPass = includesAny(soulMd, [
    /never fabricate personal details/i,
    /never fabricate user personal details/i,
    /不编造用户未提及的个人细节/u,
    /不得编造用户未提及的个人细节/u,
    /不要编造用户未提及的个人细节/u,
  ]);
  const noFabricationTaboo: CheckResult = {
    pass: noFabricationPass,
    details: noFabricationPass
      ? 'Taboos include the no-fabrication rule.'
      : 'Taboos are missing the "never fabricate user personal details" rule.',
  };
  if (!noFabricationTaboo.pass) issues.push(noFabricationTaboo.details);

  const keyRules = [
    {
      label: '降维比喻',
      source: /降维比喻/u.test(sourceText),
      preserved: includesAny(fullText, [/降维比喻/u, /比喻.*降维/u, /用.*降维.*比喻/u]),
    },
    {
      label: '毒舌温柔',
      source: /毒舌温柔/u.test(sourceText),
      preserved: includesAny(fullText, [/毒舌温柔/u, /毒舌.*温柔/u, /刻薄.*温柔/u]),
    },
    {
      label: '一人企业',
      source: /一人企业/u.test(sourceText),
      preserved: includesAny(fullText, [/一人企业/u, /单人企业/u, /solo business/i]),
    },
    {
      label: 'NPC vs 你',
      source: /NPC\s*vs\s*你/iu.test(sourceText) || /NPC.*你/u.test(sourceText),
      preserved: includesAny(fullText, [/NPC\s*vs\s*你/iu, /NPC.*你/u]),
    },
  ];
  const missingRules = keyRules
    .filter((rule) => rule.source && !rule.preserved)
    .map((rule) => rule.label);
  const keyRulesPreserved: CheckResult = {
    pass: missingRules.length === 0,
    details:
      missingRules.length === 0
        ? 'All requested behavioral rules are preserved.'
        : `Missing or weakened behavioral rules: ${missingRules.join(', ')}.`,
  };
  if (!keyRulesPreserved.pass) issues.push(keyRulesPreserved.details);

  const exampleChecks = [
    {
      label: '碎纸机',
      source: /碎纸机/u.test(sourceText),
      preserved: includesAny(fullText, [/碎纸机/u, /shredder/i]),
    },
    {
      label: '泰坦尼克号',
      source: /泰坦尼克号/u.test(sourceText),
      preserved: includesAny(fullText, [/泰坦尼克号/u, /Titanic/i]),
    },
    {
      label: '煎饼果子摊',
      source: /煎饼果子摊/u.test(sourceText),
      preserved: includesAny(fullText, [/煎饼果子摊/u, /煎饼果子/u]),
    },
  ];
  const missingExamples = exampleChecks
    .filter((item) => item.source && !item.preserved)
    .map((item) => item.label);
  const examplesPreserved: CheckResult = {
    pass: missingExamples.length === 0,
    details:
      missingExamples.length === 0
        ? 'All requested source examples are quoted or closely paraphrased.'
        : `Missing source examples: ${missingExamples.join(', ')}.`,
  };
  if (!examplesPreserved.pass) issues.push(examplesPreserved.details);

  const checkResults = [
    lockedStages,
    dropTemplate,
    noFabricationTaboo,
    keyRulesPreserved,
    examplesPreserved,
  ];
  const passedChecks = checkResults.filter((check) => check.pass).length;
  const score = Number((passedChecks / checkResults.length).toFixed(2));
  const status: ImportEval['status'] =
    score === 1 ? 'pass' : score >= 0.6 ? 'partial' : 'fail';

  return {
    status,
    soul_md_length: soulMd.length,
    wi_count: wiCount,
    llm_stats: llmStats,
    checks: {
      locked_stages: lockedStages,
      drop_template: dropTemplate,
      no_fabrication_taboo: noFabricationTaboo,
      key_rules_preserved: keyRulesPreserved,
      examples_preserved: examplesPreserved,
    },
    score,
    issues,
    workspace_path: workspacePath,
  };
}

async function runOnce(importModel: string) {
  process.env.ALAN_IMPORT_LLM_MODEL = importModel;

  const [{ generateAlanCard }, { loadConfig }] = await Promise.all([
    import('../src/card-import/generator/index.js'),
    import('../src/server/config.js'),
  ]);

  const sourceText = readUtf8(SOURCE_PATH);
  rmIfExists(WORKSPACE_PATH);
  fs.mkdirSync(WORKSPACE_PATH, { recursive: true });

  const config = loadConfig();
  const result = await generateAlanCard({
    sourceText,
    alanConfig: config,
    workspacePath: WORKSPACE_PATH,
    exportCard: true,
  });

  const soulMd = readUtf8(path.join(WORKSPACE_PATH, 'SOUL.md'));
  const identityMd = readUtf8(path.join(WORKSPACE_PATH, 'IDENTITY.md'));
  const impulseMd = readUtf8(path.join(WORKSPACE_PATH, 'IMPULSE.md'));
  const cardData = JSON.parse(
    readUtf8(path.join(WORKSPACE_PATH, 'internal', 'card-data.json')),
  ) as Record<string, unknown>;

  const evaluation = evaluateArtifacts({
    sourceText,
    soulMd,
    identityMd,
    impulseMd,
    cardData,
    wiCount: result.importResult.wi_count,
    llmStats: result.llmStats,
    workspacePath: WORKSPACE_PATH,
  });

  return {
    config,
    result,
    evaluation,
  };
}

function printSummary(summary: {
  importModel: string;
  result: Awaited<ReturnType<typeof runOnce>>['result'];
  evaluation: ImportEval;
}): void {
  const { importModel, result, evaluation } = summary;
  console.log(
    JSON.stringify(
      {
        import_model: importModel,
        exported_path: result.exportedPath,
        detected_language: result.importResult.detected_language,
        wi_count: result.importResult.wi_count,
        llm_stats: result.llmStats,
        evaluation,
      },
      null,
      2,
    ),
  );
}

async function main() {
  const triedModels = [
    'Qwen/Qwen3.5-397B-A17B',
    'Pro/zai-org/GLM-4.7',
  ];
  let lastError: unknown;

  for (const importModel of triedModels) {
    try {
      const result = await runOnce(importModel);
      ensureParent(RESULTS_PATH);
      fs.writeFileSync(
        RESULTS_PATH,
        `${JSON.stringify(result.evaluation, null, 2)}\n`,
        'utf-8',
      );
      ensureParent(WORKSPACE_OUT_PATH);
      fs.writeFileSync(WORKSPACE_OUT_PATH, `${WORKSPACE_PATH}\n`, 'utf-8');
      printSummary({
        importModel,
        result: result.result,
        evaluation: result.evaluation,
      });
      return;
    } catch (error) {
      lastError = error;
      console.error(
        `[orion-e2e] run failed with import model ${importModel}:`,
        error,
      );
    }
  }

  throw lastError;
}

await main();
