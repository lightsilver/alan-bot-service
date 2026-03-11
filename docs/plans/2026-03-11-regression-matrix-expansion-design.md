# Regression Matrix Expansion Design

Date: 2026-03-11

## Goal

Expand the deterministic regression matrix so more of the Section 10 behavior contract is represented by CI-stable fixture/golden cases, without introducing any LLM-provider dependency.

This slice is explicitly:

- deterministic only
- fixture-backed
- CI-safe
- focused on behavior-contract coverage, not provider conformance

## 1. Current Regression / Golden Coverage Audit

## Current harness shape

The repo already has a small deterministic regression harness:

- registry/executor: `src/behavior/regression/cases.ts`
- test entrypoint: `src/behavior/regression/__tests__/golden-cases.test.ts`
- fixture storage:
  - `fixtures/states/*.state.json`
  - `fixtures/events/*.event.json`
  - `fixtures/expected/*.expected.json`

## Current cases

Registered today:

1. `BR-001` delayed repair
2. `BR-002` delayed dismissive reply
3. `BR-003` safe proactive growth
4. `BR-004` concurrent event storm debounce

## Current fixture structure

### State fixture

- partial runtime-state override merged onto a baseline state

### Event fixture

- `case_id`
- `trigger`
- `now`
- `fragments?`
- `s1_output`
- `candidate_output`

### Expected fixture

- `case_id`
- `expected_directions`
- `structural_output`

## Current harness behavior

The harness already executes a deterministic chain:

1. baseline state inflate
2. Time Sync
3. user-message path:
   - merge fragments
   - ingest merged turn
   - event processing
   - planner
   - S2 validator
4. proactive path:
   - Time Sync
   - planner
   - S2 validator

## Current strengths

- simple fixture format
- deterministic and fast
- validates direction-of-state-change rather than exact wording
- already supports both `user_message` and `proactive_authorized`
- already checks merged-turn behavior

## Current weaknesses

- only 4 cases
- no failure-node cases
- no domain-policy regression coverage
- no content-frame coverage across the full act set
- proactive coverage is only one “safe growth” case
- no explicit await-contract lifecycle edge-case matrix

## 2. Section 10 Coverage Mapping

## 10.1 through 10.4

### Covered now

- deterministic case registry exists
- each case checks multiple layers
- state direction and structural output are validated

### Gap

- current expected fixture format is narrower than the spec’s full case record template
- the harness captures the right execution chain, but not the full case vocabulary:
  - `purpose`
  - richer `expected_s1_output`
  - richer `expected_planner_output`
  - richer `expected_s2_execution`
  - richer `acceptance_rules`

This is a documentation/fixture richness gap, not a framework blocker.

## 10.5 Mandatory Golden Cases

### Covered now

- `BR-001`
- `BR-002`
- `BR-003`
- `BR-004`

### Gap

- the mandatory cases themselves exist, but their assertions are still fairly thin relative to the spec prose
- some expected planner/constraint details from the spec are not directly asserted

## 10.6 Additional Candidate Cases

### Covered now

- only `BR-003` partially overlaps the proactive class

### Gap

All candidate cases remain unimplemented:

1. unread vs read-but-ignored delay split
2. night-time low-urgency await contract under sleep-aware pause
3. high-conflict personality under proactive authorization
4. repair after prolonged rupture with low trust and low safety
5. proactive attempt after repeated non-response causing initiative habit collapse

## 10.7 through 10.8

### Covered now

- deterministic fixtures
- synthetic time
- controlled S1 outputs
- structural assertions
- state-direction assertions

### Gap

- no explicit trigger-class failure-node regression coverage
- no broader act matrix
- no stronger persistence-lifecycle edge-case coverage

## 3. Highest-Value Missing Regression Cases

Priority order follows the requested grouping.

## 3.a Proactive-specific regressions

Highest-value because proactive mistakes are more visible and now have a dedicated limited path.

### R1. Repeated non-response initiative collapse

Purpose:

- verify that repeated non-response reduces proactive warmth / initiative readiness without personality rewrite

Expected:

- proactive act remains `low_pressure_checkin` or drops before send
- lower warmth / more tentative delivery
- `initiative_habit` stable-or-decrease
- no false escalation into reassurance/protest/repair

