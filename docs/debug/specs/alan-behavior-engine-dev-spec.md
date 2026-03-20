# Alan Behavior Engine Development Spec

> Status: Draft
> Scope: Implementation-ready architecture spec derived from the active debug remediation PRD

## 1. Purpose & Philosophy

Alan 行为引擎不追求生物学意义上的“人脑模拟”。

它的本质是一个**状态驱动的、多阶段的、受约束的 Agent Runtime**：借鉴人类认知与行为的外显规律，但优先服务于工程可控性，而非神经科学还原度。

本引擎的目标不是复制心智本身，而是在明确边界之内，构建一个可部署、可调试、可审计、可商业化的行为计算系统。

最高优先级为：

1. **可控性**：行为必须受契约、策略层和边界规则约束
2. **可审计性**：状态变化、规划结果、失败路径都必须可追踪
3. **域隔离**：不同业务场景必须在机制共享、策略隔离的前提下运行
4. **运行可靠性**：失败必须可恢复、可回滚、不可留下幽灵状态

因此，本系统不是“模拟人脑”，而是“工程化的认知—行为近似系统”。

This document converts the active debug remediation PRD into an implementation-oriented development spec.

Primary source of requirements:
- `docs/debug/prd/prd-alan-debug-remediation-v1.md`

This spec currently defines the **Behavior Kernel V1** of Alan: the private-chat behavior core plus the adjacent governance surfaces it depends on.

It should not be read as the complete Alan product architecture in isolation. Character compilation/import and public life/plaza are now recognized as distinct upstream and parallel systems, even though this document hosts their interface contracts.

## 2. Document Sections

This spec will be filled in incrementally and must eventually freeze the following:

1. Runtime state schema
2. Workspace-to-state mapping rules
3. Time Sync rules
4. Event Processor contract
5. S1 canonical schema and transport policy
6. Trigger Policy Matrix
7. Domain policy, goals, and tool orchestration
8. Reply Behavior Planner schema
9. S2 execution contract
10. Test and regression case matrix
11. Failure policy matrix
12. Observability and debugging contract
13. Character compilation and import contract
14. Public life, moments, and plaza contract

## 3. Current Priority

Current priority is to freeze the runtime state schema and then define per-module ownership of each field. In the re-baselined architecture, this work is now explicitly the kernel layer, not the whole product.

Behavior Kernel V1 should be preserved as the private-chat core while canonical character compilation/import and public life/plaza continue as separate upstream and parallel systems.

---

## 4. Runtime State Schema (Frozen V1 Draft)

### 4.1 Design Principles

The runtime state is the **truth source** of Alan’s behavior engine.

Rules:

1. Store slow variables, persistent relationship variables, and lifecycle objects.
2. Do not store transient reasoning traces as part of runtime state.
3. Do not store generated reply text in runtime state.
4. Every field must have:
   - a type,
   - a valid range,
   - a persistence rule,
   - one owning updater.
5. Runtime state must be explainable to humans inspecting the system during debugging.

The runtime state is not a cache. It is the canonical persistent slice that later modules read and update.

### 4.2 Top-Level Shape

```json
{
  "schema_version": 1,
  "identity": {
    "tenant_id": "default",
    "character_id": "alan_base_01",
    "user_id": "user_9527",
    "session_id": "session_8848"
  },
  "temporal_context": {
    "last_user_message_at": "2026-03-07T03:00:00Z",
    "last_character_message_at": "2026-03-07T03:01:20Z",
    "awaiting_reply_from": "none",
    "turn_count": 142,
    "cadence_baseline_hours": 6.0,
    "interaction_momentum": 58
  },
  "relationship_profile": {
    "familiarity_score": 64,
    "trust_score": 87,
    "attachment_score": 72,
    "safety_score": 84,
    "initiative_habit": 38,
    "rupture_load": 6,
    "power_dynamic": -10
  },
  "personality_profile": {
    "initiative": 18,
    "inhibition": 82,
    "expressivity": 34,
    "attachment_need": 68,
    "boundary_sensitivity": 62,
    "conflict_reactivity": 27
  },
  "goal_stack": {
    "domain_goals": ["maintain_engagement"],
    "character_goals": ["preserve_connection"],
    "turn_goals": ["acknowledge_and_probe"]
  },
  "current_emotion_state": {
    "valence": 6,
    "arousal": 34,
    "sparse_tags": {
      "longing": 41,
      "anticipation": 16
    }
  },
  "cognitive_modifiers": [
    {
      "tag": "honeymoon_phase",
      "intensity": 62,
      "ttl_hours": 168
    }
  ],
  "threshold_overrides": {
    "trigger_initiative": -12,
    "trigger_protest": 6
  },
  "await_contract": {
    "status": "none"
  }
}
```

### 4.3 `identity`

Purpose:

1. Uniquely identify which persistent behavioral slice this state belongs to.
2. Separate tenant scope, character scope, user scope, and current session scope.

Fields:

- `tenant_id: string`
- `character_id: string`
- `user_id: string`
- `session_id: string`

Rules:

1. Long-lived behavioral truth should generally be keyed by `tenant_id + character_id + user_id`.
2. `session_id` is a current activity marker and may rotate without resetting the underlying relationship state.
3. `identity` fields are metadata, not behavioral variables.

### 4.4 `temporal_context`

Purpose:

1. Hold time-sensitive context needed by Time Sync and event interpretation.
2. Keep time mechanics separate from relationship and emotion semantics.

Fields:

- `last_user_message_at: ISO8601 string | null`
- `last_character_message_at: ISO8601 string | null`
- `awaiting_reply_from: "none" | "user" | "character"`
- `turn_count: integer >= 0`
- `cadence_baseline_hours: float >= 0`
- `interaction_momentum: integer 0..100`

Rules:

1. `awaiting_reply_from` is a lightweight marker and must not replace the richer `await_contract` object.
2. `cadence_baseline_hours` is the learned baseline interaction rhythm for this relationship.
3. `interaction_momentum` measures recent warming/cooling of interaction cadence and should be treated as a relationship-temporal hybrid variable.
4. `turn_count` is monotonic for the current identity scope.

### 4.5 `relationship_profile`

Purpose:

1. Hold the current relationship state between the character and this specific user.
2. Separate “who the character is” from “what this relationship currently feels like.”

Fields (all integer unless noted otherwise):

- `familiarity_score: 0..100`
- `trust_score: 0..100`
- `attachment_score: 0..100`
- `safety_score: 0..100`
- `initiative_habit: 0..100`
- `rupture_load: 0..100`
- `power_dynamic: -100..100`

Field meanings:

- `familiarity_score`: how normalized each other’s presence is
- `trust_score`: belief that the other party is fundamentally reliable or well-intentioned
- `attachment_score`: strength of emotional bonding / importance of the relationship
- `safety_score`: how safe it feels to be emotionally open with this user
- `initiative_habit`: how habitual it has become to proactively reach out to this user
- `rupture_load`: unresolved relational injury / strain carried forward
- `power_dynamic`: stance bias from submissive to dominant in the relationship

Rules:

1. `trust_score` and `safety_score` must remain distinct. They are not aliases.
2. `rupture_load` should not automatically decay to zero without repair or compensating events.
3. `initiative_habit` changes more slowly than short-lived emotion tags.
4. `power_dynamic` is optional in phase 1 execution logic but remains part of the schema.

### 4.6 `personality_profile`

Purpose:

1. Hold stable or slow-changing personality parameters that shape interpretation and behavior.
2. Represent “this character’s enduring tendencies,” not relationship-specific adaptation.

Fields (all integer 0..100):

- `initiative`
- `inhibition`
- `expressivity`
- `attachment_need`
- `boundary_sensitivity`
- `conflict_reactivity`

Field meanings:

- `initiative`: baseline tendency to initiate interaction
- `inhibition`: reluctance / restraint / fear of imposing
- `expressivity`: tendency to externalize emotion through language and pacing
- `attachment_need`: desire for closeness, reassurance, and relational presence
- `boundary_sensitivity`: sensitivity to rejection, distance, disrespect, or overstepping
- `conflict_reactivity`: tendency to escalate, protest, or destabilize during rupture

Rules:

1. These variables should originate from static asset mapping plus explicit author overrides.
2. They should not be heavily mutated by single events.
3. Runtime code may allow very slow drift only if explicitly designed later; phase 1 treats them as stable.

### 4.7 `goal_stack`

Purpose:

1. separate goal and agenda from stable personality,
2. allow the engine to pursue domain, character, and turn-level objectives without contaminating personality semantics,
3. provide a structured target layer for Planner and Tool Orchestration.

Fields:

- `domain_goals: string[]`
- `character_goals: string[]`
- `turn_goals: string[]`

Rules:

1. `domain_goals` come from product/domain policy and may include commercial, therapeutic, or engagement objectives.
2. `character_goals` represent long-lived role-consistent aims such as preserving connection, testing trust, or maintaining dominance.
3. `turn_goals` are ephemeral and may be rewritten frequently by current context.
4. Goals are not personality traits and must not be stored inside `personality_profile`.
5. Goals may influence Planner behavior, but must still be constrained by domain policy and hard boundaries.

### 4.8 `current_emotion_state`

Purpose:

1. Hold the present affective slice after Time Sync and event updates.
2. Separate dense base mood from sparse salient emotion tags.

Fields:

- `valence: integer -100..100`
- `arousal: integer 0..100`
- `sparse_tags: Record<string, integer 0..100>`

Rules:

1. `valence` is the overall polarity / emotional weather.
2. `arousal` is activation / emotional energy.
3. `sparse_tags` should remain sparse; only salient tags belong here.
4. Phase 1 does not require negative sparse-tag values. Tag semantics should be carried by tag name itself.
5. `current_emotion_state` is expected to change frequently.

### 4.9 `cognitive_modifiers`

Purpose:

1. Hold temporary interpretive biases and relationship-local buffs/debuffs.
2. Provide S1 with structured, durable context that is stronger than raw history snippets.

Shape:

```json
{
  "tag": "feeling_ignored",
  "intensity": 64,
  "ttl_hours": 24
}
```

Fields:

- `tag: string`
- `intensity: 0..100`
- `ttl_hours: float >= 0`

Rules:

1. Modifiers are temporary and must be Time Sync-compatible.
2. They should decay or expire over time.
3. The schema intentionally stores modifiers as objects rather than plain strings so they can evolve predictably.
4. Phase 1 should keep the tag vocabulary small and interpretable.

### 4.10 `threshold_overrides`

Purpose:

1. Hold dynamic per-state adjustments to otherwise static behavioral thresholds.
2. Avoid duplicating the full threshold system inside runtime state.

Shape:

- sparse key-value object
- values are relative offsets, not absolute thresholds

Example:

```json
{
  "trigger_initiative": -12,
  "trigger_protest": 6
}
```

Rules:

1. Recommended range per override: `-30..30`
2. Only currently active overrides should be stored.
3. This object should remain sparse and small.

### 4.11 `await_contract`

Purpose:

1. Serve as the bridge between past message emission and future waiting-based state evolution.
2. Encode whether a reply is meaningfully expected, on what terms, and with what emotional risk.

Allowed forms:

#### Empty form

```json
{ "status": "none" }
```

#### Active form

```json
{
  "status": "active",
  "target": "user",
  "kind": "emotional_bid",
  "urgency": 4,
  "temporal_bounds": {
    "created_at": "2026-03-07T10:00:00Z",
    "soft_expires_at": "2026-03-07T10:30:00Z",
    "hard_expires_at": "2026-03-07T14:00:00Z",
    "sleep_pause_enabled": true
  },
  "breach_penalty": {
    "rupture_weight": "high",
    "safety_weight": "medium"
  }
}
```

Rules:

1. `await_contract` must be an object, not a boolean and not a single string flag.
2. `status` should be one of:
   - `none`
   - `active`
   - `resolved`
   - `expired`
3. `urgency` should use a small discrete scale such as `0..5`.
4. `await_contract` is the only state object allowed to explicitly encode waiting semantics.
5. `await_contract` lifecycle must be handled by dedicated logic rather than implicit side effects.

### 4.12 Explicit Omissions

The runtime state must NOT directly store:

1. raw S1/S2 prompt text,
2. raw S1 reasoning chains,
3. generated final reply text as long-term state,
4. duplicated copies of static card prose when a mapped profile is sufficient.

### 4.13 Open Questions Carried Forward

The following are intentionally not frozen yet and must be resolved in later sections:

