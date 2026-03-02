# CI Required Checks

This repo now provides:

- Workflow: `.github/workflows/e2e.yml`
- Branch protection payload: `.github/branch-protection.main.json`
- One-shot setup script: `scripts/enable-branch-protection.sh`

## Required checks enforced on `main`

- `E2E / backend-e2e`
- `E2E / dashboard-e2e`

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
