---
name: eval-harness
description: Use when defining or running repeatable regression checks for soulvai2 chat, bootstrap, or runtime parity before shipping changes.
---

# Eval Harness

## Use It For

- `soulvai2` chat regression
- profile/domain bootstrap regression
- runtime parity checks
- release gating before pushing main

## Preferred Evidence

1. targeted `vitest`
2. `npm run typecheck`
3. live drill
4. optional live HTTP smoke

## Current High-Value Checks

```bash
npx vitest run \
  src/storage/pg/__tests__/soulvai2-domain-profile-repair.test.ts \
  src/storage/pg/__tests__/clawti-engine-behavior.test.ts \
  src/storage/pg/__tests__/clawti-engine-kernel-entry.test.ts \
  src/server/routes/__tests__/soulvai2.test.ts

npm run drill:soulvai2:profile-injection
npm run typecheck
```