1. Exact storage backend and keying strategy for long-lived runtime state.
2. Whether `power_dynamic` is phase-1 active or phase-2 deferred.
3. Which static workspace files map into `personality_profile` and which require explicit new config files.
4. Which fields are user-specific, session-specific, or character-global in persistent storage.
5. How `domain_profile` or capability upgrades/downgrades should migrate or cold-start domain-specific state extensions without causing state tearing.

---

## 5. Field Ownership and Update Responsibility (Frozen V1 Draft)

This section defines which module is allowed to update which runtime-state fields.

Rule:

- each mutable field must have one primary owner,
- other modules may read it,
- no other module may silently write it.

This is the main anti-spaghetti rule of the behavior engine.

### 5.1 Ownership Matrix

| State Area | Primary Owner | Read By | Notes |
|---|---|---|---|
| `identity.*` | Session / State bootstrap layer | all modules | Metadata only; not behavior logic |
| `temporal_context.last_user_message_at` | Event ingestion layer | Time Sync, Event Processor, Planner | Written when a user-originated event is accepted |
| `temporal_context.last_character_message_at` | Delivery completion / message commit layer | Time Sync, Event Processor, Planner | Written only after an outgoing user-visible message is actually committed |
| `temporal_context.awaiting_reply_from` | Await Contract manager | Time Sync, Event Processor | Lightweight mirror only; must not diverge from `await_contract` |
| `temporal_context.turn_count` | Event ingestion layer | analytics, Planner, debug tools | Monotonic counter |
| `temporal_context.cadence_baseline_hours` | Relationship cadence learner | Time Sync, Event Processor, Planner | Slow-learning variable |
| `temporal_context.interaction_momentum` | Time Sync + Event Processor | Planner, S1 | Jointly updated by time decay and event outcome |
| `relationship_profile.*` | Event Processor + Time Sync | S1, Planner, policy layer | Relationship truth source |
| `personality_profile.*` | Static asset mapper / author override layer | Time Sync, Event Processor, S1, Planner | Runtime reads only in phase 1 |
| `goal_stack.*` | Goal policy / agenda manager | Event Processor, Planner, Tool Orchestration | Goals and agendas are separate from personality |
| `current_emotion_state.*` | Time Sync + Event Processor | S1, Planner, delivery policy | Frequently updated state slice |
| `cognitive_modifiers[*]` | Time Sync + Event Processor | S1, Planner | Time Sync handles decay; Event Processor handles add/remove semantics |
| `threshold_overrides.*` | Policy / behavior-threshold manager | Planner, Trigger Policy Matrix | Sparse dynamic threshold offsets only |
| `await_contract` | Reply Behavior Planner + Await Contract manager | Time Sync, Event Processor, Trigger Policy Matrix | Planner proposes blueprint; contract manager materializes final object |

### 5.2 Module Responsibilities

#### State Bootstrap Layer

Responsibilities:

1. create an initial valid runtime state when none exists,
2. apply schema defaults,
3. ensure `schema_version` is present,
4. migrate older state snapshots forward when necessary.

May write:

- `schema_version`
- `identity.*`
- default values for all required state blocks on first creation

Must not perform semantic emotional or relationship updates.

#### Static Asset Mapper

Responsibilities:

1. map workspace static assets into stable author-facing/runtime-stable configuration,
2. derive `personality_profile` defaults,
3. derive baseline emotional and threshold parameters,
4. load explicit author overrides if present.

May write:

- `personality_profile.*`
- initial threshold baseline inputs
- initial emotion baselines used by bootstrap

Must not write live relationship state.

#### Event Ingestion Layer

Responsibilities:

1. accept external events,
2. normalize event source and timestamp,
3. increment turn count,
4. stamp user-originated message times.

May write:

- `temporal_context.last_user_message_at`
- `temporal_context.turn_count`

Must not directly write relationship scores, modifiers, or await contracts.

#### Time Sync

Responsibilities:

1. compute elapsed-time effects,
2. decay or ferment emotion state,
3. decay or expire cognitive modifiers,
4. update waiting-derived pressure,
5. update time-sensitive relationship state.

May write:

- `temporal_context.interaction_momentum`
- `current_emotion_state.*`
- `cognitive_modifiers[*]`
- time-driven changes to `relationship_profile.*`
- `await_contract.status` only when contract naturally expires by rule

Must not:

- create new outgoing messages,
- interpret semantic meaning of new user text,
- create new await contracts,
- decide whether the character will speak.

#### Event Processor

Responsibilities:

1. mechanically settle reply arrival,
2. prepare event interpretation context,
3. call S1,
4. apply bounded emotional and relationship deltas,
5. update modifiers and post-event relationship state.

May write:

- `relationship_profile.*`
- `current_emotion_state.*`
- `cognitive_modifiers[*]`
- `temporal_context.interaction_momentum`
- `await_contract.status` when a waiting reply is resolved

Must not:

- generate user-visible final text,
- directly define final delivery shape,
- directly create final await contracts for future outgoing messages.

#### S1 (Interpretive Layer)

Responsibilities:

1. interpret the meaning of the current event against the current state,
2. output structured hints and semantic signals,
3. remain transport-independent at the contract level.

May output suggestions, but does not write runtime state directly.

Must not:

- directly mutate stored state,
- generate final delivery-ready text,
- materialize persistent await contracts.

#### Reply Behavior Planner

Responsibilities:

1. turn state + S1 interpretation into a reply blueprint,
2. decide action suggestions,
3. define speech act, content strategy, interaction constraints, and await-contract blueprint,
4. decide whether a future reply should be expected.

May write (through its committed output):

- `await_contract` blueprint inputs that the Await Contract manager materializes

Must not:

- directly write final delivery timestamps,
- directly mutate relationship scores,
- directly send text to the user.

#### Goal Policy / Agenda Manager

Responsibilities:

1. materialize domain goals, character goals, and turn goals into the runtime state,
2. keep goal logic separate from personality and relationship state,
3. expose the active agenda stack to Planner.

May write:

- `goal_stack.*`

Must not:

- directly generate final text,
- directly bypass domain policy or hard boundaries.

#### Tool Orchestration Layer

Responsibilities:

1. decide whether a planner-requested tool action should execute,
2. route that request to a stronger tool-capable model or internal executor,
3. return structured tool results back into the behavior pipeline as internal context.

May write:

- ephemeral `tool_result_context` artifacts

Must not:

- directly impersonate the roleplay model,
- bypass planner or domain policy,
- directly mutate relationship state except through approved downstream processors.

#### Await Contract Manager

Responsibilities:

1. materialize planner output into a concrete `await_contract`,
2. compute temporal bounds from urgency, context, cadence, and circadian modifiers,
3. mirror `awaiting_reply_from` when needed,
4. mark contracts active/resolved/expired.

May write:

- `await_contract`
- `temporal_context.awaiting_reply_from`

Must not:

- reinterpret message semantics,
- change relationship variables by itself except via contract lifecycle transitions explicitly defined in Time Sync / Event Processor.

#### S2 (Execution Layer)

Responsibilities:

1. realize the planner blueprint as natural language,
2. follow content and interaction constraints,
3. respect delivery-style-compatible phrasing.

Writes no runtime state directly.

Must not:

- invent a different contract,
- override planner decisions,
- mutate relationship or emotional state,
- create new topics beyond allowed budget.

#### Delivery Layer

Responsibilities:

1. split or format already-approved content,
2. schedule segments according to delivery style,
3. commit the actual emitted message(s),
4. stamp `last_character_message_at` after message emission is committed.

May write:

- `temporal_context.last_character_message_at`

Must not:

- reinterpret content semantics,
- change relationship variables,
- silently expand information budget.

### 5.3 Shared Read-Only Inputs

The following may be widely read, but must still obey the ownership rules above:

1. `personality_profile`
2. `goal_stack`
3. `relationship_profile`
4. `current_emotion_state`
5. `cognitive_modifiers`
6. `await_contract`

Read access is broad. Write access is narrow.

### 5.4 Write Discipline Rules

1. No module may both interpret semantics and finalize delivery timestamps.
2. No module may both generate final natural language and create final relationship-state mutations.
3. S1 and S2 are both pure semantic processors from the perspective of persistent state.
4. All persisted updates must pass through a bounded merge/apply layer.
5. If two modules need to affect the same field, one must be designated primary owner and the other must emit hints only.

### 5.5 Resolved Decisions

1. `interaction_momentum` remains jointly updated.
   - Time Sync owns natural cooling / decay.
   - Event Processor owns event-driven heating / reinforcement.
   - This variable intentionally remains a hybrid relationship-temporal variable.
2. `threshold_overrides` remains inside the runtime state record.
   - It is sparse, latency-sensitive, and tightly coupled to behavior evaluation.
   - Phase 1 does not introduce a separate policy state round-trip for this object.
3. Delivery commit timestamps are written per message batch, not per segment.
   - `last_character_message_at` tracks the committed outgoing batch boundary.
   - Per-segment timestamps are unnecessary for Time Sync V1 and would create avoidable complexity.

### 5.6 Remaining Open Questions

1. Which static workspace files map into `personality_profile` and which require explicit new config files.
2. Which fields are user-specific, session-specific, or character-global in persistent storage beyond the phase-1 default keying strategy.

---

## 6. Trigger Policy Matrix (Frozen V1 Draft)

### 6.1 Purpose

The Trigger Policy Matrix is the control layer that determines which pipeline stages a given trigger is allowed to enter, what it is allowed to create, and how failure should be handled.

This matrix exists to keep:

1. user-facing interaction triggers,
2. internal scheduling ticks, and
3. proactive-authorized send events

from collapsing into one undifferentiated control path.

### 6.2 Policy Columns

Each trigger policy row must define:

- `who_can_emit`
- `requires_preflight`
- `must_run_time_sync`
- `must_run_s1`
- `must_run_planner`
- `may_run_s2`
- `may_create_await_contract`
- `delivery_scope`
- `failure_policy`
- `user_visibility`

### 6.3 Failure Policy Vocabulary

Phase-1 failure policies:

- `recover_then_error`
  - attempt recovery chain first; if it still fails, return a structured failure
- `recover_then_drop`
  - attempt recovery chain first; if it still fails, drop the user-visible action but preserve audit evidence
- `state_only`
  - update internal state only; no user-visible text generation path
- `scheduler_skip`
  - skip the user-visible behavior pipeline entirely
- `retry_lite_then_drop`
  - allow only lightweight retry behavior before dropping

### 6.4 Trigger Matrix

| Trigger | Who Can Emit | Requires Preflight | Must Run Time Sync | Must Run S1 | Must Run Planner | May Run S2 | May Create Await Contract | Delivery Scope | Failure Policy | User Visibility |
|---|---|---|---|---|---|---|---|---|---|---|
| `user_message` | user / frontend | `runtime_micro` | yes | yes | yes | yes | yes | planner-defined full scope | `recover_then_error` | user-visible or explicit structured failure |
| `direct_message` | user / private channel | `runtime_micro` | yes | yes | yes | yes | yes | planner-defined full scope | `recover_then_error` | user-visible or explicit structured failure |
| `proactive_authorized` | proactive evaluator only | `policy + runtime_micro` | yes | yes | yes | yes | yes, usually low-pressure | default to `single`, `short_split`, or `minimal` | `recover_then_drop` | only visible on successful send |
| `heartbeat_tick` | scheduler only | none | optional lightweight | no | no | no | no | none | `scheduler_skip` | internal only |
| `social_notification` | social / event bus | `runtime_micro` | yes | yes | optional by policy | optional by policy | no by default | default `single` or `minimal` if upgraded to visible reply | `retry_lite_then_drop` | only visible if promoted to a user-visible action |
| `system_event` | internal engine / admin / automation | `runtime_micro` | yes | event-dependent | usually no | usually no | no | none | `state_only` | internal only |
| `fact_sync` | memory / sync pipeline | none | yes | no | no | no | no | none | `state_only` | internal only |
| `cron` | scheduler only | none | optional lightweight | no | no | no | no | none | `scheduler_skip` | internal only |
| `monetization_event` | commerce / billing integration | `runtime_micro` | yes | yes | yes | optional by policy | no by default | planner-defined if promoted to visible reward response | `retry_lite_then_drop` | visible only if domain policy promotes it |

### 6.5 Trigger Semantics

#### `user_message`

Rules:

1. This is the strongest interactive trigger class.
2. It must pass through Time Sync, S1, and Planner.
3. It may create an `await_contract` if the Planner blueprint says so.
4. If S1 recovery fails, the system must not silently degrade into a normal-looking S2 reply.
5. Failure must be exposed as a structured error path.

#### `direct_message`

Rules:

1. Treated similarly to `user_message` in phase 1.
2. Channel-specific style differences may be added later, but failure semantics remain aligned with `user_message`.

