# WI Directory E2E Verification Report

## Test Config
- S1 Model: Pro/zai-org/GLM-4.7 (SiliconFlow)
- S2 Model: Qwen/Qwen3.5-27B (SiliconFlow)
- Card: Frieren (55 WI entries, 49 non-constant)
- S1 Timeout: 60s
- S1 API Format: openai

## Data Flow Summary

| Turn | User Message | S1 Selected | Activated | S2 WI Blocks | S1 ms | Verdict |
|------|-------------|-------------|-----------|--------------|-------|---------|
| T1 | Greeting | wi-0 (芙莉莲) | wi-0 | 芙莉莲 | 12000 | PASS |
| T2 | Magic topic | wi-10 (魔法) | wi-10 | 战斗魔法... | 14216 | PASS |
| T3 | Himmel memory | wi-6, wi-8 | wi-6, wi-8 | 勇者小队, 辛美尔 | 11145 | PASS |
| T4 | Fern mention | wi-0, wi-17, wi-53 | wi-0, wi-17, wi-53 | 菲伦, 魔法使, 芙莉莲 | 11932 | PASS |
| T5 | Casual followup | wi-10, wi-17, wi-53 | wi-10, wi-17, wi-53 | 菲伦, 战斗魔法, 魔法使 | 9719 | PASS |

## Verification Checks (all PASS)

1. **S1 Directory Format**: S1 prompt contains `## World Info Directory (49 entries)` with `[id] keys — label` format
2. **No Old Format**: No `World Info Candidates` or content summaries in S1 prompt
3. **S1 Not Degraded**: All 5 turns got real S1 output (not fallback)
4. **S1 Selections Semantic**: wi_expansion IDs are semantically appropriate per turn
5. **Activated = Selected**: activated_ids exactly match S1 wi_expansion
6. **S2 Gets Full Content**: S2 system prompt contains `[WI: ...]` blocks with full entry content
7. **Force-Activate Works**: S1 selected entries even when they may be below activation threshold

## S1 Selection Quality

- T1 (greeting): Selected `wi-0` (芙莉莲 character entry) — appropriate for character context
- T2 (magic): Selected `wi-10` (战斗魔法/攻击魔法) — directly relevant to magic topic
- T3 (Himmel): Selected `wi-6` (辛美尔) + `wi-8` (勇者小队) — both directly relevant
- T4 (Fern): Selected `wi-0` (芙莉莲) + `wi-17` (魔法使) + `wi-53` (菲伦) — comprehensive
- T5 (casual): Selected `wi-10` + `wi-17` + `wi-53` — carried forward from conversation context

## Token Efficiency

- Old: ~50 entries x 100 chars = ~5000 chars ≈ 1250 tokens (content summaries)
- New: 49 entries x ~60 chars = ~2940 chars ≈ 735 tokens (directory index)
- **~41% reduction in S1 input tokens for WI section**

## Notes

- 6 `contextual` WI blocks always injected (constant entries, not S1-controlled)
- S1 response time 9-14s with GLM-4.7 — acceptable for async S1 pipeline
- S1 correctly returns 1-3 entries per turn (within 0-5 budget)
