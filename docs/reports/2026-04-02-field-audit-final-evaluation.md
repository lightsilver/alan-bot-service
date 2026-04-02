# Field Audit Final Evaluation

Date: 2026-04-02

## Scope

This evaluation covers:

1. latest Field Contract Matrix export
2. public-card `custom_emotions` backfill on test Supabase and production PG
3. real non-empty `custom_deltas` verification
4. real non-empty `cognitive_modifiers[*]` verification
5. create/generate helper alignment so newly created cards ship the same seeded field set

Per operator instruction, `social_actions` is intentionally excluded from this phase.

## Matrix Artifact

Latest matrix artifacts generated from production trace:

- `reports/field-contract-matrix-2026-04-02.md`
- `reports/field-contract-matrix-2026-04-02.csv`
- `reports/field-contract-matrix-2026-04-02.xml`
- `reports/field-contract-matrix-2026-04-02.json`

Trace used:

- `b9987702-4a37-42a1-ba5e-411bc8aca3db`
- workspace `d5b4e505-68ac-4027-ba9d-ed050061513c`

Matrix summary:

- total fields: `52`
- verified: `48`
- expected_empty: `4`
- missing_evidence: `0`

Baseline `expected_empty` fields on that trace were:

1. `card_data.custom_emotions`
2. `s1.custom_deltas`
3. `s1.social_actions`
4. `cognitive_modifiers[*]`

The rest of this report explains how the first, second, and fourth items were moved from "baseline expected_empty" to explicit targeted evidence.

## Public Backfill

The `jealousy` custom emotion seed was written into all public active cards in:

1. test Supabase
2. production PG (`usa-ny`)

Seed content:

- name: `jealousy`
- range: `[0, 1]`
- baseline: `0.2`
- projection:
  - `anger: 0.5`
  - `anxiety: 0.3`
  - `longing: 0.2`
  - `trust: -0.2`
- `max_step: 0.08`

Verification counts:

- test Supabase:
  - base profiles with `jealousy`: `17`
  - locale profiles with `jealousy`: `34`
- production PG:
  - base profiles with `jealousy`: `17`
  - locale profiles with `jealousy`: `34`

Backups saved locally:

- `reports/test-supabase-public-custom-emotions-backup.json`
- `reports/prod-public-custom-emotions-backup.tsv`

## `custom_emotions` / `custom_deltas`

### Production real trace

Trace:

- `843c7f72-b456-4afc-b675-b9355c1aa6da`
- workspace `a2517ad6-daf3-4dc1-bc89-c984f446146b`
- character `a2517ad6-daf3-4dc1-bc89-c984f446146b`

Verified facts:

1. `card_authoring_metadata.custom_emotions` is non-empty in trace
2. `system1_output_raw.custom_deltas` is non-empty in trace
3. `metrics.degraded = false`
4. `emotion.custom_state.jealousy` increased above baseline in the user-visible response payload

Raw evidence:

- `card_authoring_metadata.custom_emotions`:
  - `{"jealousy":{"range":[0,1],"baseline":0.2,"max_step":0.08,"projection":{"anger":0.5,"trust":-0.2,"anxiety":0.3,"longing":0.2}}}`
- `system1_output_raw.custom_deltas`:
  - `{"jealousy": 0.25}`
- response `emotion.custom_state.jealousy`:
  - `0.357429185149325`

Evaluation:

- `card_data.custom_emotions`: **verified**
- `s1.custom_deltas`: **verified**

## `cognitive_modifiers[*]`

This field required two distinct validations:

### A. Logic validation: prove whether repo-shipped `primary/full` auto-generates modifiers

Controlled production experiment:

- seeded an expired `await_contract`
- ran a real `/soulvai2/chat`
- inspected trace `a227957b-c224-41f9-9212-0a914d67e5a9`

Observed:

1. `behavior_state_pre.await_contract` remained `active`
2. `behavior_state_post.await_contract` remained `active`
3. `behavior_state_pre.cognitive_modifiers = []`
4. `behavior_state_post.cognitive_modifiers = []`

Interpretation:

- repo-shipped `primary/full` does **not** currently run the `time-sync` breach path that would auto-add `feeling_ignored`
- therefore automatic modifier creation is not a main-path production behavior today

This was an important audit finding, not a failure to observe.

### B. Actual validation: prove non-empty production consumption on the main path

Controlled production state seed:

- workspace: `a2517ad6-daf3-4dc1-bc89-c984f446146b`
- synthetic user: `field-audit-cogmods-user`
- seeded `cognitive_modifiers`:
  - `[{"tag":"feeling_ignored","intensity":64,"ttl_hours":24}]`

Real chat trace:

- `6dbb3272-b8b9-400c-8ba4-7e7c0c65d847`

Observed:

1. journald:
   - `[clawti-engine] full-path-context-built ... cognitive_modifiers=1 ...`
2. trace `behavior_state_pre.cognitive_modifiers`:
   - `[{"tag":"feeling_ignored","intensity":64,"ttl_hours":24}]`
3. trace `behavior_state_post.cognitive_modifiers`:
   - `[{"tag":"feeling_ignored","intensity":64,"ttl_hours":24}]`
4. prompt context contained:
   - `认知修饰器：feeling_ignored(64)`

Evaluation:

- actual production main-path read/consume behavior for non-empty `cognitive_modifiers[*]` is **verified**
- automatic production write-path on repo-shipped `primary/full` is **not** verified and should not be claimed

## Create/Generate Alignment

To prevent future drift, creation-time generation now ships the same default custom emotion seed.

Implemented:

1. new default seed module:
   - `src/card-import/generator/default-custom-emotions.ts`
2. generator assembly now includes the default `jealousy` custom emotion in generated `behavioral_engine`
   - `src/card-import/generator/alan-assembler.ts`
3. card-generation docs updated
   - `docs/CARD-GENERATION-GUIDE.md`

Validation:

- `pnpm exec vitest run src/card-import/__tests__/card-import.test.ts src/server/routes/__tests__/admin.test.ts`
- `pnpm exec tsc --noEmit`

Both passed.

## Final Evaluation

### What is now complete

1. latest matrix report exists with Excel-openable export
2. all 17 public active cards on test Supabase and production PG now carry the seeded `jealousy` custom emotion
3. `card_data.custom_emotions` has non-empty production evidence
4. `s1.custom_deltas` has non-empty production evidence
5. `cognitive_modifiers[*]` has non-empty production read/consume evidence on the main path
6. create/generate helper path now emits the same default custom emotion seed for new cards

### What must be stated honestly

1. `social_actions` was intentionally skipped in this phase
2. `cognitive_modifiers[*]` automatic write-path is not part of repo-shipped `primary/full` production behavior today
3. the non-empty `cognitive_modifiers[*]` production proof in this phase is a controlled seeded-state validation, not spontaneous main-path generation

### Bottom line

For the requested scope excluding `social_actions`:

- `custom_emotions`: done
- `custom_deltas`: done
- `cognitive_modifiers[*]`: done for actual non-empty production consumption, with architectural caveat documented

The remaining gap is not evidence collection. It is architecture:

- auto-generating `cognitive_modifiers[*]` on the repo-shipped main path still requires `primary/full` lifecycle convergence or explicit main-path state-settlement work.
