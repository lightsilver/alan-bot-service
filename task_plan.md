# Parameter Tracking Plan

## Goal
Cross-verify WI progressive disclosure parameters for both character workspaces
(`Ran` on port `7188`, `Frieren` on port `7189`) and write a consolidated report
to `/tmp/alan-e2e/results/param-tracking-report.md` without modifying source
code.

## Phases
- [complete] Run requested verification probes against both workspaces.
- [complete] Summarize results and identify any mismatches or anomalies.
- [complete] Write consolidated markdown report to `/tmp/alan-e2e/results/param-tracking-report.md`.
- [complete] Re-run lightweight verification on the generated report before completion.

## Constraints
- Do not modify source code.
- Leave unrelated working tree files untouched.

## Errors Encountered
- Initial `tsx -e` probe form using `./src/.../*.js` imports failed to resolve from eval in this checkout. Switched to equivalent read-only probes using `.ts` imports and verified the actual runtime state successfully.

## 2026-03-19 WI Directory E2E Run

### Goal
Run `test-workspace/e2e-wi-directory.ts`, capture the generated WI Directory
artifacts, and verify the raw traces per turn without modifying source code.

### Phases
- [complete] Run the WI Directory E2E script to completion.
- [complete] Read `e2e-results/wi-directory/dialogue.md` and
  `e2e-results/wi-directory/traces-summary.json`.
- [complete] Inspect raw trace files for S1/S2 prompt and WI entry invariants.
- [in_progress] Report full output including any errors.

### Constraints
- Do not modify source code.
- Report generated output verbatim rather than summarizing it.
- Leave unrelated working tree changes untouched.

### Errors Encountered
- `NODE_TLS_REJECT_UNAUTHORIZED=0 npx tsx test-workspace/e2e-wi-directory.ts`
  exited with code `0`, but all five chat turns failed with
  `Chat failed: 404 404 Not Found`.
- `e2e-results/wi-directory/dialogue.md` contains only the heading because no
  turns completed successfully.
- `e2e-results/wi-directory/traces-summary.json` and
  `e2e-results/wi-directory/traces-full.json` are empty arrays.
- The raw trace directory expected by the script,
  `/tmp/alan-e2e/workspace-frieren/tenants/default/traces`, does not exist.

## 2026-03-19 Orion Card Generation + Conversation E2E

### Goal
Run the requested end-to-end test against the local server on port `7088`,
generate the Orion card from the provided source text, inspect the generated
workspace files, execute every provided conversation scenario, and save the raw
results to
`/mnt/nas/vault/tasks/active/orion-e2e-test/results/conversation-logs.json`
without evaluating output quality or modifying source code.

### Phases
- [complete] Read the active planning files and prepare this E2E run.
- [complete] Ensure the local server is healthy on port `7088`.
- [complete] Generate the Orion card and capture the API response.
- [complete] Inspect the generated workspace artifacts and record previews.
- [complete] Execute all conversation scenarios and save raw logs.
- [complete] Verify the saved JSON artifact before completion.

### Constraints
- Do not modify source code.
- Save raw responses only; do not score or judge quality.
- Leave unrelated working tree files untouched.

### Errors Encountered
- The `planning-with-files` skill referenced a `session-catchup.py` helper path
  that does not exist under `/home/jehuty/.agents/skills/planning-with-files/`
  in this environment, so session recovery was done by reading the existing
  planning files directly.
- The live server on port `7088` does not expose `POST /admin/cards/generate`;
  the full Orion generation request returned `404 Not Found`.
- The live server on port `7088` also does not expose `POST /soulvai/chat`
  under this runtime configuration; all `20` attempted conversation turns
  returned `404 Not Found`.
- Because generation never succeeded, the expected workspace files
  (`IDENTITY.md`, `SOUL.md`, `IMPULSE.md`, `internal/card-data.json`,
  `internal/greetings.json`) were all absent under
  `/tmp/orion-e2e-workspace/tenants/default`.

## 2026-03-20 PRD Completion Audit

### Goal
Read `docs/debug/specs/alan-behavior-engine-dev-spec.md`, cross-check the
current `soulvai2`-first implementation and representative tests, and report
the current completion level of the PRD without modifying product code.

### Phases
- [complete] Read repo constraints, architecture/development docs, and the PRD section map.
- [complete] Cross-check runtime state, domain policy, control-plane, trace/debug, card import, and public-life code paths.
- [complete] Run representative tests for state/bootstrap, control-plane, `soulvai2`, `api-v1`, card import, and public-life.
- [in_progress] Write the completion assessment with completed vs partial vs pending slices.

### Constraints
- Do not modify product code.
- Use repo-hosted docs and skills as canonical project facts.
- Preserve unrelated working tree changes.

### Errors Encountered
- The `planning-with-files` helper `session-catchup.py` path is still absent in
  this environment, so session recovery again fell back to reading the existing
  planning files plus `git diff --stat`.
