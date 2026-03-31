# Primary Mode State Settlement Design (Task 2.1 Follow-Up)

Date: 2026-03-31
Status: DESIGN NEEDED
Depends on: Architecture decision (`docs/decisions/2026-03-31-canonical-behavior-path.md`)

## Context

The architecture decision chose "keep primary, upgrade incrementally." The immediate P0 work (PG adapter parity, doc corrections) is complete.

The next step is adding post-reply state settlement to the `primary` path so behavior state evolves properly, not just through the public-life bridge side path.

## What the Public-Life Bridge Already Does (in primary)

When `public_life_side_effects_allowed === true`, the bridge calls:
- `event_ingestion` (accepts event, stamps timestamps)
- `resolveAwaitContractInState` (resolve/expire contracts)
- `processIncomingEvent` (apply emotion + relationship deltas)
- `saveState` (persist updated state)

Evidence: `clawti-engine.ts:2471-2509`, `behavior-public-life-bridge.ts:94-139`

## What's Missing in Primary vs Limited

| Capability | Limited(canary) | Primary via bridge | Gap |
|-----------|----------------|-------------------|-----|
| Time sync (decay, momentum) | YES | NO | Missing decay/fermentation between turns |
| Threshold refresh | YES | NO | Overrides not recalculated |
| Turn goal refresh | YES | NO | Turn goals not refreshed |
| Cadence learner | YES | NO | Cadence baseline not updated |
| Planner | YES | NO | No planner (architecture decision accepts this) |
| Limited S2 | YES | NO | No structured S2 (architecture decision accepts this) |

## Design Questions

1. **Should time-sync run before or after Pipeline.run in primary?** In limited, it runs before the planner. In primary, there's no planner, so it could run either pre-pipeline or post-pipeline.

2. **Should threshold refresh happen in the bridge or as a separate hook?** The bridge already does event processing. Adding threshold refresh to the bridge is the smallest change.

3. **Conflict risk**: If both the bridge and a new state settlement hook write to the same state, we risk double-writes. The design must ensure single-writer discipline per spec §5.4.

4. **Should this be opt-in?** Another env gate, or always-on when `primary` + `state_update_allowed`?

## Recommended Approach

Add time-sync + threshold refresh to the existing public-life bridge call path (not as a separate hook). This:
- Avoids double-write conflicts
- Reuses the existing state load/save in the bridge
- Is the smallest delta from current behavior
- Keeps the change scoped to one code path

## Estimated Effort

MEDIUM — requires careful integration with existing bridge lifecycle, testing against regression suite, and verification that state doesn't double-evolve.

## Next Step

Create a detailed implementation plan when this becomes the active work item. Do not rush this — incorrect state settlement is worse than no state settlement.
