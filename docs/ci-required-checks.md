# CI Required Checks

This repo now provides:

- Workflow: `.github/workflows/e2e.yml`
- Workflow: `.github/workflows/nightly-regression.yml`
- Branch protection payload: `.github/branch-protection.main.json`
- One-shot setup script: `scripts/enable-branch-protection.sh`

## Required checks enforced on `main`

- `E2E / eval-harness-exit-codes`
- `E2E / backend-e2e`
- `E2E / dashboard-e2e`

`E2E` is now the PR-required fast gate:

- eval-harness gate exit-code verification (`0/11/12/13/14`)
- critical unit checks
- contract checks
- backend smoke e2e
- dashboard smoke e2e

`Nightly Regression` runs full backend tests, full dashboard e2e, and provider
conformance matrix (`openai` + `anthropic`), plus companion suite baseline
regression checks.

Companion nightly baseline reuse:

- Workflow tries to fetch `nightly-companion-baseline` from the latest
  successful `Nightly Regression` run on `main`.
- If artifact contains `suite.summary.json`, it is reused as `BASELINE_SUMMARY`.
- If no valid artifact exists, nightly job auto-generates a baseline and continues.
- Current run always uploads next baseline under `nightly-companion-baseline`
  (`test-reports/nightly-companion/baseline-next`) for future reuse.

## Failure labels in CI logs

- `contract-break` for conformance/contract failures
- `behavior-regression` for backend regression failures
- `test-flaky` for dashboard e2e instability/failure

## Setup steps

1. Ensure GitHub CLI is authenticated:

```bash
gh auth login -h github.com
```

2. Apply protection rules to `main` on `origin` repo:

```bash
./scripts/enable-branch-protection.sh
```

3. Optional: apply to another branch or repo:

```bash
./scripts/enable-branch-protection.sh release owner/repo
```

## Notes

- Run the workflow at least once so check names are visible in branch protection UI.
- The script sets strict status checks (`strict: true`) so branch must be up to date before merge.