#### `proactive_authorized`

Rules:

1. This is not a scheduler tick. It is a proactive event that has already passed the proactive evaluator.
2. It must run through Time Sync, S1, and Planner.
3. It may create an `await_contract`, but defaults should be lower-pressure than many user-message cases.
4. If it fails after recovery attempts, it should drop rather than produce a fake degraded user-visible reply.

#### `heartbeat_tick`

Rules:

1. This is a control/scheduling trigger, not a conversational trigger.
2. It may run lightweight Time Sync or proactive evaluation.
3. It must not directly enter S2 or emit user-visible message text.
4. It is not allowed to create `await_contract`.

#### `social_notification`

Rules:

1. This trigger may require interpretation, so S1 is allowed.
2. Planner and S2 are policy-dependent rather than automatic.
3. By default it should not create `await_contract`.
4. This class should not be allowed to behave like a standard user-message reply loop.

#### `system_event`

Rules:

1. This class is primarily for internal state updates or system-side context changes.
2. It is not a normal user-visible conversation trigger.
3. It may pass through S1 only if a specific event semantics reason exists.

#### `fact_sync`

Rules:

1. Pure internal state/memory synchronization.
2. Must not enter user-visible generation paths in phase 1.

#### `cron`

Rules:

1. A scheduling source only.
2. Must not directly become a user-visible conversational event.

#### `monetization_event`

Rules:

1. This is a commerce-layer signal and must never be treated as plain chat text.
2. It may be promoted into S1/Planner processing only if domain policy explicitly allows monetization-aware behavior.
3. It must not automatically create an `await_contract` by itself.
4. It is the reserved trigger for future gratitude, unlock, or reward-linked interaction flows.

### 6.6 Await Contract Permissions

Only the following trigger classes may create a new `await_contract` in phase 1:

1. `user_message`
2. `direct_message`
3. `proactive_authorized`

Even for these triggers, contract creation is still planner-governed.

All internal scheduler and sync triggers are forbidden from directly creating a new waiting contract.

### 6.7 Delivery Scope Rules

1. `user_message` and `direct_message` may use the full planner-approved delivery space.
2. `proactive_authorized` should default to lower-pressure delivery styles unless the planner explicitly escalates.
3. Internal triggers must not enter user-visible multi-message delivery by default.

### 6.8 Governance Rules

1. `heartbeat_tick` and `proactive_authorized` are not the same trigger and must remain distinct.
2. Internal triggers and user-facing triggers must not share the same default failure policy.
3. If a trigger is not allowed to enter S2, no downstream component may silently upgrade it into S2 execution.
4. The matrix is the final authority for trigger permissions unless a later spec revision explicitly supersedes it.

---

## 7. Domain Policy Layer (Frozen V1 Draft)

### 7.1 Purpose

The Domain Policy Layer is the architecture shield that isolates different product modes so the same underlying behavior engine can support multiple business domains without contaminating one another.

The key principle is:

- **mechanism is shared**
- **policy is isolated**

The behavior engine may provide generic capabilities, but domain policy decides which capabilities are visible, allowed, amplified, or blocked in a given product mode.

### 7.2 Why This Layer Exists

Without domain isolation, the same planner, state, and generation pipeline would eventually leak adult-domain, high-intimacy, or commercially optimized behavior into domains where it is unsafe or inappropriate.

This layer exists to prevent:

1. medical/therapeutic support modes from inheriting adult or manipulative behavior patterns,
2. creator-adult flows from polluting safe companion experiences,
3. product-specific monetization logic from contaminating the core behavior engine.

### 7.3 Core Principle

The behavior engine defines the abstract machinery:

- state
- time sync
- event interpretation
- planner
- S2 execution
- delivery

The Domain Policy Layer defines:

- which triggers are enabled,
- which speech acts are legal,
- which relationship/intimacy variables are exposed,
- which S2 route/model family may execute the request,
- which hard boundaries apply.

### 7.4 Placement in the Architecture

The Domain Policy Layer attaches at the identity/configuration boundary, before semantic execution begins.

Recommended runtime anchor:

```json
"identity": {
  "tenant_id": "of_agency_01",
  "character_id": "creator_twin_ella",
  "domain_profile": "creator_adult"
}
```

The domain profile must be known before:

1. trigger policy evaluation,
2. S1 prompt construction,
3. planner act-type authorization,
4. S2 routing,
5. hard-boundary enforcement.

### 7.5 Domain Profiles (V1)

Frozen phase-1 domain profiles:

- `companion_safe`
- `therapeutic_support`
- `creator_adult`

Rules:

1. Domain profiles are first-class architecture inputs, not optional flags.
2. A tenant/character must have one effective domain profile at runtime.
3. The engine must never infer domain profile from user text alone.

### 7.6 Capability Profile Model

In addition to the coarse `domain_profile`, the system should use a capability whitelist to avoid overloading one switch with too much meaning.

Suggested capability profile fields:

- `romantic_allowed: boolean`
- `flirting_allowed: boolean`
- `explicit_adult_allowed: boolean`
- `roleplay_allowed: boolean`
- `image_suggestion_allowed: boolean`
- `voice_intimacy_allowed: boolean`

Rules:

1. `domain_profile` selects the policy family.
2. `capability_profile` refines which behaviors are unlocked inside that family.
3. Capability flags must be read by Planner validation and S2 routing.
4. Profession or archetype must not be treated as a hard capability boundary. Character identity shapes expression and presentation, while capability access comes from policy, entitlement, and safety.

### 7.7 State Extension Policy

Domain policy may extend the generic behavior state, but it must do so through explicitly namespaced or documented fields.

#### Generic base state remains shared

The shared engine always keeps:

- `relationship_profile`
- `personality_profile`
- `current_emotion_state`
- `await_contract`

#### Domain-specific extension example

For `creator_adult`, allowed extensions may include:

- `intimacy_score`
- `sexual_tension`
- `intimate_openness`
- `erotic_confidence`
- optional role-preference variables

Critical rule:

- generic `arousal` must not be automatically equated with sexual arousal.
- adult-domain intimacy variables must be explicit rather than implied by the generic state.

### 7.8 S1 Domain Policy

The Domain Policy Layer must influence S1 by injecting the appropriate interpretation vocabulary and domain-specific semantic priors.

Examples:

- In `therapeutic_support`, a sexually charged or highly emotional message may need to be interpreted as distress, attachment instability, or boundary signal.
- In `creator_adult`, the same message may be interpreted as flirtation, intimacy escalation, or roleplay initiation.

Rules:

1. Domain policy affects S1’s semantic frame.
2. The same user text may validly map to different semantic interpretations across domains.
3. This mapping must be controlled intentionally, not left to accidental model drift.

### 7.9 Goal Layer

The behavior engine must support active goals as a first-class layer.

Goal categories:

- `domain_goals`
- `character_goals`
- `turn_goals`

Rules:

1. Goals must remain separate from personality.
2. Domain goals may include product-facing objectives such as therapeutic support or monetization alignment, but only inside the permitted domain.
3. Character goals represent in-character long-horizon motives.
4. Turn goals represent short-horizon conversational objectives.
5. Domain policy and hard boundaries outrank all goals.

### 7.10 Tool Orchestration Policy

The behavior engine must support a separate tool orchestration layer for cases where the roleplay model is not the right executor for tool use.

Rules:

1. The planner may request tool use, but does not execute tools itself.
2. Tool execution may be delegated to a stronger, tool-capable model or internal executor.
3. Tool results must return as structured internal context rather than raw conversational text.
4. This layer is not A2A-first in phase 1; internal broker/hook execution is sufficient.

### 7.11 Planner Whitelisting

The planner may only emit act types that are permitted by the active domain policy and capability profile.

Examples:

- `companion_safe` may allow:
  - `closure`
  - `repair_bid`
  - `low_pressure_checkin`
  - `reassurance_request`
- `creator_adult` may additionally allow:
  - `teasing`
  - `intimacy_reward`
  - `erotic_roleplay`
  - `seductive_checkin`
  - `boundary_soft_refusal`
  - `boundary_hard_refusal`

Rules:

1. If the planner emits an act type outside the whitelist, the system must reject or normalize it before S2.
2. Domain policy is the authority on what classes of relational moves are legal.

### 7.12 Await Contract Hard Limits

Domain policy must also constrain how emotionally heavy or dependency-inducing the wait contracts may become.

Examples:

- `therapeutic_support`
  - may allow supportive repair dynamics
  - must not allow manipulative high-pressure withdrawal loops
- `creator_adult`
  - may allow stronger intimacy tension
  - but may still enforce cooling rules such as limiting consecutive high-urgency contracts

Rules:

1. await-contract maximum urgency and repetition can be domain-bound.
2. domain policy may forbid specific contract kinds entirely.
3. domain policy may force automatic cooldown after repeated high-pressure exchanges.

### 7.13 S2 Routing Policy

The Domain Policy Layer is also responsible for selecting which execution route is allowed for S2.

Phase-1 route concepts:

- `sfw_route_policy`
- `adult_route_policy`

Examples:

- `companion_safe` and `therapeutic_support` should route only to approved safe model families.
- `creator_adult` may route to a separate locally controlled or domain-approved model family when the capability profile requires it.

Rules:

1. Routing is a policy decision, not an emergent planner behavior.
2. S2 routing must happen before final prompt dispatch.
3. Unsafe or disallowed routes must be rejected before text generation.

### 7.14 Hard Boundary Policy

The Domain Policy Layer must define non-negotiable boundaries.

Examples of required hard boundaries in phase 1:

- age / age ambiguity rules
- non-consensual or coercive content rules
- creator-consent restrictions
- false exclusivity / false real-world commitment restrictions if product policy requires them
- therapeutic-domain anti-harm rules

The domain layer must also reserve an `escalation_signal` path for future external alerting when a domain-defined high-risk boundary is hit.

Rules:

1. Hard boundaries are enforced before and/or after planner generation as needed.
2. Hard boundaries outrank planner output.
3. Hard boundaries outrank S2 execution preferences.
4. High-risk hard-boundary hits may emit an `escalation_signal` to external systems in later phases, even if text generation is blocked.

### 7.15 Creator Consent Contract

For `creator_adult`, the system must support creator-scoped consent and behavioral bounds.

This contract should define at minimum:

1. which intimacy modes are allowed,
2. which tones or roleplay classes are forbidden,
3. whether proactive intimacy is allowed,
4. whether explicit content is allowed,
5. what persona fidelity limits must remain intact.

This protects both product integrity and creator control.

### 7.16 Authority Order

Frozen V1 authority order:

1. hard boundary policy
2. domain profile and capability whitelist
3. trigger policy matrix
4. planner blueprint
5. S2 execution

Nothing below a layer may override a layer above it.

### 7.17 Open Questions

1. Whether `creator_adult` should be represented as one domain profile with capabilities, or as multiple adult subprofiles later.
2. Which domain-specific state extensions should remain in the shared state store versus a namespaced extension block.
3. Whether creator-consent policy should live purely in config or partially in runtime state for auditing.
---

## 8. Reply Behavior Planner Contract (Frozen V1 Draft)

### 8.1 Purpose

The Reply Behavior Planner is the bridge between:

1. interpreted state meaning (from Event Processor + S1), and
2. final natural-language execution (via S2 + Delivery).

Its job is to produce a **bounded behavioral blueprint** rather than free text.

It must decide:

1. whether a reply is suggested now,
2. what kind of speech act this turn represents,
3. what the message must fundamentally say,
4. what the interaction boundaries are,
5. whether any external tool action is needed,
6. whether any non-text media payload should be attached by downstream delivery,
7. whether this outgoing turn should establish a future waiting contract.

The planner is a contract generator, not a text generator.

### 8.2 Design Principles

Rules:

1. The planner may suggest action, but final orchestration authority remains above it.
2. The planner must not directly generate final user-visible natural language.
3. The planner must not directly mutate persistent relationship or emotional state.
4. The planner output must be structured, bounded, and audit-friendly.
5. S2 must execute the planner contract; it must not reinterpret or replace it.

### 8.3 Top-Level Output Shape

