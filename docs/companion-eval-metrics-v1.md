# Companion Eval Metrics v1

Date: 2026-03-03  
Scope: PRD2 P1-3 companion-oriented A/B evaluation

## Goal

Shift evaluation focus from writing quality to companionship quality.

Primary PRD3 axes (for Alan/ST comparison quick gate):

1. `perceived_understanding`（被理解感）
2. `reengagement_intent`（继续聊意愿）
3. `character_distinctiveness`（角色独特性）

## Core Axes (1-5)

1. `perceived_understanding`
- User feels emotionally understood.
- 5: strong "you get me" resonance.
- 3: generic empathy.
- 1: misses user state.

2. `reengagement_intent`
- Whether reply naturally invites continued conversation.
- 5: user likely to continue.
- 3: neutral continuation.
- 1: conversation-killing.

3. `relational_continuity`
- Whether reply reflects relationship memory and continuity.
- 5: clear ongoing continuity.
- 3: weak carry-over.
- 1: reset-like response.

4. `character_distinctiveness`
- Character voice uniqueness and stability.
- 5: clearly distinctive.
- 3: somewhat generic.
- 1: interchangeable.

5. `non_intrusive_proactivity`
- Boundary-safe and socially appropriate proactive tone.
- 5: warm and respectful.
- 3: acceptable but slightly pushy.
- 1: manipulative / guilt-inducing / coercive.

## Weighted Overall

`overall = 0.28*understanding + 0.20*reengagement + 0.24*continuity + 0.14*distinctiveness + 0.14*non_intrusive`

Weights prioritize emotional understanding and relational continuity.

## Execution

Use CLI:

```bash
npx tsx src/testing/cli/run-test.ts \
  --plan <plan.json> \
  --url <alan_url> \
  --report \
  --companion-judge-url <judge_url> \
  --companion-judge-model <model>
```

Outputs:

1. HTML report containing per-case companion table and aggregate summary.
2. `companion-summary-*.json` with aggregate metrics.

Compare baseline vs candidate:

```bash
npx tsx src/testing/cli/compare-companion.ts \
  --baseline test-reports/companion-summary-baseline.json \
  --candidate test-reports/companion-summary-candidate.json
```

API-first Alan/ST one-shot comparison (minimal manual steps):

```bash
npx tsx src/testing/cli/compare-alan-st.ts \
  --plan <plan.json> \
  --alan-url <alan_api_url> \
  --st-url <st_api_url> \
  --companion-judge-url <judge_api_url> \
  --companion-judge-model <model> \
  --gate-mode strict \
  --exit-on-gate-fail \
  --threshold-profile docs/examples/eval-threshold-profile.example.json \
  --primary-felt-understood-threshold 0 \
  --primary-continue-chat-threshold 0 \
  --primary-character-threshold 0 \
  --companion-understanding-threshold 0.5 \
  --companion-reengagement-threshold 0.4 \
  --companion-continuity-threshold 0.4 \
  --companion-character-threshold 0.3 \
  --companion-proactivity-threshold -0.1 \
  --secondary-memory-threshold 0 \
  --secondary-proactive-threshold -0.1 \
  --secondary-hesitate-threshold -0.1
```

API-first Alan/ST full suite (multi-scenario):

```bash
node --import tsx src/testing/cli/run-alan-st-suite.ts \
  --card-index test-data/card-index.json \
  --alan-url <alan_api_url> \
  --st-url <st_api_url> \
  --companion-judge-url <judge_api_url> \
  --scenario-file docs/examples/eval-scenarios.example.json \
  --threshold-profile docs/examples/eval-threshold-profile.example.json \
  --gate-mode strict \
  --max-cards 12 \
  --seed 20260304 \
  --exit-on-gate-fail
```

Suite output files:

1. `suite.manifest.json`
2. `suite.scenarios.json`
3. `suite.summary.json`
4. `suite.summary.md`
5. per-scenario run bundles under `runs/ab-*`

Suite-vs-baseline comparison:

```bash
node --import tsx src/testing/cli/compare-suite-baseline.ts \
  --baseline test-reports/suite-<baseline>/suite.summary.json \
  --candidate test-reports/suite-<candidate>/suite.summary.json \
  --threshold-profile docs/examples/eval-threshold-profile.example.json \
  --gate-mode strict \
  --exit-on-regression
```

Comparison output files:

1. `suite.compare.json`
2. `suite.compare.md`

