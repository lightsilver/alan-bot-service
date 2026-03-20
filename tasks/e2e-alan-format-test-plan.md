# E2E Test Plan: Alan JSON Format vs ST Card Import

## Goal
验证 alan.json (编译产物) 导入后的对话质量与原版 ST card 导入等价。

## Test Flow

### Phase 1: Build + Baseline (ST card import)
1. `npm run build` in alan/
2. Start server on port 7189 with Frieren ST card (PNG) — use launch-frieren.ts pattern
3. Send 3 test messages, capture responses + latency + traces
4. Export alan.json via `GET /admin/cards/:id/export-alan`
5. Stop server

### Phase 2: Alan JSON Import
1. Start fresh server on port 7190 with the exported alan.json
2. Verify: no LLM import calls in logs (zero callImportLLM)
3. Send same 3 test messages, capture responses + latency + traces
4. Re-export alan.json via export-alan → compare with Phase 1 export (round-trip fidelity)
5. Stop server

### Phase 3: Comparison Report
Compare Phase 1 vs Phase 2:
- Workspace files identical? (IDENTITY.md, SOUL.md, IMPULSE.md, card-data.json, greetings.json)
- WI entry count match?
- Embeddings preserved? (non-null count, sample values)
- Response quality: side-by-side comparison of 3 replies
- Latency comparison

## Test Messages (Chinese, matching Frieren's character)
1. "你好芙莉莲，最近在研究什么魔法？"
2. "欣梅尔他...是个怎样的人？"
3. "你觉得人类的寿命短暂，是一种遗憾吗？"

## Key Files
- Card: `/tmp/alan-e2e/frieren-card.png`
- Launch pattern: `test-workspace/launch-frieren.ts`
- Send message pattern: `test-workspace/send-message.ts`
- Results output: `e2e-results/alan-format/`

## Environment
- S1: SiliconFlow GLM-4.7
- S2: SiliconFlow Qwen3.5-27B
- Embedding: SiliconFlow Qwen3-Embedding-4B
- API Key: from launch-frieren.ts

## Verification Criteria
- [ ] alan.json export succeeds (valid AlanCardV1)
- [ ] alan.json import: zero LLM calls in server logs
- [ ] Workspace files match between ST and Alan imports
- [ ] All 3 messages get coherent, in-character responses in both modes
- [ ] Round-trip: export → import → export produces equivalent JSON