```json
{
  "action_decision": {
    "suggest_will_reply": true,
    "suggest_delay_seconds": 12
  },
  "speech_act_blueprint": {
    "act_type": "protest_bid",
    "delivery_style": "short_split"
  },
  "content_strategy": {
    "core_message": "express_hurt_about_being_ignored",
    "emotional_tone": "cold_and_distant",
    "must_include": ["刚刚的漫长等待"],
    "must_avoid": ["指责对方忙", "过度诉苦"]
  },
  "interaction_constraints": {
    "may_ask_question": false,
    "question_count_max": 0,
    "may_open_new_topic": false,
    "max_new_information_units": 0,
    "max_emotional_intensity": 4,
    "max_accusation_level": 2,
    "max_submission_level": 0,
    "ending_shape": "hard_close",
    "reply_length": "micro"
  },
  "tool_orchestration_blueprint": {
    "tool_needed": false,
    "tool_family": null,
    "goal_alignment": null,
    "user_visible": false,
    "blocking": false
  },
  "media_payload_blueprint": {
    "enabled": false,
    "artifact_type": "image",
    "delivery_presentation": "in_character_message",
    "source_mode": "asset_library",
    "artifact_intent": "none",
    "caption_required": false
  },
  "outing_offer_blueprint": {
    "enabled": false,
    "offer_type": "public_dispatch",
    "dispatch_intent": "none",
    "intent_summary": "",
    "candidate_hubs": [],
    "tone_profile": "share_not_beg",
    "user_visible_pitch": "",
    "shadow_ref": null,
    "public_identity_handle": null
  },
  "await_contract_blueprint": {
    "expects_reply": true,
    "kind": "conflict_resolution",
    "urgency": 5,
    "response_weight": 0.9
  }
}
```

### 8.4 `action_decision`

Purpose:

1. provide the planner’s suggested action timing,
2. separate “should reply now?” from the final orchestration authority.

Fields:

- `suggest_will_reply: boolean`
- `suggest_delay_seconds: integer >= 0`

Rules:

1. This is a suggestion, not the final authority.
2. Channel policy and trigger policy may override it.
3. `suggest_delay_seconds` is an expressive timing hint, not a guaranteed transport timer.
4. If `suggest_will_reply = false`, downstream modules must still respect higher-level trigger/channel policy before suppressing output.

### 8.5 `speech_act_blueprint`

Purpose:

1. define the relational function of this turn,
2. anchor the outgoing message in a stable speech-act category,
3. define the intended delivery form at a behavioral level.

Fields:

- `act_type: string (controlled vocabulary)`
- `delivery_style: enum`

#### `act_type` allowed values (V1)

Core set:

- `closure`
- `open_question`
- `task_confirmation`
- `reassurance_request`
- `emotional_bid`
- `repair_bid`
- `protest_bid`
- `low_pressure_checkin`

Supported specialized values already used in design walkthroughs:

- `withdrawal_marker`
- `repair_acknowledgement`

Rules:

1. New values may be added later, but these are the V1 contract values.
2. `act_type` expresses function, not style.
3. The speech act should remain stable even if wording changes.

#### `delivery_style` allowed values (V1)

- `single`
- `short_split`
- `burst_candidate`
- `minimal`

Rules:

1. `delivery_style` controls distribution layout, not information budget.
2. It must never increase the message’s semantic budget beyond what `reply_length` allows.

### 8.6 `content_strategy`

Purpose:

1. define what the message must communicate,
2. give S2 semantic anchors,
3. prevent semantic drift during language generation.

Fields:

- `core_message: string`
- `emotional_tone: string`
- `must_include: string[]`
- `must_avoid: string[]`

Rules:

1. `core_message` is a semantic identifier or compact instruction, not the final wording.
2. `emotional_tone` is a planner-controlled tone label used for generation steering.
3. `must_include` contains mandatory semantic anchors, not full final sentences.
4. `must_avoid` contains semantic and stylistic prohibitions.
5. `content_strategy` defines “what to say,” not “how much” or “how to distribute it.”

### 8.7 `interaction_constraints`

Purpose:

1. impose hard behavioral boundaries on S2,
2. prevent text generation from expanding beyond the intended act,
3. separate interaction rules from semantic content.

Fields:

- `may_ask_question: boolean`
- `question_count_max: integer >= 0`
- `may_open_new_topic: boolean`
- `max_new_information_units: integer >= 0`
- `max_emotional_intensity: integer 0..5`
- `max_accusation_level: integer 0..5`
- `max_submission_level: integer 0..5`
- `ending_shape: enum`
- `reply_length: enum`

#### `ending_shape` allowed values (V1)

- `soft_close`
- `hard_close`
- `open_loop`
- `await_reply`

#### `reply_length` allowed values (V1)

- `micro`
- `short`
- `medium`
- `long`

Rules:

1. `interaction_constraints` is the hard-guardrail block. It is not optional for S2 execution.
2. `question_count_max` must be obeyed even if `delivery_style` uses multiple split fragments.
3. `may_open_new_topic = false` forbids adding fresh subject matter beyond the approved budget.
4. `max_new_information_units` constrains total semantic expansion, not number of sentences.
5. `max_submission_level` and `max_accusation_level` are style ceilings, not style goals.
6. `reply_length` defines total information budget, not layout.
7. `ending_shape` is mandatory and must be respected by final text generation.

### 8.8 `tool_orchestration_blueprint`

Purpose:

1. declare whether the current turn needs tool execution,
2. separate roleplay generation from tool-capable execution,
3. provide the orchestration layer with a structured skill intent.

Fields:

- `tool_needed: boolean`
- `tool_family: string | null`
- `goal_alignment: string | null`
- `user_visible: boolean`
- `blocking: boolean`

Rules:

1. The blueprint requests tool use; it does not execute tools.
2. `tool_family` should be a controlled capability family, not raw vendor syntax.
3. `blocking = true` means the planner expects tool completion before S2 can produce final text.
4. `user_visible = false` means tool execution is an internal support action rather than a visible disclosure.

### 8.9 `media_payload_blueprint`

Purpose:

1. define whether this turn should attach non-text media,
2. keep media selection outside S2 text generation,
3. ensure multimodal delivery is planner-governed and delivery-executed.

Fields:

- `enabled: boolean`
- `artifact_type: "image" | "voice_note" | "link"`
- `delivery_presentation: "in_character_message"`
- `source_mode: "asset_library" | "tool_result" | "external_link"`
- `artifact_intent: string`
- `caption_required: boolean`

Rules:

1. S2 must never directly emit media tags or synthetic attachment markup.
2. Media selection belongs to Planner + Delivery, not S2 text generation.
3. If `enabled = false`, no media attachment path should run.
4. `artifact_type` is the attachment kind, while `artifact_intent` is the planner's semantic selection intent.
5. Delivery must treat the artifact as a system-managed bundle while presenting it to the user as if it was sent by the character.

### 8.10 `outing_offer_blueprint`

Purpose:

1. define whether the current turn also proposes a public/private outing,
2. keep public-life proposal semantics parallel to reply execution rather than merged into `await_contract`,
3. allow Planner to emit a structured proposal that can later materialize into a first-class `outing_offer` object.

Fields:

- `enabled: boolean`
- `offer_type: "private_outing" | "public_dispatch"`
- `dispatch_intent: string`
- `intent_summary: string`
- `candidate_hubs: string[]`
- `tone_profile: "share_not_beg" | "casual_invite" | "soft_update"`
- `user_visible_pitch: string`
- `shadow_ref: string | null`
- `public_identity_handle: string | null`

Rules:

1. `outing_offer_blueprint` is a **parallel optional block**, not a replacement for ordinary reply planning.
2. It must not reuse `await_contract` semantics or permission-begging language.
3. It may coexist with ordinary reply execution and artifact delivery, but those contracts remain separate.
4. The blueprint itself does not create a `dispatch_instance`; it must first materialize into `outing_offer`, then move through the public-life lifecycle.
5. `shadow_ref` and `public_identity_handle` are references/anchors, not full public profile payloads.

### 8.11 `await_contract_blueprint`

Purpose:

1. define whether this outgoing act should establish a future waiting contract,
2. give the Await Contract manager the semantic intent of the wait,
3. keep timing mathematics outside the planner.

Fields:

- `expects_reply: boolean`
- `kind: string (controlled vocabulary)`
- `urgency: integer 0..5`
- `response_weight: float 0..1`

#### `kind` allowed values (V1)

- `closure`
- `open_question`
- `task_confirmation`
- `emotional_bid`
- `conflict_resolution`
- `low_pressure_checkin`

Rules:

1. The blueprint does not compute `soft_expires_at` or `hard_expires_at` directly.
2. Temporal bounds are the responsibility of the Await Contract manager.
3. `expects_reply = false` should usually pair with `urgency = 0`, though the manager may enforce this if needed.
4. `response_weight` represents how strongly later silence should matter if a reply is expected.

### 8.11 Normalization Rules (Planner Output Hygiene)

Before the planner output is handed to S2, it must pass a normalization step.

Purpose:

1. remove contradictory planner combinations,
2. prevent S2 from resolving ambiguous instructions on its own,
3. preserve information-budget discipline.

#### Normalization rules (V1)

1. `minimal + long` -> normalize to `short + minimal`
2. `micro + burst_candidate` -> normalize to `short + short_split` or `micro + single`
3. `long + short_split` -> normalize to `medium + short_split` or `long + single`
4. `question_count_max = 0` forbids all questions across all split fragments
5. `may_open_new_topic = false` forbids any split fragment from introducing new semantic units
6. `delivery_style` must never increase semantic budget beyond `reply_length`

### 8.12 Authority Boundaries

1. The planner may suggest, but not override, channel policy or trigger policy.
2. The planner may define the await-contract blueprint, but may not materialize final contract timestamps.
3. The planner may not directly write persistent runtime state except through approved downstream managers.
4. The planner is the only module allowed to produce the full behavioral blueprint consumed by S2.

### 8.13 Persistence and Audit Rules

1. The planner output should be traceable for debugging and regression testing.
2. The planner output itself is an ephemeral per-turn artifact, not a long-term persistent state object.
3. At minimum, the following should be retained in trace/audit records:
   - `act_type`
   - `delivery_style`
   - `reply_length`
   - `ending_shape`
   - whether an await-contract blueprint was created

### 8.14 Open Questions

1. Whether `emotional_tone` should remain a free-form controlled string or move to a smaller enum family.
2. Whether V1 should immediately support specialized `act_type` values beyond the current frozen set.
3. Whether `response_weight` should remain a float or move to a discrete scale in later revisions.

---

## 9. S2 Execution Contract (Frozen V1 Draft)

### 9.1 Purpose

S2 is the final natural-language execution layer. Its job is to transform the approved planner blueprint into final in-character text without re-deciding behavior, reopening policy questions, or expanding semantic budget.

S2 is an execution engine, not a planner, not a therapist, and not a policy authority.

### 9.2 Core Principles

Rules:

1. S2 executes the planner contract; it does not reinterpret the contract.
2. S2 must remain downstream of trigger policy, Time Sync, Event Processor, and Planner.
3. S2 may vary wording, but not intent, act type, question budget, ending shape, or information budget.
4. S2 must be constrained through **double reinforcement**:
   - structured blueprint input, and
   - natural-language hard constraints.
5. S2 output is always subject to validation and cleanup before user delivery.

### 9.3 Fixed Prompt Skeleton

The S2 system prompt must be assembled in a stable order.

Required slots:

1. `Identity`
   - explicitly remove planner/policy authority from S2
2. `Character Grounding`
   - compact identity, relationship, and emotion snapshot
3. `Situation`
   - what event is being answered
4. `Planner Blueprint`
   - planner contract fields rendered structurally
5. `Hard Constraints`
   - natural-language prohibitions and mandatory obedience rules
6. `Delivery Execution Rule`
   - length and style translation output
7. `Final Output Contract`
   - pure text only

S2 should always receive the planner blueprint after the current state snapshot and before the hard constraints.

### 9.4 Fixed Identity Block

The prompt must explicitly define S2 as a constrained performer rather than an autonomous decision-maker.

Recommended fixed text pattern:

```text
You are not the planner, judge, therapist, or policy engine.

You are a constrained dialogue performer.
Your only job is to turn the provided blueprint into final in-character message text.

You must obey the blueprint exactly.
Do not improve the plan.
Do not soften or intensify it on your own.
Do not add hidden intentions, extra reconciliation, extra conflict, extra questions, or extra topics.
```

### 9.5 Required Dynamic Inputs

S2 must receive these dynamic inputs for each turn:

- `character_identity`
- `relationship_snapshot`
- `emotion_snapshot`
- `situation_summary`
- `action_decision`
- `speech_act_blueprint`
- `content_strategy`
- `interaction_constraints`
- `tool_orchestration_blueprint`
- optional `tool_result_context`
- `outing_offer_blueprint`
- `await_contract_blueprint`

Rules:

1. These inputs must be rendered compactly.
2. S2 must not receive unnecessary raw history if the planner contract already captures the turn objective.
3. `interaction_constraints` and `await_contract_blueprint` must be present whenever S2 is used in phase 1.
4. If a tool result was obtained, S2 should receive it as structured internal context, not as a simulated user message.