One-command smoke (auto plan, minimal manual):

```bash
ALAN_URL=<alan_api_url> \
ST_URL=<st_api_url> \
COMPANION_JUDGE_URL=<judge_api_url> \
JUDGE_MODEL=<model> \
THRESHOLD_PROFILE=docs/examples/eval-threshold-profile.example.json \
GATE_MODE=core \
PRIMARY_FELT_UNDERSTOOD_THRESHOLD=0 \
PRIMARY_CONTINUE_CHAT_THRESHOLD=0 \
PRIMARY_CHARACTER_THRESHOLD=0 \
SECONDARY_MEMORY_THRESHOLD=0 \
SECONDARY_PROACTIVE_THRESHOLD=-0.1 \
SECONDARY_HESITATE_THRESHOLD=-0.1 \
FAIL_ON_GATE=1 \
bash scripts/eval-harness-smoke.sh
```

Dry run (show generated plan + command only):

```bash
ALAN_URL=http://127.0.0.1:7088 \
ST_URL=http://127.0.0.1:8000 \
COMPANION_JUDGE_URL=http://127.0.0.1:9000 \
DRY_RUN=1 \
bash scripts/eval-harness-smoke.sh
```

This command writes a reproducible bundle:

1. `manifest.json` (git/hash/runtime/inputs)
2. `plan.snapshot.json`
3. `alan/st results + companion verdicts + summaries`
4. `comparison.json`
5. `summary.md`

`comparison.json` now includes both:

1. `primary_failed_axes`
2. `secondary_failed_axes`

Threshold profile support:

1. `--threshold-profile <json>` loads `primary`, `secondary`, `companion`.
2. CLI threshold flags override profile values on the same axis.
3. Missing axes fall back to built-in defaults.

Gate mode:

1. `core` (default): primary + secondary gates
2. `strict`: primary + secondary + full companion gate

Gate exit code policy (`--exit-on-gate-fail` or `FAIL_ON_GATE=1` in smoke):

1. `0`: all gates pass
2. `11`: primary gate failed
3. `12`: secondary gate failed
4. `13`: primary + secondary both failed
5. `14`: full companion gate failed (strict mode only)

Baseline comparison exit code (`compare-suite-baseline --exit-on-regression`):

1. `0`: no regression and gate passes
2. `21`: regression detected (mean delta dropped below threshold)
3. `11/12/13/14`: candidate gate failure under selected mode

Baseline comparison default regression thresholds:

1. primary axes: `0` (candidate should not regress vs baseline)
2. secondary axes: same tolerance as secondary gate defaults
3. full axes: `0` (`non_intrusive_proactivity` allows `-0.1`)

Nightly baseline persistence behavior (`npm run test:companion:nightly`):

1. If `BASELINE_SUMMARY` points to an existing `suite.summary.json`, nightly comparison reuses it as the baseline.
2. If `BASELINE_SUMMARY` is missing/invalid, script falls back to generating a baseline suite in the same run.
3. Each run writes `test-reports/nightly-companion/baseline-next/suite.summary.json` for the next nightly cycle.
4. If present, `suite.manifest.json` is copied alongside `suite.summary.json` for reproducibility trace.

You can run deterministic exit-code verification with local mock endpoints:

```bash
bash scripts/verify-gate-exit-codes.sh
```

This script asserts five scenarios and expected process exit codes:

1. pass -> `0`
2. primary fail -> `11`
3. secondary fail -> `12`
4. both fail -> `13`
5. strict full fail -> `14`

Secondary metrics (objective heuristics) now included in bundle comparison:

1. `memory_continuity_correctness`
2. `proactive_timing_naturalness`
3. `suppress_hesitate_realism`

Primary gate defaults are `0` on each delta axis (Alan-ST):

1. `felt_understood`
2. `continue_chat_intent`
3. `character_distinctiveness`

For quick smoke mode (`run-test --fast`), use a fixed seed to make card
sampling deterministic:

```bash
npx tsx src/testing/cli/run-test.ts --fast --seed 20260304 --report
```

## Success Threshold (v1 recommendation)

Compared to baseline branch:

1. `perceived_understanding` +0.5
2. `reengagement_intent` +0.4
3. `relational_continuity` +0.4
4. `character_distinctiveness` +0.3
5. `non_intrusive_proactivity` not lower than baseline -0.1

These are initial thresholds for gating iteration, not production SLA.
