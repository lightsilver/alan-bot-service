---
name: soulvai2-regression-users
description: Use when running repeatable live PG-backed soulvai2 regression against real agents and users, especially for same-character dual-user isolation, chat persistence, private-state verification, and release checks before shipping.
---

# Soulvai2 Regression Users

## Use It For

- same `character_id`, two `user_id` isolation proof
- live `/soulvai2/chat` persistence checks
- PG-backed private-state verification
- proving runtime workspace materialization is cache-only, not truth

## Preferred Commands

```bash
npm run show:soulvai2:local-context
npm run verify:soulvai2:dual-user-live-proof
npm run verify:soulvai2:private-state
npm run verify:soulvai2:release-gate
```

## Dual-User Proof Contract

`verify:soulvai2:dual-user-live-proof` must prove all of the following against one real `character_id` and two real `user_id` rows:

1. both users can chat with the same character
2. chat history does not bleed across users
3. `alan_private_fault_state` stays user-scoped
4. `alan_private_emotion` stays user-scoped
5. `alan_behavior_state` stays user-scoped
6. `alan_goal_user_state` stays user-scoped
7. `alan_proactive_user_runtime` stays user-scoped
8. `alan_proactive_user_messages` stays user-scoped
9. `alan_private_memory_*` stays user-scoped
10. deleting the local runtime workspace and restarting still reloads truth from PG

## Notes

- Prefer a live agent that already has at least two distinct conversation users.
- Prefer guest users when available to minimize operator impact.
- If a regression only passes with pre-existing local workspace files, treat that as a failure.
- If a regression reveals a schema hole, add a migration and run it. Do not paper over it in code.
