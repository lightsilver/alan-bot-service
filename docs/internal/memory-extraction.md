# Memory Extraction Profile

This profile controls how free-form memory lines are turned into:

1. facts
2. commitments
3. affective traces

## File Location

Runtime file:

`<workspace>/internal/memory-extraction.json`

Template:

`docs/internal/memory-extraction.template.json`

## Rollout Flow

1. Copy template into tenant workspace:
   `cp docs/internal/memory-extraction.template.json <workspace>/internal/memory-extraction.json`
2. Edit rules for target character/domain.
3. Reload without restart:
   `POST /admin/memory-extraction/reload`
4. Verify active profile:
   `GET /admin/memory-extraction`
5. Optional (PG mode) verify persist pipeline health:
   `GET /admin/memory/persist-stats`

## Rule Fields

Each regex rule supports:

1. `pattern` (required)
2. `flags` (optional, example: `i`)

Facts also support:

1. `key` (target fact key)
2. `valueGroup` (capture group index)

Affective rules also support:

1. `emotion`
2. `intensity` (0-1)
3. `valence` (-1 to 1)

## Safety Notes

1. Invalid JSON or invalid regex will not crash runtime.
2. Reload failure keeps current in-memory profile untouched.
3. If file is missing, reload applies built-in default profile.
