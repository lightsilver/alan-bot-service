# Alan Repo Instructions

## Alan Debug Protocol

Use the Alan Debug Protocol whenever the user asks about any of the following:

- prompt assembly or prompt stitching
- parameter propagation across Alan modules
- module health, module status, or module-by-module diagnosis
- trace-based behavior debugging
- why Alan produced a specific behavioral outcome

### Mode Selection Order

Choose the narrowest useful mode first:

1. `S1 audit` — for System 1 prompt assembly, S1 outputs, and S1 engineering attribution
2. `S2 audit` — for System 2 layer assembly, S2 outputs, and reply-generation diagnosis
3. `full-chain debug` — for cross-module flow, handoff, and degradation diagnosis

Escalate to a broader mode only if the narrower mode is insufficient.

### Command Preference

Prefer stable repo entrypoints over raw HTTP or ad-hoc script paths.

Recommended command family:

- `npm run debug:s1:layered -- --target-file <file> "message"` for new live S1 runs
- `npm run audit:s1 -- "message"` when preflight is already handled
- `npm run audit:s1:trace -- <trace_id>` for existing traces
- future protocol commands in the same family as they are added

### Reporting Rule

Return structured reports with warnings and degraded-state notes when fields are missing. Do not silently skip missing protocol data.

### Workflow Doc

For the full protocol, read:

- `docs/debug/workflows/alan-debug-protocol.md`
