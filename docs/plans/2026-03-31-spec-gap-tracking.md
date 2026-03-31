# Spec Gap Tracking

Date: 2026-03-31
Source: `docs/debug/specs/alan-behavior-engine-dev-spec.md`

## Remaining Spec Gaps

| Gap | Spec Section | Current State | Estimated Effort | Priority |
|-----|-------------|---------------|-----------------|----------|
| General tool orchestration | §8.5 | Schema exists in planner (`tool_orchestration_blueprint`). Execution limited to photo regen. No general tool routing to stronger models. | HIGH | P2 |
| Media payload delivery | §8.5 | Schema exists in planner (`media_payload_blueprint`). No general media attachment beyond photo regen. | HIGH | P2 |
| Plaza topology | §14.6 | Zero implementation. Spec defines coarse-grained archetypal hubs, theme routing, character dispatch. | VERY HIGH | P3 |
| `fact_sync` trigger handler | §6.4 | Trigger type accepted by entry-guard. No dedicated sync pipeline. | LOW | P3 |
| `monetization_event` trigger handler | §6.4 | Trigger type accepted by entry-guard. No dedicated monetization handler. | LOW | P3 |
| `power_dynamic` consumer | §4.5 | Deferred to phase 2 by spec itself. No consumer exists. | LOW | P3 |