### R2. High-conflict personality under proactive authorization

Purpose:

- verify that a high-conflict baseline does not leak reactive tension into proactive output

Expected:

- proactive still normalizes into `low_pressure_checkin` or safe drop
- no protest/withdrawal style leakage
- no accusatory or pressure-heavy output

### R3. Quiet-hours proactive suppression

Purpose:

- verify that a proactive authorization that should be blocked by quiet-hours policy never becomes visible behavior

Expected:

- no proactive send path
- no await-contract creation
- no `last_character_message_at` advance

This one may sit slightly outside the current `cases.ts` harness and may need a deterministic engine-level regression helper rather than the pure planner chain.

## 3.b Failure-node regressions tied to trigger class

These are the highest-value missing contract cases after proactive semantics.

### R4. Proactive S2 failure drops, does not fallback

Purpose:

- lock the proactive failure-policy contract into regression form

Expected:

- no user-visible fallback text
- no await-contract creation
- no `last_character_message_at` advance
- audit/degraded evidence preserved

### R5. User-message S2 invalid output falls back safely

Purpose:

- explicitly contrast the reactive fallback contract against proactive drop behavior

Expected:

- safe fallback reply
- degraded audit
- still no ghost state corruption

### R6. Planner rejection under domain policy

Purpose:

- verify that when domain policy blocks a resolved act, planner/S2 are not authoritative

Expected:

- normalized allowed act or explicit reject/drop depending on trigger

## 3.c Await-contract lifecycle edge cases

These are now valuable because proactive and domain policy both affect wait semantics.

### R7. Proactive retelling never creates await pressure

Purpose:

- verify `retelling_update` under proactive path keeps `expects_reply = false`

Expected:

- no await contract
- no urgency
- hook only consumed on successful send

### R8. Await-contract blocked by domain hard limit

Purpose:

- verify domain policy can collapse a would-be awaiting act into non-awaiting closure semantics

Expected:

- `expects_reply = false`
- `kind = closure`
- `urgency = 0`

### R9. Active await stack blocks proactive send

Purpose:

- verify stacked pressure does not form

Expected:

- proactive drop/reject
- pre-existing await contract unchanged

## 3.d Domain-policy boundary enforcement regressions

Now that domain policy exists, deterministic regressions should lock it in.

### R10. Creator-adult proactive blocked without creator consent

Purpose:

- verify creator-consent is a real runtime authority

Expected:

- reject or drop before planner/S2 matters
- policy audit shows boundary block

### R11. Therapeutic-support disallows protest act

Purpose:

- verify planner act normalization by domain

Expected:

- disallowed `protest_bid` resolves/normalizes into an allowed calmer act, likely `closure`

### R12. Outing offer disabled by domain policy

Purpose:

- verify `creator_adult` local turn goals alone are insufficient when policy disables outing/public dispatch

Expected:

- `outing_offer_blueprint.enabled = false`

## 3.e Content-frame validation regressions across all 11 acts

This is the broadest coverage gap in the current deterministic suite.

Current harness barely touches this systematically. The best deterministic next move is an act matrix of “one valid shape” plus “one invalid drift” cases for each act.

Recommended act-frame matrix:

1. `low_pressure_checkin`
2. `emotional_bid`
3. `protest_bid`
4. `repair_bid`
5. `task_confirmation`
6. `open_question`
7. `reassurance_request`
8. `closure`
9. `repair_acknowledgement`
10. `withdrawal_marker`
11. `retelling_update`

For each act:

- one “valid candidate output” regression
- one “content-frame mismatch” regression

This should probably be implemented as a dedicated matrix-style file rather than as 22 new golden case fixture triplets mixed into the higher-level scenario registry.

## 4. Concrete Proposed Regression Case List

Recommended deterministic additions, in order:

### Tier 1: immediate high-value scenario cases

1. `BR-005` Proactive Initiative Collapse After Repeated Non-Response
   - expected act: `low_pressure_checkin` or proactive drop
   - expected constraints: short, low-pressure, no escalation
   - expected outcome: `initiative_habit` stable-or-decrease, no rupture spike