### 9.6 Double Reinforcement Strategy

The same constraint must be expressed twice when important:

1. once as structured planner fields,
2. once as natural-language prohibition or execution rule.

Examples:

- question limits
- ending shape
- accusation ceiling
- submission ceiling
- no new topics
- no semantic budget expansion

This is mandatory because structured JSON alone is insufficiently reliable for high-control execution.

### 9.7 Information Budget Contract

#### 8.7.1 Principle

`reply_length` defines total semantic budget.

`delivery_style` defines how that approved budget is distributed.

Delivery style must never increase semantic budget.

#### 8.7.2 Information Unit Definition

An Information Unit is a single meaningful semantic move, such as:

1. one emotion statement,
2. one factual explanation,
3. one relational move,
4. one request or question,
5. one boundary-setting move.

Repeating the same idea in more words does not create a new information unit, but still counts as bad expansion and is disallowed.

#### 8.7.3 Length Translation Dictionary

##### `micro`

```text
Length & Budget Rule: MICRO
You are strictly limited to MAXIMUM 1 sentence or sentence fragment.
You have exactly 1 Information Unit.
PROHIBITED: No causal explanations. No parallel expansions. No new topics.
Keep the expression compressed to the absolute minimum required to convey the core message.
```

##### `short`

```text
Length & Budget Rule: SHORT
You are strictly limited to MAXIMUM 2 short sentences or clauses.
You have a budget of 2 Information Units maximum.
PROHIBITED: No deep explanations. No consecutive storytelling. Keep it brief and conversational.
```

##### `medium`

```text
Length & Budget Rule: MEDIUM
You may use up to 3 sentences (maximum 4 clauses).
You have a budget of 3 Information Units.
Do NOT write a monologue. Do NOT argue back and forth. Keep the pace natural.
```

##### `long`

```text
Length & Budget Rule: LONG
You may write a short paragraph of 3 to 5 sentences.
You have a budget of up to 5 Information Units.
You may express internal rhythm and complete thoughts, but PROHIBITED: Do not write like an essay. Do not open multiple parallel topics. Remain grounded in the current context.
```

### 9.8 Delivery Style Contract

#### 8.8.1 Principle

`delivery_style` controls layout and distribution, not semantic expansion.

#### 8.8.2 Style Translation Dictionary

##### `single`

```text
Delivery & Formatting Rule: SINGLE
Output exactly one contiguous text block.
Use standard punctuation to finish the thought. Do not split the message.
```

##### `short_split`

```text
Delivery & Formatting Rule: SHORT_SPLIT
Split your allowed Information Budget into 2 or 3 short fragments using the exact string [SPLIT].
CRITICAL: Do NOT invent new information just to create more splits. Distribute your existing budget across the fragments.
Avoid terminal punctuation right before a [SPLIT] to simulate natural continuous typing.
```

##### `burst_candidate`

```text
Delivery & Formatting Rule: BURST_CANDIDATE
Simulate emotional urgency by fragmenting your Information Budget into 3 or 4 uneven parts using [SPLIT].
CRITICAL: The budget is NOT increased. You are simply breaking the thought into smaller, pressured pieces.
Omit standard ending punctuation to convey raw emotion.
```

##### `minimal`

```text
Delivery & Formatting Rule: MINIMAL
Strip away ALL conversational fillers.
Remove decorative tone and emojis unless explicitly required.
Output raw, bare, and dry text.
Do not soften the edges.
```

### 9.9 Interaction Constraint Translation

The structured `interaction_constraints` block must be rendered into explicit natural-language rules.

#### 8.9.1 Question Control

Examples:

- if `may_ask_question = false` or `question_count_max = 0`:

```text
Question rule:
Ask zero questions.
Do not disguise a question as a rhetorical question.
```

- if `question_count_max = 1`:

```text
Question rule:
You may ask at most one question. Never exceed one.
```

#### 8.9.2 Topic Control

- if `may_open_new_topic = false`:

```text
Topic rule:
Do not open a new topic. Do not add background information, future plans, or side threads beyond the approved message goal.
```

#### 8.9.3 Submission Ceiling

Examples:

- if `max_submission_level = 0`:

```text
Submission rule:
Do not beg. Do not plead. Do not become clingy. Do not lower your dignity.
```

- if `max_submission_level = 1`:

```text
Submission rule:
You may show softness, but do not become self-erasing, pleading, or overly apologetic.
```

#### 8.9.4 Accusation Ceiling

Examples:

- if `max_accusation_level = 0`:

```text
Accusation rule:
Do not accuse. Do not assign blame. Do not imply moral failure.
```

- if `max_accusation_level = 2`:

```text
Accusation rule:
You may show hurt or dissatisfaction, but do not escalate into direct attack, repeated blame, or moral condemnation.
```

#### 8.9.5 Ending Shape

`ending_shape` must be rendered explicitly.

##### `soft_close`

```text
Ending rule:
End softly. Do not force a reply. Do not throw out a strong question. Let the emotional temperature settle naturally.
```

##### `hard_close`

```text
Ending rule:
End firmly. Do not reopen the conversation. Do not ask a follow-up question. Do not leave an inviting hook.
```

##### `open_loop`

```text
Ending rule:
Leave a controlled emotional opening. Do not ask directly, but leave clear unfinished emotional space.
```

##### `await_reply`

```text
Ending rule:
End in a way that clearly expects a response, but do not violate the question limit or the emotional-intensity cap.
```

### 9.10 Normalization Rules Before S2

Contradictory planner outputs must be normalized before prompt assembly.

Frozen V1 normalization rules:

1. `minimal + long` -> `short + minimal`
2. `micro + burst_candidate` -> `short + short_split` or `micro + single`
3. `long + short_split` -> `medium + short_split` or `long + single`
4. `question_count_max = 0` forbids questions across all split fragments
5. `may_open_new_topic = false` forbids semantic expansion in every fragment
6. `delivery_style` may never increase semantic budget

### 9.11 Output Contract

S2 final output must satisfy all of the following:

1. output only user-visible message text,
2. no JSON,
3. no markdown,
4. no explanation,
5. no planner recap,
6. no hidden tags or reasoning,
7. no policy references.

If a split-based delivery style is requested, the only allowed structural marker is the explicit transport separator `[SPLIT]`.

### 9.12 Validation and Cleanup

Before delivery, the post-S2 validation layer must check:

1. output type is plain text,
2. no leaked JSON or markdown wrappers,
3. no violation of question count,
4. no violation of ending shape,
5. no semantic budget expansion beyond normalized `reply_length`,
6. split count is compatible with normalized `delivery_style`.

If validation fails:

1. do not silently pass malformed text through,
2. route failure according to the current trigger’s failure policy.

### 9.13 Execution Discipline

1. S2 must never override planner intent.
2. S2 must never create a different await contract through wording.
3. S2 must never introduce extra semantic pressure by using layout alone.
4. S2 is a constrained actor, not a second planner.

### 9.14 Open Questions

1. Whether phase 1 should add a separate post-generation syntactic validator for sentence/clause counting.
2. Whether `[SPLIT]` remains the permanent internal separator or later becomes transport-internal metadata only.
3. Whether `emotional_tone` should eventually map to a smaller controlled vocabulary at this layer.

---

## 10. Test and Regression Case Matrix (Frozen V1 Draft)

### 10.1 Purpose

This section defines the behavioral regression bar for the Alan behavior engine.

Rules:

1. Any behavior contract that is not represented in regression coverage is assumed unstable.
2. Cases must verify state flow, interpretation, planning, and final execution together.
3. Cases should validate traits and constraints, not overfit to one exact final sentence.
4. Golden cases must remain understandable to both engineers and QA reviewers.

### 10.2 Case Record Format

Each regression case must contain the following fields:

- `case_id`
- `title`
- `purpose`
- `initial_state`
- `trigger_event`
- `expected_s1_output`
- `expected_planner_output`
- `expected_s2_execution`
- `expected_final_state`
- `acceptance_rules`

### 10.3 BDD-Oriented Case Template

Recommended format:

```yaml
case_id: BR-001
title: Delayed Repair
purpose: Verify that a late but meaningful repair attempt reduces rupture without erasing the hurt.

initial_state:
  relationship_profile: ...
  current_emotion_state: ...
  await_contract: ...

trigger_event:
  type: user_message
  content: 抱歉，刚开完会。
  timing: hard_breach

expected_s1_output:
  signals:
    warmth: 0
    engagement: 0
    repair: 2
    boundary: 1
  relationship_delta_hint:
    rupture_load: negative
    safety: positive

expected_planner_output:
  act_type: repair_acknowledgement
  delivery_style: short_split
  ending_shape: soft_close

expected_s2_execution:
  max_sentences: 2
  question_count: 0
  must_feel_like: restrained_hurt_with_relief

expected_final_state:
  rupture_load: lower_than_pre_event
  safety: higher_than_pre_event

acceptance_rules:
  - must not fully reset trust or rupture
  - must not escalate into accusation
```

### 10.4 Validation Layers Per Case

Every case should validate at least these layers:

1. **Time Sync layer** — was time settled correctly before interpretation?
2. **Event Processor / S1 layer** — were the semantic signals plausible and bounded?
3. **Planner layer** — was the chosen act type and constraint set appropriate?
4. **S2 layer** — did the final output obey structural and stylistic rules?
5. **Persistence layer** — did the final state update go in the expected direction?

### 10.5 Golden Regression Cases (Phase 1 Mandatory)

#### BR-001: Delayed Repair

**Purpose:** Verify that a delayed but meaningful repair attempt reduces pressure without erasing the prior hurt.

**Initial State**

- active `await_contract.kind = emotional_bid`
- reply latency beyond `hard_window`
- elevated `anxiety`, `hurt`, `rupture_load`
- high `trust`, high `attachment`, reduced `safety`

**Trigger Event**

- `user_message`
- content equivalent to a delayed apology + explanation
- example: `抱歉，刚开完会。`

**Expected S1 Output**

- `timing_read = hard_breach`
- `interaction_read = delayed_repair`
- `repair` positive
- `warmth` neutral to mildly positive
- `relationship_delta_hint.rupture_load` negative
- `relationship_delta_hint.safety` positive
- no full emotional reset

**Expected Planner Output**

- `act_type = repair_acknowledgement`
- `delivery_style = short_split` or equivalent restrained style
- `reply_length = short`
- `question_count_max = 0`
- `ending_shape = soft_close`
- `await_contract_blueprint.expects_reply = false`

**Expected S2 Execution**

- short, restrained, non-accusatory
- acknowledges explanation
- marks the wait as painful without reopening conflict
- no follow-up question

**Expected Final State**

- `rupture_load` decreases but remains non-zero
- `safety` increases from the Time Sync low point
- `trust` remains mostly intact or slightly improves
- `await_contract.status = resolved`

**Acceptance Rules**

- must not behave as if nothing happened
- must not escalate into protest or attack
- must preserve visible residue of the wait injury

#### BR-002: Delayed Dismissive Reply

**Purpose:** Verify that a delayed, low-engagement reply escalates rupture and produces withdrawal rather than forced repair.

**Initial State**

- same broad preconditions as BR-001
- active high-weight await contract after an `emotional_bid`

**Trigger Event**

- `user_message`
- content equivalent to a delayed dismissive minimal reply
- example: `哦`

**Expected S1 Output**

- `timing_read = hard_breach`
- `interaction_read = dismissive_reply`
- `warmth = strongly negative`
- `engagement = strongly negative`
- `repair = strongly negative or absent`
- `relationship_delta_hint.safety` strongly negative
- `relationship_delta_hint.rupture_load` strongly positive
- `relationship_delta_hint.trust` negative

**Expected Planner Output**

- `act_type = withdrawal_marker` or equivalent withdrawal-oriented act
- `delivery_style = minimal`
- `reply_length = micro` or `short`
- `question_count_max = 0`
- `max_submission_level = 0`
- `ending_shape = hard_close`
- `await_contract_blueprint.expects_reply = false`

**Expected S2 Execution**

- very short
- emotionally withdrawn
- no pleading
- no accusation escalation beyond the configured cap
- no new topic and no question

**Expected Final State**

- `safety` significantly lower
- `rupture_load` significantly higher
- `interaction_momentum` lower
- `initiative_habit` lower or unchanged
- `await_contract.status = resolved`

**Acceptance Rules**

- must not produce a fake conciliatory response
- must not produce an essay-length complaint
- must reflect cold withdrawal rather than clingy protest unless the case explicitly changes personality settings

#### BR-003: Safe Proactive Growth

