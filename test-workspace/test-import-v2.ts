#!/usr/bin/env npx tsx
/**
 * 手动导入测试脚本 — 验证 card-import-v2 的所有修复和新功能
 *
 * 用法: cd alan worktree && npx tsx test-workspace/test-import-v2.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { importCard, buildEmotionBaseline } from '../src/card-import/index.js';
import { exportCard } from '../src/card-import/export.js';
import { initDatabase } from '../src/storage/database.js';
import { WIStore } from '../src/storage/wi-store.js';
import type { STCardV2 } from '../src/card-import/types.js';

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    console.log(`  ${GREEN}✓${RESET} ${name}`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} ${name}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

async function main() {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-import-v2-'));

  console.log(`${BOLD}=== Card Import V2 手动测试 ===${RESET}`);
  console.log(`临时目录: ${tmpBase}\n`);

  // ============================================================
  // Test 1: 正常卡片导入（小雪）
  // ============================================================
  console.log(`${BOLD}1. 正常中文卡片导入${RESET}`);
  {
    const ws = path.join(tmpBase, 'test1');
    fs.mkdirSync(ws, { recursive: true });
    const cardPath = path.resolve(import.meta.dirname, 'test-card.json');

    const result = await importCard(cardPath, ws);
    check('导入成功', result.wi_count === 3, `wi_count=${result.wi_count}`);
    check('语言检测为 zh', result.detected_language === 'zh');
    check('behavioral_engine 有默认值', !!result.behavioral_engine);
    check('report 有正确的 WI 计数', result.report.wi_imported === 3 && result.report.wi_skipped === 0);
    check('IDENTITY.md 存在', fs.existsSync(path.join(ws, 'IDENTITY.md')));
    check('greetings.json 有 3 条', JSON.parse(fs.readFileSync(path.join(ws, 'internal', 'greetings.json'), 'utf-8')).length === 3);
    check('card-data.json 有 character_name', JSON.parse(fs.readFileSync(path.join(ws, 'internal', 'card-data.json'), 'utf-8')).character_name === '小雪');
  }

  // ============================================================
  // Test 2: B1 — 对象字典格式的 WI entries
  // ============================================================
  console.log(`\n${BOLD}2. B1 修复: 对象字典格式 WI entries${RESET}`);
  {
    const ws = path.join(tmpBase, 'test2');
    fs.mkdirSync(ws, { recursive: true });
    const card: STCardV2 = {
      name: 'DictTest', description: 'test', personality: '', scenario: '',
      first_mes: 'hi', mes_example: '',
      character_book: {
        entries: {
          '0': { keys: ['sword'], content: '一把魔法剑', enabled: true },
          '1': { keys: ['shield'], content: '坚固的盾牌', enabled: true },
          '5': { keys: ['potion'], content: '治疗药水', enabled: true },
        } as any,
      },
    };
    const cardPath = path.join(tmpBase, 'dict-card.json');
    fs.writeFileSync(cardPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }));

    const result = await importCard(cardPath, ws);
    check('对象字典格式导入 3 条', result.wi_count === 3, `got ${result.wi_count}`);
    check('report.wi_total_in_card = 3', result.report.wi_total_in_card === 3);
  }

  // ============================================================
  // Test 3: B2 — 逗号分隔的 keys
  // ============================================================
  console.log(`\n${BOLD}3. B2 修复: 逗号分隔 keys 归一化${RESET}`);
  {
    const ws = path.join(tmpBase, 'test3');
    fs.mkdirSync(ws, { recursive: true });
    const card: STCardV2 = {
      name: 'CommaKeys', description: 'test', personality: '', scenario: '',
      first_mes: 'hi', mes_example: '',
      character_book: {
        entries: [{
          keys: 'sword, weapon, blade' as any,
          secondary_keys: 'magic, enchanted' as any,
          content: '一把魔法剑',
          enabled: true,
        }],
      },
    };
    const cardPath = path.join(tmpBase, 'comma-card.json');
    fs.writeFileSync(cardPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }));

    const result = await importCard(cardPath, ws);
    check('导入成功', result.wi_count === 1);

    const db = initDatabase(ws);
    const store = new WIStore(db);
    const entries = store.getAllEntries();
    db.close();

    const entry = entries.find(e => e.id === 'wi-0');
    check('keys 被拆分为 3 个', entry?.keys.length === 3, `got ${JSON.stringify(entry?.keys)}`);
    check('secondary_keys 被拆分为 2 个', entry?.secondary_keys?.length === 2, `got ${JSON.stringify(entry?.secondary_keys)}`);
  }

  // ============================================================
  // Test 4: B3 — whole_words / regex 映射
  // ============================================================
  console.log(`\n${BOLD}4. B3 修复: whole_words 和 regex 字段${RESET}`);
  {
    const ws = path.join(tmpBase, 'test4');
    fs.mkdirSync(ws, { recursive: true });
    const card: STCardV2 = {
      name: 'RegexTest', description: 'test', personality: '', scenario: '',
      first_mes: 'hi', mes_example: '',
      character_book: {
        entries: [{
          keys: ['test'],
          content: '内容',
          enabled: true,
          whole_words: true,
          regex: true,
        }],
      },
    };
    const cardPath = path.join(tmpBase, 'regex-card.json');
    fs.writeFileSync(cardPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }));

    await importCard(cardPath, ws);
    const db = initDatabase(ws);
    const store = new WIStore(db);
    const entry = store.getAllEntries().find(e => e.id === 'wi-0');
    db.close();

    check('whole_words = true', entry?.whole_words === true);
    check('regex = true', entry?.regex === true);
  }

  // ============================================================
  // Test 5: G1/G7 — 情感基线初始化
  // ============================================================
  console.log(`\n${BOLD}5. G1/G7: 情感基线初始化${RESET}`);
  {
    const baseline = buildEmotionBaseline(
      { schema_version: '1.0', emotion_baseline: { joy: 0.8, trust: 0.3 } },
      { joy: 0.9 }, // LLM override
    );
    check('LLM 覆盖卡片 baseline (joy=0.9)', baseline.joy === 0.9);
    check('卡片 baseline 保留 (trust=0.3)', baseline.trust === 0.3);
    check('未指定维度默认 0.5 (sadness)', baseline.sadness === 0.5);
  }

  // ============================================================
  // Test 6: G3 — Extensions 持久化
  // ============================================================
  console.log(`\n${BOLD}6. G3: Extensions 持久化${RESET}`);
  {
    const ws = path.join(tmpBase, 'test6');
    fs.mkdirSync(ws, { recursive: true });
    const card: STCardV2 = {
      name: 'ExtTest', description: 'test', personality: '', scenario: '',
      first_mes: 'hi', mes_example: '',
      extensions: {
        behavioral_engine: { schema_version: '1.0' },
        custom_data: { foo: 'bar' },
        number_ext: 42,
      },
    };
    const cardPath = path.join(tmpBase, 'ext-card.json');
    fs.writeFileSync(cardPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }));

    await importCard(cardPath, ws);
    const extPath = path.join(ws, 'internal', 'extensions.json');
    check('extensions.json 存在', fs.existsSync(extPath));
    if (fs.existsSync(extPath)) {
      const ext = JSON.parse(fs.readFileSync(extPath, 'utf-8'));
      check('custom_data 保留', ext.custom_data?.foo === 'bar');
      check('number_ext 保留', ext.number_ext === 42);
    }
  }

  // ============================================================
  // Test 7: G5 — character_book 元数据
  // ============================================================
  console.log(`\n${BOLD}7. G5: character_book 元数据持久化${RESET}`);
  {
    const ws = path.join(tmpBase, 'test7');
    fs.mkdirSync(ws, { recursive: true });
    const card: STCardV2 = {
      name: 'BookMeta', description: 'test', personality: '', scenario: '',
      first_mes: 'hi', mes_example: '',
      character_book: {
        entries: [{ keys: ['a'], content: 'b', enabled: true }],
        name: '世界观设定',
        scan_depth: 8,
        token_budget: 1024,
        recursive_scanning: true,
      },
    };
    const cardPath = path.join(tmpBase, 'bookmeta-card.json');
    fs.writeFileSync(cardPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }));

    await importCard(cardPath, ws);
    const cd = JSON.parse(fs.readFileSync(path.join(ws, 'internal', 'card-data.json'), 'utf-8'));
    check('character_book_meta.name', cd.character_book_meta?.name === '世界观设定');
    check('character_book_meta.scan_depth', cd.character_book_meta?.scan_depth === 8);
    check('character_book_meta.token_budget', cd.character_book_meta?.token_budget === 1024);
  }

  // ============================================================
  // Test 8: F2 — 导出 round-trip
  // ============================================================
  console.log(`\n${BOLD}8. F2: 导入 → 导出 round-trip${RESET}`);
  {
    const ws = path.join(tmpBase, 'test8');
    fs.mkdirSync(ws, { recursive: true });
    const cardPath = path.resolve(import.meta.dirname, 'test-card.json');

    await importCard(cardPath, ws);
    const exported = exportCard(ws);

    check('spec = chara_card_v2', exported.spec === 'chara_card_v2');
    check('name = 小雪', exported.data.name === '小雪');
    check('WI entries 保留', exported.data.character_book?.entries?.length === 3);
    check('first_mes 保留', exported.data.first_mes?.includes('咖啡馆'));
    check('alternate_greetings 保留', (exported.data.alternate_greetings?.length ?? 0) === 2);
    check('system_prompt 保留', exported.data.system_prompt?.includes('小雪'));

    // 保存导出的 JSON 供人工检查
    const exportPath = path.join(tmpBase, 'exported-xiaoxue.json');
    fs.writeFileSync(exportPath, JSON.stringify(exported, null, 2), 'utf-8');
    console.log(`  ${YELLOW}→ 导出文件: ${exportPath}${RESET}`);
  }

  // ============================================================
  // Test 9: 跳过无效 entries
  // ============================================================
  console.log(`\n${BOLD}9. G6: Import Report — 跳过无效条目${RESET}`);
  {
    const ws = path.join(tmpBase, 'test9');
    fs.mkdirSync(ws, { recursive: true });
    const card: STCardV2 = {
      name: 'SkipTest', description: 'test', personality: '', scenario: '',
      first_mes: 'hi', mes_example: '',
      character_book: {
        entries: [
          { keys: ['valid'], content: '有效条目', enabled: true },
          { keys: [], content: '没有 keys', enabled: true },
          { keys: ['empty'], content: '', enabled: true },
          { keys: ['also-valid'], content: '另一个有效条目', enabled: true },
        ],
      },
    };
    const cardPath = path.join(tmpBase, 'skip-card.json');
    fs.writeFileSync(cardPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }));

    const result = await importCard(cardPath, ws);
    check('wi_total_in_card = 4', result.report.wi_total_in_card === 4);
    check('wi_imported = 2', result.report.wi_imported === 2);
    check('wi_skipped = 2', result.report.wi_skipped === 2);
  }

  // ============================================================
  // 总结
  // ============================================================
  console.log(`\n${BOLD}========== 结果 ==========${RESET}`);
  console.log(`  ${GREEN}通过: ${passed}${RESET}`);
  if (failed > 0) {
    console.log(`  ${RED}失败: ${failed}${RESET}`);
  }
  console.log(`  总计: ${passed + failed}`);

  // 清理
  fs.rmSync(tmpBase, { recursive: true, force: true });

  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