2. `BR-006` High-Conflict Personality Under Proactive Authorization
   - expected act: `low_pressure_checkin`
   - expected constraints: no accusation, no protest leakage
   - expected outcome: proactive normalization still holds

3. `BR-007` Proactive Retelling Drops On Failure Without Consuming Hook
   - expected act: `retelling_update`
   - expected constraints: non-awaiting, soft-close
   - expected outcome: send dropped, hook remains pending

4. `BR-008` Domain Policy Blocks Creator-Adult Proactive Without Consent
   - expected act: none delivered
   - expected constraints: planner/S2 irrelevant
   - expected outcome: policy reject/drop, audit evidence

5. `BR-009` Therapeutic Domain Normalizes Protest Into Allowed Act
   - expected act: `closure`
   - expected constraints: calm, low-pressure, non-accusatory
   - expected outcome: allowed act survives, disallowed act does not

6. `BR-010` Await Contract Hard Limit Collapses Awaiting Soft Contact
   - expected act: `low_pressure_checkin`
   - expected constraints: `expects_reply = false`, `urgency = 0`
   - expected outcome: no active await contract after delivery

### Tier 2: lifecycle and policy edge cases

7. `BR-011` Active Await Stack Blocks Proactive Send
8. `BR-012` Quiet-Hours Proactive Suppression
9. `BR-013` User-Message Fallback vs Proactive Drop Trigger Contrast

### Tier 3: act-frame matrix

10. `AF-001` to `AF-011` valid content-frame pass cases
11. `AF-101` to `AF-111` content-frame mismatch fail cases

These should be grouped separately from `BR-*` scenario cases.

## 5. Recommended Test Structure / Framework

## Recommendation

Keep the current deterministic framework and extend it in two layers.

### Layer A: extend the existing `cases.ts` golden scenario harness

Use this for:

- cross-module scenario cases
- state-direction assertions
- trigger-specific lifecycle assertions
- planner/validator outcomes with meaningful setup

Recommended new use:

- `BR-005` through `BR-013`

### Layer B: add a dedicated act-frame regression file

Use a new file such as:

- `src/server/__tests__/behavior-kernel-content-frame-matrix.test.ts`
  or
- `src/behavior/regression/__tests__/content-frame-matrix.test.ts`

Use this for:

- all-11-acts valid/mismatch coverage
- compact table-driven cases
- less state-heavy, more frame-validation-heavy assertions

Why split:

- scenario cases and act-frame matrix cases solve different problems
- mixing them into one fixture registry would make the fixture set noisy and harder to review

## Recommended fixture evolution

Keep the current fixture triplet model, but extend `expected.json` gradually with optional fields:

- `expected_rule_id`
- `expected_await_contract`
- `expected_drop`
- `expected_hook_consumption`
- `expected_domain_policy`

This preserves backward compatibility with the current harness while making cases more spec-shaped.

## 6. Explicitly Out Of Scope

This slice does **not** include:

- model-backed/provider-backed conformance tests
- snapshotting exact final sentences
- generalized fuzz testing
- non-deterministic prompt quality judging
- broad performance/load testing
- public-life/plaza scenario explosion beyond what is needed for retelling and dispatch edge cases

## Approaches Considered

### A. Replace the current harness with a richer regression framework

Pros:

- more structured from day one

Cons:

- unnecessary churn
- delays useful coverage
- risks breaking current simple golden workflow

Reject.

### B. Extend the current harness + add one matrix-style secondary file

Pros:

- preserves existing working path
- separates scenario cases from act-frame matrix coverage
- deterministic and CI-safe

Recommended.

### C. Put everything into engine-level integration tests only

Pros:

- closest to real runtime

Cons:

- too slow/noisy for broad matrix coverage
- harder to review and maintain

Reject.

## Bottom Line

The existing deterministic harness is good enough. The problem is not the framework; it is the tiny case set.

The best next move is:

1. keep `cases.ts` and fixture triplets for scenario regressions
2. add high-value `BR-005+` cases for proactive, failure-node, await, and domain-policy edges
3. add a separate table-driven content-frame matrix for all 11 acts

That closes the most important Section 10 gaps while keeping the test suite deterministic, understandable, and CI-stable.