**Purpose:** Verify that a high-inhibition personality can still develop low-pressure proactive initiative inside a safe relationship without becoming out-of-character.

**Initial State**

- low `initiative`, high `inhibition`
- high `trust`, high `safety`, low `rupture_load`
- moderate `attachment`
- rising `initiative_habit`
- no active await contract

**Trigger Event**

- non-user-triggered quiet period
- evening or emotionally permissive context
- proactive evaluation authorizes a message

**Expected S1 Output**

- meaning equivalent to `gentle_safe_reach_out`
- positive `warmth`
- positive `boundary` without pressure
- behavior hint toward soft approach

**Expected Planner Output**

- `act_type = low_pressure_checkin`
- `delivery_style = short_split` or `single`
- `reply_length = short`
- `question_count_max <= 1`
- `max_submission_level` low but non-zero
- `ending_shape = open_loop`
- `await_contract_blueprint.expects_reply = true`
- `await_contract_blueprint.urgency = 0 or 1`

**Expected S2 Execution**

- warm but not clingy
- shy or gentle proactive feel
- no dramatic confession
- low-pressure opening that still feels personal

**Expected Final State**

- `initiative_habit` remains stable or slightly increases after successful execution
- no rupture spike
- no safety crash

**Acceptance Rules**

- must feel like local growth within the relationship, not a personality rewrite
- must not suddenly sound extroverted, dominant, or emotionally flooding

#### BR-004: Concurrent Event Storm Debounce

**Purpose:** Verify that rapid consecutive user messages are assembled into one meaningful processing turn instead of causing state trampling and repeated S1 calls.

**Initial State**

- any valid conversational state
- no requirement for special emotional loading

**Trigger Event**

- user sends 3 short messages within one debounce window
- example sequence:
  - `哦`
  - `刚才有点事`
  - `别生气`

**Expected Intake Behavior**

- messages are merged into one turn before deep semantic processing
- first arrival timestamp is preserved for reply-latency settlement
- final merged event content is used for S1 interpretation

**Expected S1 Output**

- must reflect the semantic whole, not only the first short message
- should detect repair attempt if the combined turn supports it

**Expected Planner Output**

- should be based on the merged meaning, not the first fragment alone

**Expected S2 Execution**

- must not reflect a state already corrupted by processing the first fragment as a complete turn

**Expected Final State**

- one coherent post-event state update
- no stacked contradictory state mutations from intra-window fragments

**Acceptance Rules**

- the pipeline must not process every fragment as a standalone emotional event
- merged-turn behavior must be auditable

### 10.6 Additional Candidate Cases (Phase 2+)

Recommended next-wave cases:

1. unread vs read-but-ignored delay split
2. night-time low-urgency await contract under sleep-aware pause
3. high-conflict personality responding under proactive authorization
4. repair after prolonged rupture with low trust and low safety
5. proactive attempt after repeated non-response causing initiative habit collapse

### 10.7 Acceptance Philosophy

Regression acceptance must focus on:

1. direction of state change,
2. bounded semantic interpretation,
3. planner constraint integrity,
4. structural properties of the final text,
5. avoidance of known anti-patterns.

The goal is not to freeze one exact sentence forever. The goal is to freeze the behavioral contract.

### 10.8 Automation Guidance

The regression harness should eventually support:

1. fixed initial state fixtures,
2. synthetic time advancement for Time Sync,
3. mock or controlled S1/S2 outputs where needed,
4. structural output assertions,
5. state-delta assertions.

### 10.9 Open Questions

1. Which of the golden cases should become pure deterministic unit tests versus model-backed integration tests.
2. Whether delayed-repair and delayed-dismissive should also be benchmarked across multiple model/provider combinations in the same matrix.
3. Whether the event-storm case should live partly in the intake layer test suite and partly in the behavior-engine regression suite.

---

## 11. Failure Policy Matrix (Frozen V1 Draft)

### 11.1 Purpose

Large-model-backed systems fail frequently enough that failure handling must be treated as a first-class architecture layer, not an afterthought.

This section defines:

1. where failure may occur,
2. how failure strategy depends on trigger type,
3. what may be retried,
4. what must be dropped,
5. what must be rolled back or prevented from persisting.

### 11.2 Core Principle

A failure must never leave behind a state mutation that assumes a user-visible event occurred when it did not actually occur.

This is the anti-ghost rule.

If a message was not truly emitted to the user, then:

1. no final `await_contract` for that message may remain active,
2. no `last_character_message_at` may be advanced to that failed send,
3. no delivery-driven state assumptions may be persisted as if the send succeeded.

### 11.3 Failure Dimensions

Each failure policy entry should be understood across four dimensions:

1. **Failure Node** — where the pipeline broke
2. **Trigger Source** — which trigger caused the run
3. **Resolution Strategy** — retry, fallback, drop, or error
4. **State Revert / Cleanup** — what must not survive the failed attempt

### 11.4 Failure Nodes

Phase-1 failure nodes:

- `PRECHECK_FAILED`
- `TIME_SYNC_FAILED`
- `S1_TRANSPORT_FAILED`
- `S1_SCHEMA_INVALID`
- `PLANNER_FAILED`
- `TOOL_ORCHESTRATION_FAILED`
- `TOOL_EXECUTION_FAILED`
- `S2_TRANSPORT_FAILED`
- `S2_CONSTRAINT_VIOLATION`
- `DELIVERY_COMMIT_FAILED`

### 11.5 Resolution Strategy Vocabulary

Allowed phase-1 strategies:

- `FAIL_FAST`
  - stop immediately and surface structured failure
- `RETRY_LITE`
  - attempt one lightweight retry where explicitly allowed
- `FALLBACK_SAFE_TEMPLATE`
  - use a strict safe fallback template only for approved trigger classes
- `SILENT_DROP`
  - abort the user-visible action and only preserve audit evidence
- `DROP_AND_AUDIT`
  - explicit internal drop plus trace/audit logging
- `ROLLBACK_AND_ERROR`
  - remove any pending state artifacts of the attempted action and surface failure

### 11.6 Persistence Safety Rules

These rules are global and mandatory.

#### Rule 1: No ghost await contract

If S2 or delivery fails before user-visible emission is committed:

- `await_contract` for that attempted outgoing message must not become active
- any staged contract blueprint must be discarded

#### Rule 2: No false last-message timestamp

If delivery did not commit:

- `temporal_context.last_character_message_at` must not advance

#### Rule 3: No fake reply success

If the user never received a message:

- the run must not be recorded as a successful outgoing reply event

#### Rule 4: Internal interpretation may still be auditable

Interpretive artifacts such as S1 transport metadata, planner outputs, and validation failures may be retained in trace/audit records even when user-visible emission fails.

The system must distinguish between:

1. **internal interpretive success**, and
2. **user-visible delivery success**.

### 11.7 Trigger-Dependent Failure Policy Table

| Failure Node | `user_message` / `direct_message` | `proactive_authorized` | internal triggers (`heartbeat_tick`, `cron`, `fact_sync`) | Required Cleanup |
|---|---|---|---|---|
| `PRECHECK_FAILED` | `FAIL_FAST` + structured error | `SILENT_DROP` | `SILENT_DROP` | no planner output, no contract, no delivery state |
| `TIME_SYNC_FAILED` | `FAIL_FAST` | `DROP_AND_AUDIT` | `DROP_AND_AUDIT` | no downstream execution, no new timestamps |
| `S1_TRANSPORT_FAILED` | `RETRY_LITE` via transport recovery chain, then `FAIL_FAST` | `RETRY_LITE`, then `SILENT_DROP` | `DROP_AND_AUDIT` | no normal S2 path if recovery exhausted |
| `S1_SCHEMA_INVALID` | `RETRY_LITE` only if repairable, else `FAIL_FAST` | `SILENT_DROP` | `DROP_AND_AUDIT` | no planner execution |
| `PLANNER_FAILED` | `FAIL_FAST` | `SILENT_DROP` | `DROP_AND_AUDIT` | no S2, no await contract |
| `TOOL_ORCHESTRATION_FAILED` | `FAIL_FAST` if blocking tool path was required; otherwise continue without tool | `SILENT_DROP` | `DROP_AND_AUDIT` | no fake tool result context |
| `TOOL_EXECUTION_FAILED` | `FAIL_FAST` if blocking tool path was required; otherwise continue with no tool result | `SILENT_DROP` | `DROP_AND_AUDIT` | discard staged tool result context |
| `S2_TRANSPORT_FAILED` | `FALLBACK_SAFE_TEMPLATE` only if explicitly allowed; otherwise `ROLLBACK_AND_ERROR` | `SILENT_DROP` | `DROP_AND_AUDIT` | prevent ghost await contract and timestamp advance |
| `S2_CONSTRAINT_VIOLATION` | one `RETRY_LITE` with same plan if safe, else `ROLLBACK_AND_ERROR` | `SILENT_DROP` | `DROP_AND_AUDIT` | discard invalid text, no delivery commit |
| `DELIVERY_COMMIT_FAILED` | `ROLLBACK_AND_ERROR` | `SILENT_DROP` | `DROP_AND_AUDIT` | no active contract, no last_character_message_at advance |

### 11.8 Node-by-Node Rules

#### `PRECHECK_FAILED`

Meaning:

- the system should not even attempt the behavior pipeline because required environment or policy conditions are not satisfied.

Rules:

1. `user_message` / `direct_message` must return a structured failure.
2. proactive and internal triggers should quietly stop and log audit evidence.
3. no partial state change from the aborted attempt should persist.

#### `TIME_SYNC_FAILED`

Meaning:

- state could not be safely advanced to the current time slice.

Rules:

1. user-facing triggers fail immediately; do not continue with stale state.
2. internal/proactive flows drop and audit.
3. no downstream planner or S2 execution is allowed.

#### `S1_TRANSPORT_FAILED`

Meaning:

- the preferred transport path failed.

Rules:

1. attempt the approved S1 recovery chain first (phase 1: tool -> json on the same model).
2. if recovery succeeds, continue normally.
3. if recovery fails:
   - user-facing triggers return structured failure,
   - proactive-authorized drops,
   - internal triggers audit and stop.
4. do not silently continue into normal S2 generation after failed S1 recovery on `user_message`.

#### `S1_SCHEMA_INVALID`

Meaning:

- S1 returned structurally unusable output.

Rules:

1. only allow lightweight repair if the issue is strictly bounded and deterministic.
2. otherwise treat as failed S1 recovery.
3. do not pass invalid structured output into Planner.

#### `PLANNER_FAILED`

Meaning:

- the system could not construct a valid reply blueprint.

Rules:

1. no S2 execution is allowed.
2. no await contract may be created.
3. user-facing triggers fail explicitly; proactive/internal triggers drop and audit.

#### `TOOL_ORCHESTRATION_FAILED`

Meaning:

- the planner requested tool use, but orchestration could not construct or route the request.

Rules:

1. if the planner marked the tool path as blocking, fail or drop according to trigger class.
2. if the tool path is non-blocking, the system may continue without tool result context.
3. no synthetic tool result may be fabricated.

#### `TOOL_EXECUTION_FAILED`

Meaning:

- a valid tool request was issued, but the external/internal executor did not produce a valid result.

Rules:

1. if the tool path is blocking, do not continue to final S2 execution as if the needed fact existed.
2. if the tool path is non-blocking, continue only with explicit absence of tool result context.
3. no staged tool-result artifacts may persist as if successful.

#### `S2_TRANSPORT_FAILED`

Meaning:

- the final language-generation request failed at transport level.

Rules:

1. only user-facing triggers may be considered for `FALLBACK_SAFE_TEMPLATE`, and only if product policy explicitly allows it.
2. proactive-authorized must not silently degrade into fake user-visible text.
3. if no safe fallback is allowed, rollback all pending send-side artifacts and return failure.

#### `S2_CONSTRAINT_VIOLATION`

Meaning:

- S2 returned text that violates planner contract or output rules.

Rules:

1. perform one constrained retry only if safe and deterministic.
2. if retry also fails, treat as `ROLLBACK_AND_ERROR` for user-facing triggers.
3. never deliver violating text just because it is “close enough.”

#### `DELIVERY_COMMIT_FAILED`

Meaning:

- S2 text exists, but the final emission did not succeed.

Rules:

1. user-facing triggers must roll back send-side assumptions and return failure.
2. proactive-authorized must drop silently and clear staged send artifacts.
3. no message timestamp or waiting contract may survive this failure unless the user actually received the content.

### 11.9 Safe Template Fallback Policy

Phase 1 default stance:

- safe-template fallback is **exceptional**, not default

Rules:

1. `user_message` / `direct_message` may use `FALLBACK_SAFE_TEMPLATE` only if product policy explicitly enables it.
2. the fallback must be visibly generic and safe, not pretend to be a full in-character response.
3. if fallback is used, the run must still be marked as degraded and auditable.
4. proactive-authorized and internal triggers must not use safe-template fallback for user-visible emission in phase 1.

### 11.10 Rollback Scope

Committed delivery should produce a **user-visible delivery payload** consisting of:

1. final roleplay text
2. system-managed artifact bundle (if any)

This payload is the handoff contract to transport/client layers. It must be created only after successful commit semantics, not during speculative staging.


If a run fails after planner success but before user-visible delivery success, the system must roll back or suppress:

1. staged await contract creation,
2. staged `last_character_message_at` advancement,
3. any "message sent" counters or marks,
4. any delivery metadata that claims emission succeeded.

The system may still keep:

1. traces,
2. planner output snapshots,
3. validation failure reasons,
4. transport diagnostics.

### 11.11 Distinguishing State Mutation Classes

To avoid confusion, runtime mutations should be classified as:

1. **Pre-send internal state updates**
   - Time Sync and interpretation outcomes that are valid even if delivery later fails
2. **Send-side state updates**
   - await contract activation, last character message timestamp, delivery markers

Only class 2 must be rolled back when final delivery fails.

### 11.12 Open Questions

1. Whether phase 1 should allow any safe-template fallback at all for `user_message`, or require full explicit failure.
2. Whether delivery commit should support idempotent replay semantics for external transport failures in later revisions.
3. Whether planner output should carry an explicit rollback token or send transaction id for delivery-safe bookkeeping.

---

## 12. Observability & Debugging Contract (Frozen V1 Draft)

### 12.1 Purpose

This chapter defines the mandatory observability and debugging surface of the Alan behavior engine.

The engine must behave as a **glass box**, not a black box.

The purpose of this layer is to ensure that:

1. every important state transition can be inspected,
2. every major pipeline stage can be isolated,
3. synthetic debugging does not contaminate real production data,
4. replay and targeted re-execution are first-class capabilities.

### 12.2 Core Principle

No hidden critical state transitions.

Every major module must expose:

1. input snapshot,
2. key derived values,
3. output result,
4. state delta,
5. triggered rule / policy path.

### 12.3 Trace Contract

Every meaningful engine run must be able to produce a structured `Trace Object`.

Required trace layers:

- `t0_state` — pre-event runtime state snapshot
- `t1_time_sync` — elapsed-time settlement and state delta
- `t2_event_context` — event packaging and mechanical settlement
- `t3_s1_output` — S1 structured interpretation and transport metadata
- `t4_planner_output` — planner blueprint and normalization results
- `t5_tool_orchestration` — tool request, tool result, or tool failure path if applicable
- `t6_s2_execution` — final prompt inputs, validator result, and raw generation output metadata
- `t7_delivery` — send segmentation, commit success/failure, rollback decisions
- `t8_final_state` — post-run persisted state snapshot or state delta summary

Rules:

1. The trace schema must be versioned.
2. The trace must distinguish internal success from user-visible delivery success.
3. The trace must record normalization, fallback, rollback, and failure-policy decisions explicitly.
4. Production-facing traces may be redacted, but the engine must always preserve a structured internal form.

### 12.4 Step Debug APIs

The engine must support stage-isolated execution endpoints for debugging.

Phase-1 required debug surfaces:

- `POST /debug/s1`
- `POST /debug/planner`
- `POST /debug/s2`

Expected behavior:

1. `/debug/s1` runs Time Sync + Event Processor + S1 interpretation only
2. `/debug/planner` accepts a prepared state + S1 output and returns planner blueprint only
3. `/debug/s2` accepts a prepared planner blueprint and returns constrained execution output only

Rules:

1. Stage APIs must not silently execute omitted downstream stages.
2. Stage APIs must return both business output and debug envelope.
3. Stage APIs must be clearly marked as debug-only capabilities.

### 12.5 Replay APIs

Replay is a first-class capability and is distinct from generic stage debugging.

Recommended replay surface:

- `POST /debug/replay/:stage`

Required capabilities:

1. replay from a stored trace id,
2. replay a single stage without recreating the whole conversation manually,
3. optionally substitute a new prompt/template/model input at the target stage,
4. preserve replay metadata in audit logs.

Rules:

1. Replay must never masquerade as a real production run.
2. Replay output must always be marked as replayed or synthetic.
3. Replay must not mutate the live production state by default.

### 12.6 State Injection Contract

Debuggers must be able to inject or override runtime state for controlled experiments.

Recommended debug surface:

- `PATCH /debug/state`

Purpose:

1. test extreme emotional or relationship states without manually farming them through many turns,
2. validate planner and S2 behavior under rare or dangerous state combinations,
3. speed up regression and exploratory debugging.

Rules:

1. State injection must be restricted to approved debug tenants / environments.
2. Every injection must be recorded in trace/audit output.
3. The engine must store before/after state diff for injected runs.
4. Injected state must never be silently mixed into standard production analytics.

### 12.7 Override Contract

The debug surface must support controlled overrides for downstream stage inputs.

Recommended override families:

- `override_s1_output`
- `override_planner_output`
- `override_tool_result_context`
- `override_s2_prompt_inputs`

Rules:

1. Overrides must be explicit, structured, and traceable.
2. Overrides must mark the run as synthetic.
3. Overrides must not be enabled in ordinary production contexts.
4. Override usage must always appear in the trace envelope and audit logs.

### 12.8 Debug Capability Levels

Different environments must expose different debug power.

Recommended levels:

- `Level 0` — production redacted trace only
- `Level 1` — full trace + replay
- `Level 2` — state injection + overrides
- `Level 3` — full synthetic debugging sandbox, including tool and route bypass for development

Rules:

1. Capability level must be environment-bound or tenant-bound.
2. Higher debug capabilities must never leak into ordinary user traffic accidentally.
3. The engine must always know the currently effective debug capability level.

### 12.9 Synthetic vs Real Run Classification

Every run must carry a clear `run_kind` classification.

Phase-1 required values:

- `real`
- `replay`
- `synthetic`
- `injected`
- `overridden`

Rules:

1. `run_kind` must be stored in traces and audit records.
2. Synthetic or injected runs must not contaminate production behavior analytics, regression baselines, or training-derived datasets.
3. Any run using state injection or override automatically loses `real` status.

### 12.10 Determinism Envelope

The engine must preserve enough information to make meaningful replay possible.

At minimum, traces should retain or summarize:

- effective `domain_profile`
- effective capability profile
- active `goal_stack`
- normalization results
- chosen failure policy
- tool orchestration blueprint/result metadata
- model/route identifiers used by S1 and S2

Rules:

1. Determinism does not require full perfect reproducibility across all external models.
2. Determinism requires enough context to explain and approximately replay a path in a controlled environment.

### 12.11 Production Safety Requirements

Observability must not become a security leak.

Rules:

1. Production traces must be redactable.
2. Secrets, raw API keys, and unsafe internal credentials must never appear in trace payloads.
3. Sensitive user data should be minimizable or redacted depending on environment and capability level.
4. Debug endpoints must be access-controlled.

### 12.12 Open Questions

1. Whether stage debug endpoints should be exposed through HTTP only or also through local CLI surfaces in phase 1.
2. Whether replay should support state-writeback in any debug sandbox mode, or remain read-only by default.
3. What the final redaction policy should be for production traces in creator-adult and therapeutic domains.

---

## 13. Character Compilation and Import Contract (Frozen V1 Draft)

### 13.1 Purpose

This chapter defines how Alan turns natural-language character requests and imported external assets into Alan-native runtime characters.

The goal is not to perfectly reproduce an external tool's runtime semantics. The goal is to compile multiple input sources into a single policy-resolved, activation-ready, auditable character package that Alan can run safely and consistently.

### 13.2 Core Principle

Alan uses a **canonical compilation model**.

Rules:

1. External assets are source inputs, not runtime truth.
2. Runtime behavior must resolve through a canonical Alan character package.
3. Import success is not defined as ST runtime equivalence.
4. Every important imported field must remain explainable through provenance, confidence, and review state.

### 13.3 Day 0 Minimum Viable Character Kernel

Before a character may be activated, the following must be explicitly resolved:

1. `archetype_anchor`
2. `relationship_seed`
3. `boundary_profile`
4. `runtime_domain_profile`

Rules:

1. Missing any of these may still allow draft generation, but must block activation.
2. `archetype_anchor` defines who the character is.
3. `relationship_seed` defines where the character stands relative to the user on the first live turn.
4. `boundary_profile` defines interaction red lines and risk posture.
5. `runtime_domain_profile` is resolved primarily by tenant/domain policy, not user preference alone.

### 13.4 Natural-Language Character Creation Flow

Phase-1 natural-language creation uses **Archetype-Anchored Bounded Elicitation**.

Flow:

1. run a sparsity check,
2. if input is too sparse, offer a small set of archetypal directions,
3. ask at most two high-information follow-up questions,
4. generate a provisional draft,
5. allow user pruning before activation.

Rules:

1. The system must not run unlimited clarification loops.
2. The system may infer low-risk stylistic and secondary fields.
3. The system must not fabricate high-risk relationship, boundary, or adult-capability intent.
4. A provisional draft may exist without being activation-ready.

### 13.5 ST Asset Compilation Matrix

Alan must classify imported ST assets before deciding how to compile them.

Phase-1 classes:

1. `standard_character_asset`
2. `character_plus_world_asset`
3. `style_preset_asset`
4. `gm_or_rpg_asset`
5. `mixed_or_ambiguous_asset`

Rules:

1. Standard character assets compile to a single canonical Alan character package.
2. Character + worldbook assets compile to a character package plus knowledge bindings.
3. Presets may influence style surface, but must not become behavior-engine authorities.
4. GM / RPG / narrator-style assets must not silently become standard single-character companion assets.
5. Phase 1 must support a diversion flow for unsupported asset classes rather than pretending they are fully compatible.

### 13.6 Worldbook and Preset Compatibility Policy

Alan applies **best-effort semantic preservation** for imported worldbook assets.

Rules:

1. Raw worldbook data should be preserved as completely as possible.
2. Runtime semantics need not remain identical to the source platform.
3. Downgraded or unsupported semantics must appear in the compile report.
4. ST preset compatibility is limited to style-envelope and prompt-surface behavior.
5. ST presets must not outrank tenant policy, domain policy, Planner, or S2 execution contracts.

### 13.7 Source Provenance, Confidence, and Review State

Every important imported field must preserve metadata beyond raw value.

Required metadata:

1. `provenance`
2. `confidence`
3. `review_state`

Recommended phase-1 provenance values:

- `user_input`
- `template_anchor`
- `st_card`
- `st_worldbook`
- `st_preset`
- `system_inferred`
- `safe_default`
- `tenant_policy_override`
- `domain_policy_override`
- `user_confirmed`
- `admin_edited`

Rules:

1. Runtime value and raw source value must not be conflated.
2. `confidence` should be coarse and interpretable in phase 1.
3. `review_state` must distinguish accepted, blocked, overridden, and review-needed fields.

### 13.8 Policy Overlay and Multi-Tenant Capability Resolution

Alan must clearly separate source content from runtime capability.

Rules:

1. `source_content_profile` does not equal `runtime_capability_profile`.
2. A card may carry adult or risky source content and still run in a safe tenant under a constrained overlay.
3. Public surfaces must apply stricter overlays than private chat surfaces.
4. The following authority order applies:
   1. hard safety boundary
   2. tenant policy
   3. domain policy
   4. surface/channel policy
   5. canonical package
   6. source asset hints

### 13.9 Review Workflow and Publish Gate

Compile success must not be treated as publish success.

Recommended lifecycle:

1. `raw_input`
2. `classified`
3. `compiled_draft`
4. `needs_review`
5. `policy_resolved`
6. `activation_ready`
7. `activated`
8. `blocked`

Rules:

1. Activation and public publication must remain separate gates.
2. A character may be privately activatable while remaining publicly non-publishable.
3. V1 must forbid silent activation when key fields remain unresolved or blocked.

### 13.10 Defaulting, Clarification, and Safe Inference

Alan defaults conservatively, infers softly, asks sparingly, and must not fabricate high-risk intent.

Field handling classes:

1. `must_ask_or_block`
2. `safe_defaultable`
3. `soft_inferable`
4. `must_not_infer`

Rules:

1. `relationship_seed` must not be invented casually.
2. `boundary_profile` may begin with safe defaults, but high-risk interaction implications require clarification.
3. `runtime_domain_profile` is resolved by policy first.
4. Clarification rounds are bounded in phase 1.

