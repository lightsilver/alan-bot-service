#!/usr/bin/env npx tsx
/**
 * 导入一张 ST 卡片并展示 Alan 引擎的完整状态表示
 * 用法: npx tsx test-workspace/inspect-import.ts [card-path] [--llm]
 *
 * --llm: 调用 Import LLM 生成 SOUL.md、IMPULSE.md 和情感基线校准
 *        需要环境变量:
 *          IMPORT_LLM_BASE_URL (默认 https://coding.dashscope.aliyuncs.com/apps/anthropic)
 *          IMPORT_LLM_API_KEY
 *          IMPORT_LLM_MODEL (默认 qwen3-coder-plus)
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { importCard, buildEmotionBaseline } from '../src/card-import/index.js';
import { applyDefaults } from '../src/card-import/defaults.js';
import { exportCard } from '../src/card-import/export.js';
import { callImportLLM } from '../src/card-import/import-llm.js';
import { initDatabase } from '../src/storage/database.js';
import { WIStore } from '../src/storage/wi-store.js';
import type { AlanConfig } from '../src/types/actions.js';

const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const CYAN = '\x1b[36m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const MAGENTA = '\x1b[35m';
const RESET = '\x1b[0m';

async function main() {
  const args = process.argv.slice(2);
  const useLLM = args.includes('--llm');
  const cardFile = args.find(a => !a.startsWith('--')) || 'test-workspace/test-card.json';

  if (!fs.existsSync(cardFile)) {
    console.error(`文件不存在: ${cardFile}`);
    process.exit(1);
  }

  const ws = path.join(os.tmpdir(), 'alan-inspect-' + Date.now());
  fs.mkdirSync(ws, { recursive: true });

  console.log(`${BOLD}╔══════════════════════════════════════════════╗${RESET}`);
  console.log(`${BOLD}║   ST Card → Alan Engine 转换状态检查          ║${RESET}`);
  console.log(`${BOLD}╚══════════════════════════════════════════════╝${RESET}`);
  console.log(`\n${DIM}源卡片: ${cardFile}${RESET}`);
  console.log(`${DIM}临时工作区: ${ws}${RESET}`);
  console.log(`${DIM}Import LLM: ${useLLM ? '启用' : '未启用 (加 --llm 开启)'}${RESET}\n`);

  // ── 执行导入 ──
  const result = await importCard(cardFile, ws);

  // ── 可选: 调用 Import LLM ──
  let llmResult: Awaited<ReturnType<typeof callImportLLM>> = null;
  if (useLLM) {
    const baseUrl = process.env.IMPORT_LLM_BASE_URL || 'https://coding.dashscope.aliyuncs.com/apps/anthropic';
    const apiKey = process.env.IMPORT_LLM_API_KEY;
    const model = process.env.IMPORT_LLM_MODEL || 'qwen3-coder-plus';

    if (!apiKey) {
      console.error(`${YELLOW}警告: IMPORT_LLM_API_KEY 未设置，跳过 LLM 调用${RESET}\n`);
    } else {
      console.log(`${DIM}调用 Import LLM (${model} @ ${baseUrl})...${RESET}`);
      const fakeConfig = {
        import_llm_base_url: baseUrl,
        import_llm_model: model,
        import_llm_api_key: apiKey,
      } as AlanConfig;

      llmResult = await callImportLLM(fakeConfig, ws);
      if (llmResult) {
        console.log(`${GREEN}Import LLM 调用成功${RESET}\n`);
      } else {
        console.log(`${YELLOW}Import LLM 调用失败（返回 null）${RESET}\n`);
      }
    }
  }

  // ════════════════════════════════════════
  // 1. ImportResult 概览
  // ════════════════════════════════════════
  console.log(`${BOLD}${CYAN}━━━ 1. 导入概览 (ImportResult) ━━━${RESET}`);
  console.log(`  角色名:       ${GREEN}${readCardName(ws)}${RESET}`);
  console.log(`  检测语言:     ${result.detected_language}`);
  console.log(`  WI 条目:      ${result.wi_count} 导入 / ${result.report.wi_total_in_card} 总计 / ${result.report.wi_skipped} 跳过`);
  console.log(`  问候语:       ${result.greetings.length} 条`);
  console.log(`  system_prompt: ${result.system_prompt ? '有 (' + result.system_prompt.length + ' chars)' : '无'}`);
  console.log(`  behavioral:   ${result.behavioral_engine ? '有 (schema ' + result.behavioral_engine.schema_version + ')' : '无'}`);
  console.log(`  映射文件:     ${result.report.fields_mapped.join(', ')}`);
  if (result.report.warnings.length > 0) {
    console.log(`  ${YELLOW}警告: ${result.report.warnings.join('; ')}${RESET}`);
  }

  // ════════════════════════════════════════
  // 2. 文件结构
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 2. Alan 工作区文件结构 ━━━${RESET}`);
  printTree(ws, '  ');

  // ════════════════════════════════════════
  // 3. IDENTITY.md — 角色身份（对应 ST 的 description/personality/scenario）
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 3. IDENTITY.md (角色身份) ━━━${RESET}`);
  console.log(`${DIM}  ST: name + description + personality + scenario${RESET}`);
  console.log(`${DIM}  Alan: 合并为 Markdown 结构，用于 prompt 注入${RESET}\n`);
  printFileIndented(path.join(ws, 'IDENTITY.md'));

  // ════════════════════════════════════════
  // 4. SOUL.md — 行为指南（LLM 生成）
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 4. SOUL.md (行为指南) ━━━${RESET}`);
  console.log(`${DIM}  ST: 无对应字段${RESET}`);
  console.log(`${DIM}  Alan: Import LLM 根据角色身份生成，指导回复风格和行为模式${RESET}\n`);
  const soulPath = path.join(ws, 'SOUL.md');
  if (fs.existsSync(soulPath)) {
    printFileIndented(soulPath);
  } else {
    console.log(`  ${DIM}(未生成 — 需要 --llm 参数)${RESET}`);
  }

  // ════════════════════════════════════════
  // 5. IMPULSE.md — 冲动状态（LLM 生成）
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 5. IMPULSE.md (冲动状态) ━━━${RESET}`);
  console.log(`${DIM}  ST: 无对应字段${RESET}`);
  console.log(`${DIM}  Alan: Import LLM 生成初始独白，运行时 S1 每轮更新${RESET}\n`);
  const impulsePath = path.join(ws, 'IMPULSE.md');
  if (fs.existsSync(impulsePath)) {
    printFileIndented(impulsePath);
  } else {
    console.log(`  ${DIM}(未生成 — 需要 --llm 参数)${RESET}`);
  }

  // ════════════════════════════════════════
  // 6. card-data.json — prompt 组装数据
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 6. card-data.json (Prompt 组装数据) ━━━${RESET}`);
  console.log(`${DIM}  ST: system_prompt, post_history_instructions, mes_example${RESET}`);
  console.log(`${DIM}  Alan: 原样保留，prompt assembler 直接读取${RESET}\n`);
  printFileIndented(path.join(ws, 'internal', 'card-data.json'));

  // ════════════════════════════════════════
  // 7. BehavioralEngine config — 行为引擎参数
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 7. BehavioralEngine (行为引擎参数) ━━━${RESET}`);
  console.log(`${DIM}  ST: extensions.behavioral_engine (可选, Alan 专属扩展)${RESET}`);
  console.log(`${DIM}  Alan: 驱动情感计算、冲动决策、抑制疲劳等子系统${RESET}\n`);
  const be = result.behavioral_engine!;
  console.log(`  schema_version:    ${be.schema_version}`);
  console.log(`  emotion_baseline:  ${JSON.stringify(be.emotion_baseline)}`);
  console.log(`  sensitivity:       ${JSON.stringify(be.sensitivity)}`);
  console.log(`  thresholds:        fire=${be.thresholds?.fire}, suppress_ceiling=${be.thresholds?.suppress_ceiling}`);
  console.log(`  emotion_templates: ${Object.keys(be.emotion_templates ?? {}).length} 个`);
  console.log(`  custom_emotions:   ${Object.keys(be.custom_emotions ?? {}).length} 个`);

  // 展示情感基线计算
  console.log(`\n  ${YELLOW}→ 冷启动情感基线 (卡片 baseline):${RESET}`);
  const cardBaseline = buildEmotionBaseline(be);
  for (const [dim, val] of Object.entries(cardBaseline)) {
    const bar = '█'.repeat(Math.round((val as number) * 20)) + '░'.repeat(20 - Math.round((val as number) * 20));
    console.log(`    ${dim.padEnd(8)} ${bar} ${(val as number).toFixed(2)}`);
  }

  // LLM 校准情感基线
  if (llmResult?.emotion_baseline) {
    console.log(`\n  ${MAGENTA}→ LLM 校准情感基线 (覆盖卡片默认值):${RESET}`);
    const llmBaseline = buildEmotionBaseline(be, llmResult.emotion_baseline);
    for (const [dim, val] of Object.entries(llmBaseline)) {
      const bar = '█'.repeat(Math.round((val as number) * 20)) + '░'.repeat(20 - Math.round((val as number) * 20));
      const llmVal = (llmResult.emotion_baseline as Record<string, number>)[dim];
      const marker = llmVal !== undefined ? ` ← LLM: ${llmVal.toFixed(2)}` : '';
      console.log(`    ${dim.padEnd(8)} ${bar} ${(val as number).toFixed(2)}${marker}`);
    }
  }

  // ════════════════════════════════════════
  // 8. WI Entries — 世界信息条目
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 8. WI Entries (世界信息, SQLite) ━━━${RESET}`);
  console.log(`${DIM}  ST: character_book.entries (可能是数组或对象字典)${RESET}`);
  console.log(`${DIM}  Alan: 存入 SQLite, 四信号激活 (文本扫描+语义+状态+时间)${RESET}\n`);
  const db = initDatabase(ws);
  const store = new WIStore(db);
  const entries = store.getAllEntries();
  db.close();

  for (const e of entries) {
    console.log(`  ${GREEN}[${e.id}]${RESET} keys=${JSON.stringify(e.keys)}`);
    console.log(`    content: ${e.content.substring(0, 80)}${e.content.length > 80 ? '...' : ''}`);
    console.log(`    enabled=${e.enabled} position=${e.position} depth=${e.depth} weight=${e.weight ?? 'default'}`);
    if (e.selective_logic) console.log(`    selective_logic=${e.selective_logic} secondary_keys=${JSON.stringify(e.secondary_keys)}`);
    if (e.whole_words) console.log(`    whole_words=true`);
    if (e.regex) console.log(`    regex=true`);
    console.log(`    embedding=${typeof e.embedding === 'string' ? e.embedding : 'ready (' + (e.embedding as number[]).length + 'd)'}`);
    console.log();
  }

  // ════════════════════════════════════════
  // 9. Greetings — 问候语池
  // ════════════════════════════════════════
  console.log(`${BOLD}${CYAN}━━━ 9. Greetings (问候语池) ━━━${RESET}`);
  console.log(`${DIM}  ST: first_mes + alternate_greetings${RESET}`);
  console.log(`${DIM}  Alan: 合并为数组, 冷启动时随机选取${RESET}\n`);
  const greetings = JSON.parse(fs.readFileSync(path.join(ws, 'internal', 'greetings.json'), 'utf-8')) as string[];
  for (let i = 0; i < greetings.length; i++) {
    const label = i === 0 ? 'first_mes' : `alt[${i - 1}]`;
    console.log(`  ${GREEN}${label}:${RESET} ${greetings[i].substring(0, 100)}${greetings[i].length > 100 ? '...' : ''}`);
  }

  // ════════════════════════════════════════
  // 10. Extensions — 扩展数据
  // ════════════════════════════════════════
  const extPath = path.join(ws, 'internal', 'extensions.json');
  if (fs.existsSync(extPath)) {
    console.log(`\n${BOLD}${CYAN}━━━ 10. Extensions (扩展数据, 原样保留) ━━━${RESET}`);
    const ext = JSON.parse(fs.readFileSync(extPath, 'utf-8'));
    const keys = Object.keys(ext);
    console.log(`  保存了 ${keys.length} 个扩展: ${keys.join(', ')}`);
  }

  // ════════════════════════════════════════
  // 11. 映射对照表
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 11. ST → Alan 映射对照表 ━━━${RESET}`);
  console.log(`
  ┌──────────────────────────────┬──────────────────────────────────────┐
  │ SillyTavern 字段             │ Alan 引擎存储                         │
  ├──────────────────────────────┼──────────────────────────────────────┤
  │ name                         │ IDENTITY.md (H1 标题)                │
  │ description                  │ IDENTITY.md ## Description           │
  │ personality                  │ IDENTITY.md ## Personality           │
  │ scenario                     │ IDENTITY.md ## Scenario              │
  │ first_mes + alternate        │ internal/greetings.json (数组)        │
  │ system_prompt                │ card-data.json.system_prompt         │
  │ post_history_instructions    │ card-data.json.post_history_*        │
  │ mes_example                  │ card-data.json.mes_example           │
  │ character_book.entries       │ SQLite wi_entries (id: wi-N)         │
  │ character_book.name/...      │ card-data.json.character_book_meta   │
  │ extensions.behavioral_engine │ ImportResult + 驱动情感/冲动引擎      │
  │ extensions.*                 │ internal/extensions.json (原样保留)   │
  │ (导入后 LLM 生成)            │ SOUL.md (行为指南)                    │
  │ (导入后 LLM 生成)            │ IMPULSE.md (冲动状态)                 │
  │ (导入后初始化)               │ emotion_state.md (情感快照)           │
  │ (运行时积累)                 │ MEMORY.md (对话记忆)                  │
  └──────────────────────────────┴──────────────────────────────────────┘`);

  console.log(`\n${DIM}Alan 引擎额外维护的运行时状态 (ST 不具备):${RESET}`);
  console.log(`  • emotion_state.md — 6 维情感向量 (joy/sadness/anger/anxiety/longing/trust)`);
  console.log(`  • SOUL.md — LLM 生成的行为指南，指导回复风格`);
  console.log(`  • IMPULSE.md — 冲动值 + 发言/抑制/犹豫决策`);
  console.log(`  • MEMORY.md — 自主积累的对话记忆摘要`);
  console.log(`  • WI embedding — 每条世界信息的语义向量 (用于四信号激活)`);

  // ════════════════════════════════════════
  // 12. OpenClaw 对比说明
  // ════════════════════════════════════════
  console.log(`\n${BOLD}${CYAN}━━━ 12. OpenClaw vs Alan 文件体系差异 ━━━${RESET}`);
  console.log(`
  ┌──────────────────┬────────────────────────────────────────────────┐
  │ OpenClaw 原生     │ Alan 引擎对应                                  │
  ├──────────────────┼────────────────────────────────────────────────┤
  │ SOUL.md          │ SOUL.md (同名，LLM 生成行为指南)                │
  │ AGENTS.md        │ behavioral_engine (代码驱动，非文件)             │
  │ USER.md          │ 暂无对应 (计划中)                               │
  │ MEMORY.md        │ MEMORY.md (同名，运行时积累)                     │
  │ (无)             │ IDENTITY.md (角色身份，从 ST 卡片导入)            │
  │ (无)             │ IMPULSE.md (冲动状态，S1 每轮更新)               │
  │ (无)             │ emotion_state.md (6维情感向量)                   │
  │ (无)             │ internal/card-data.json (ST prompt 数据)        │
  │ (无)             │ SQLite (WI 条目 + 对话历史 + 指标)              │
  └──────────────────┴────────────────────────────────────────────────┘`);

  // 清理
  fs.rmSync(ws, { recursive: true, force: true });
}

function readCardName(ws: string): string {
  try {
    const cd = JSON.parse(fs.readFileSync(path.join(ws, 'internal', 'card-data.json'), 'utf-8'));
    return cd.character_name || 'Unknown';
  } catch { return 'Unknown'; }
}

function printTree(dir: string, prefix: string) {
  const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });
  for (const item of items) {
    const full = path.join(dir, item.name);
    if (item.name.endsWith('.db-wal') || item.name.endsWith('.db-shm')) continue;
    if (item.isDirectory()) {
      console.log(`${prefix}📁 ${item.name}/`);
      printTree(full, prefix + '  ');
    } else {
      const size = fs.statSync(full).size;
      const sizeStr = size > 1024 ? `${(size / 1024).toFixed(1)}KB` : `${size}B`;
      const icon = item.name.endsWith('.md') ? '📝' : item.name.endsWith('.json') ? '📋' : item.name.endsWith('.db') ? '🗄️' : '📄';
      console.log(`${prefix}${icon} ${item.name} (${sizeStr})`);
    }
  }
}

function printFileIndented(filePath: string) {
  if (!fs.existsSync(filePath)) {
    console.log(`  (文件不存在)`);
    return;
  }
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const line of content.split('\n')) {
    console.log(`  ${line}`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
