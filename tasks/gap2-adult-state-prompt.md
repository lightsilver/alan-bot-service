# Task: Adult Domain State Extensions (creator_adult)

## Context
The Alan Behavior Engine has a RuntimeState at `src/behavior/state/types.ts` that currently has no adult-specific fields. The `current_emotion_state.arousal` is generic (not sexual). Domain policy already resolves `creator_adult` as a distinct profile. We need namespaced domain extensions.

## Working Directory
`/media/jehuty/4A20C54820C53BA7/openclawVPS/alan`

## Objective
Add optional namespaced `domain_extensions.creator_adult` to RuntimeState. Only exists when `identity.domain_profile === 'creator_adult'`.

## Implementation Steps

### 1. Extend `src/behavior/state/types.ts`

Add after the existing types:

```typescript
export interface AdultDomainExtension {
  intimacy_score: number;      // 0-100
  sexual_tension: number;      // 0-100
  intimate_openness: number;   // 0-100
  erotic_confidence: number;   // 0-100
  role_preference?: Record<string, number>;  // optional, values 0-100
}

export interface DomainExtensions {
  creator_adult?: AdultDomainExtension;
}
```

Add to `RuntimeState` interface:
```typescript
domain_extensions?: DomainExtensions;
```

### 2. Extend `src/behavior/state/ownership.ts`

Add protected field paths for adult domain extension fields:

```typescript
// Add to PROTECTED_FIELD_GETTERS:
'domain_extensions.creator_adult.intimacy_score': (state: RuntimeState) => state.domain_extensions?.creator_adult?.intimacy_score,
'domain_extensions.creator_adult.sexual_tension': (state: RuntimeState) => state.domain_extensions?.creator_adult?.sexual_tension,
'domain_extensions.creator_adult.intimate_openness': (state: RuntimeState) => state.domain_extensions?.creator_adult?.intimate_openness,
'domain_extensions.creator_adult.erotic_confidence': (state: RuntimeState) => state.domain_extensions?.creator_adult?.erotic_confidence,
```

Add to PROTECTED_FIELD_OWNERS:
```typescript
'domain_extensions.creator_adult.intimacy_score': withBootstrap('event_processor'),
'domain_extensions.creator_adult.sexual_tension': withBootstrap('event_processor', 'time_sync'),
'domain_extensions.creator_adult.intimate_openness': withBootstrap('event_processor'),
'domain_extensions.creator_adult.erotic_confidence': withBootstrap('event_processor'),
```

Add range assertions in `assertInvariants()` — if domain_extensions.creator_adult exists, all 4 numeric fields must be [0, 100]. Also add invariant: if `identity.domain_profile !== 'creator_adult'`, then `domain_extensions?.creator_adult` must be undefined.

### 3. Extend `src/behavior/state/bootstrap-from-package.ts`

In `bootstrapRuntimeStateFromPackage()`, after creating the base state:

```typescript
// After the base return object, conditionally add domain_extensions
if (input.pkg.boundary_and_risk.runtime_domain_profile === 'creator_adult') {
  state.domain_extensions = {
    creator_adult: {
      intimacy_score: 0,
      sexual_tension: 0,
      intimate_openness: 30,  // slight openness as safe default
      erotic_confidence: 20,  // low initial confidence
    },
  };
}
```

Refactor the function to build state, then conditionally add extensions, then return.

### 4. Create tests: `src/behavior/state/__tests__/adult-extension.test.ts`

Using vitest. Mirror the patterns from `src/behavior/state/__tests__/ownership.test.ts`.

Test cases:
1. **Bootstrap with creator_adult**: produces correct domain_extensions with safe defaults
2. **Bootstrap with companion_safe**: domain_extensions is undefined (no adult extension)
3. **Bootstrap with therapeutic_support**: domain_extensions is undefined
4. **Ownership: event_processor can modify adult fields**: assertOwnership passes
5. **Ownership: unauthorized owner rejected**: assertOwnership throws for non-authorized owners modifying adult fields
6. **Range check: OOB value caught**: assertInvariants throws when intimacy_score > 100
7. **Invariant: companion_safe with adult extension**: assertInvariants throws (domain_profile mismatch)
8. **Range check: role_preference values**: if present, each value must be [0, 100]

Helper for creating test packages:
```typescript
function makePackage(domain: DomainProfile): CanonicalCharacterPackage {
  // Return a minimal activation-ready package with the given domain profile
}
```

## Acceptance Criteria
- `npm run build` passes
- `npm test` passes (all existing + new tests)
- Adult extension only bootstrapped for creator_adult domain
- Ownership rules prevent unauthorized mutation
- Range invariants enforced (0-100)
- Domain profile mismatch caught by invariant check

## Important Patterns
- ESM project (.js extensions in imports)
- Tests use vitest
- State ownership uses structuredClone for before/after comparison
- Follow existing code style