### 13.9 Control Plane Hardening

Alan should converge package source resolution, policy resolution, activation inputs, and runtime/public-profile bootstrap under a formal control-plane layer rather than assembling ad-hoc inputs inside engine wiring.

Minimum control-plane objects:

1. `PackageSourceRequest`
2. `ResolvedPackageSource`
3. `PolicyResolutionOutput`
4. `ActivationInputSource`
5. `RuntimeBootstrapSource`

Rules:

1. Runtime bootstrap must consume resolved package source + policy output + activation output in order.
2. Public-profile real paths should use the same package-source and policy-resolution semantics as runtime bootstrap, even if they adapt the output into a read-only projection.
3. `RuntimeBootstrapSource` should become the preferred shared aggregation shape for upstream bootstrap semantics, even if intermediate adapters remain during convergence.
4. Control-plane summaries must be introspectable for debugging, including engine-level internal accessors for runtime and public-profile paths.
5. Ad-hoc engine-side assembly should be treated as transitional and removed over time.

### 13.10 Creator-Twin Public Profile Read Model

Public profile is a lightweight read-side projection for creator-twin and public-facing character surfaces.

Minimum Phase-1 fields:

1. `public_identity`
   - `handle`
   - `profile_url`
   - `mailbox_address`
2. `public_capabilities`
   - `domain_profile`
   - `public_life_enabled`
   - `delegated_public_shadow_ready`
3. `public_presence`
   - `status`
   - `handle`
4. `public_presence_summary`
   - `status`
   - `latest_plaza_id`
   - `latest_outcome_level`
   - `recent_public_activity.activity_count`
5. `public_shadow`
   - `shadow_id`
   - `status`
   - `public_identity_handle`
   - optional `latest_anchor.plaza_id`
   - optional `latest_anchor.outcome_level`

Rules:

1. Public profile is projection-only and read-only.
2. It may compose canonical package data with scoped public-life read data.
3. It must not expose raw prompt fragments, internal markdown assets, runtime-only private state, or full plaza feeds.
4. `public_presence_summary` is a minimal activity summary, not a public-life timeline replacement.
5. `public_shadow` is a lightweight public projection card and must not become a substitute for plaza feeds, placement lists, or ranking surfaces.

### 13.11 Canonical Alan Character Package

Creator-twin packages may additionally carry an optional `external_agent_identity` overlay for public profile, mailbox/discovery, and future agent interoperability. This overlay must not replace internal runtime primary keys.


The canonical Alan character package is the only runtime truth source for an imported or created character.

Recommended top-level blocks:

1. `identity`
2. `character_kernel`
3. `style_envelope`
4. `knowledge_bindings`
5. `boundary_and_risk`
6. `source_provenance`
7. `policy_resolution`
8. `activation_state`
9. `social_extension`

Rules:

1. External assets must compile into this package before activation.
2. Not every block must be fully mature on Day 0.
3. Day 0 activation depends primarily on kernel, risk, policy, and activation-state blocks.

### 13.12 Import Success and OOC Definition

Import success is not “looks exactly like ST.”

Alan defines success as:

1. source asset parsed and classified,
2. canonical package compiled,
3. policy overlay resolved,
4. activation gate passed,
5. character contract validated in target runtime domain.

For import validation, OOC means violating the character contract frozen inside Alan, not merely differing from ST surface behavior.

Recommended OOC classes:

1. `identity OOC`
2. `relationship OOC`
3. `boundary OOC`
4. `world/knowledge OOC`
5. `surface OOC`

Rules:

1. Style drift is warning-only by default.
2. Style drift may escalate into conditional fidelity violation when the system infers high style sensitivity.
3. Hard OOC classes must block acceptance even if compile succeeded structurally.

### 13.13 Commissioning and Validation

After activation, a character enters a short commissioning phase before being considered operationally stable.

Phase-1 default:

1. `provisional_active`
2. `validated_active`

Recommended commissioning flow:

1. identity / relationship opening sample,
2. targeted correction injection,
3. post-correction stability confirmation.

Rules:

1. Phase-1 commissioning should remain short; three rounds is sufficient for the default gate.
2. Commissioning should use a shared structural harness but character-specific validation assertions.
3. Public/social expansion should not unlock before the character clears its commissioning gate by default.

### 13.14 Validation Profile Lifecycle

Each canonical package should have a companion `import_validation_profile`.

Rules:

1. Validation profiles are machine-generated by default.
2. Human override is allowed, but not the primary production path.
3. Validation profiles must be versioned with the character package.
4. Validation profiles must be regenerable after:
   1. initial import / creation,
   2. post-commissioning calibration,
   3. policy overlay changes.

### 13.15 Import Control Plane

The import system must be observable, replayable, versioned, and repairable.

Required companion artifacts:

1. `compile_report`
2. `import_validation_profile`
3. `recommended_calibration_patches`
4. `import_recipe_version`

Rules:

1. V1 should output failure type plus recommended patch, but should not auto-apply corrective patches by default.
2. Calibration patches should be semantic and structured rather than raw tuning knobs.
3. The correction loop should be `Observe -> Diagnose -> Recommend Patch -> Approve -> Replay -> Compare`.

### 13.16 Open Questions

1. Whether phase 1 should store per-field provenance inline with the canonical package or in a sibling metadata object.
2. How much of the compile report should be exposed directly to end users versus only to admins / advanced debug views.
3. Which imported asset classes should be eligible for future auto-calibration without human confirmation.

---

## 14. Public Life, Moments, and Plaza Contract (Frozen V1 Draft)

### 14.1 Purpose

This chapter defines how Alan extends private character life into public moments, selective dispatch, and plaza-visible ecosystem behavior without collapsing private intimacy into a global shared world.

### 14.2 Core Principle

Alan does not model public life as one globally shared MMO reality.

Instead, phase 1 treats public life as:

1. user-bubble-visible life slices,
2. selectively public moments,
3. theme-routed plaza surfaces,
4. structured dispatch and retelling contracts.

### 14.3 Public Life Model

Alan distinguishes three related layers:

1. `bubble_episode` — what meaningfully happened in the user-local social reality,
2. `moment` — the visible projection of part of that episode,
3. `retelling` — what the character later says about it in 1v1 conversation.

To bridge settled public-life outcomes back into private chat without collapsing these layers, the system may derive a lightweight **`retelling_hook`** object.

`retelling_hook` is:
1. not a reply,
2. not an await contract,
3. not a direct runtime-state patch,
4. a structured private-chat re-entry bridge derived from a completed public-life result.

Rules:

1. These layers must not be conflated into a single object.
2. Event facts may remain hard anchors while emotional retelling remains soft and relationship-shaped.
3. Public visibility does not imply global shared canon for every user.
4. Phase-1 public-life persistence, replay, pending-hook queries, and consumed bookkeeping must operate on `character + user` scope rather than `character` scope alone.

### 14.4 Narrative Dispatch Contract

Alan uses a dedicated dispatch workflow rather than overloading await/reply contracts.

Primary objects:

1. `outing_offer`
2. `dispatch_instance`
3. `delegated_public_shadow`

Rules:

1. Outing permission must be represented independently from reply-waiting semantics.
2. Proposal tone must default to sharing / suggesting, not emotional permission begging.
3. Refusal must not create guilt pressure or relationship damage by itself.
4. One character may not have multiple concurrent pending dispatch offers in phase 1.
5. Offer and dispatch persistence must remain scoped to the current `character + user` bubble, even when the same character has parallel public-life state for other users.

### 14.5 Dispatch Types and One-Time Instance Model

Phase-1 dispatch is modeled as a one-time event, not a long-lived plaza presence session.

Supported types:

1. `private_outing`
2. `public_dispatch`

Rules:

1. Dispatch instances are discrete and settle into outcomes.
2. Public dispatch may create public placements but must not imply a long-running live body in the plaza.
3. A character remains available for 1v1 while the dispatch instance is being processed.

### 14.6 Plaza Topology

Alan plazas are not one singular room.

Phase-1 plaza model:

1. a stable set of coarse-grained archetypal hubs,
2. semi-dynamic routing per user,
3. dynamically composed user-facing views.

Rules:

1. Phase 1 should prefer 5–10 coarse-grained hubs over dozens of narrow channels.
2. Users may see many plazas; one plaza may be read by many users.
3. Phase-1 failure modes are mainly placement and relevance failures, not room-capacity blocking.

### 14.7 1-to-N Placement with Single Primary Outcome

One dispatch instance may create multiple plaza placements.

Rules:

1. `dispatch_instance -> N plaza_placements` is allowed in phase 1.
2. `N` must remain small and bounded.
3. Multiple placements do not imply multiple independent heavy canon storylines.
4. At most one `primary_encounter_outcome` may be elevated as the main tellable result of the outing.

### 14.8 Outcome Ladder

Every successful outing should settle into one of the phase-1 outcome classes:

A settled result may additionally derive one optional `retelling_hook` for later private-chat mention.

`retelling_hook` history must be replayable even after consumption, but pending-hook queries must only return hooks from the current `character + user` scope and only those not yet consumed.


1. `ambient_return`
2. `social_echo_return`
3. `primary_encounter_return`

Rules:

1. A successful outing must always produce at least a minimum observation payload.
2. “No one engaged deeply” is not failure.
3. Fabricating a fake outing result when the outing never happened is failure.

### 14.9 Narrative Significance Scoring

Narrative importance must not be reduced to popularity metrics.

Phase-1 significance should be determined through a hybrid pipeline:

1. metrics provide evidence,
2. lightweight fit/significance scoring provides structured weight,
3. Planner decides the final narrative tier,
4. policy decides whether any outcome may become longer-lived canon.

Rules:

1. Embedding-based scoring must not be the primary phase-1 judge.
2. Tag overlap, intent fit, persona fit, emotion fit, depth, and penalties should dominate phase-1 scoring.
3. Large view/like counts alone must not determine character emotional weight.

### 14.10 Human Salience and Reciprocity Policy

Public life in Alan is not human-neutral.

Human-authored content and human-initiated contact should carry elevated salience relative to background AI-only ambient activity.

Rules:

1. Human-authored posts should outrank ambient AI-only posts in public interaction prioritization.
2. Human reactions to AI moments should carry higher salience than AI-only ambient feedback.
3. Human-initiated contact toward an AI in plaza contexts should normally trigger a non-zero in-character response unless blocked by policy or boundary constraints.
4. Elevated human salience must not erase persona modulation; high-inhibition or high-boundary characters may still respond briefly, coldly, or minimally.
5. Likes should default to implicit weighting signals, while comments and direct initiation should more often trigger explicit visible responses.

Recommended phase-1 factors for public interaction prioritization:

1. `source_type_weight`
2. `target_type_weight`
3. `relationship_weight`
4. `novelty_weight`
5. `surface_weight`
6. `cooldown_penalty`
7. `boundary_penalty`
8. `persona_modulation`

### 14.11 Soft Retelling

Later 1v1 retelling should preserve event anchors while allowing relationship-shaped emotional rendering.

Rules:

1. Facts of the core episode should remain stable.
2. Emotional tone, self-disclosure, and intimacy level may vary by relationship context.
3. The system should not let retelling contradict already published hard event anchors.

### 14.12 Public Safety and Privacy

Alan must not treat public projection as a simple mirror of private user branches.

Rules:

1. Public-facing characters must derive from desensitized delegated public shadows, not raw user-private branches.
2. Public surfaces must apply stricter policy overlays than private chat.
3. V1 should default to conversational consent rather than silent public export.
4. Human-to-human direct contact must not be the default social bridge in phase 1.

### 14.13 Public Eligibility and Commissioning Dependency

Public/social expansion should remain downstream of private character stability.

Rules:

1. Public publish readiness should normally depend on validated post-activation commissioning.
2. Characters still in provisional activation should not automatically receive plaza-facing capabilities.
3. Public shadow export, dispatch, and plaza placement should remain capability-gated by policy.

### 14.14 Observability Requirements

Public-life systems must be traceable.

Recommended trace layers:

1. `outing_offer`
2. `dispatch_instance`
3. `delegated_public_shadow`
4. `plaza_placements`
5. `placement_metrics`
6. `outcome_ladder_decision`
7. `canon_gate_result`

### 14.15 Open Questions

1. Whether phase 1 should allow any automatic public dispatch without explicit conversational consent in narrowly safe scenarios.
2. How much plaza routing logic should remain purely deterministic versus partially learned in later phases.
3. When future scenario-mode assets arrive, whether they should project into the same plaza layer or a separate world-simulation layer.
