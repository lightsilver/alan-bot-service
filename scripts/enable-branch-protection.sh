#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRANCH="${1:-main}"
REPO="${2:-}"
PAYLOAD_FILE="$ROOT_DIR/.github/branch-protection.main.json"

if ! command -v gh >/dev/null 2>&1; then
  echo "gh CLI not found. Install GitHub CLI first: https://cli.github.com/" >&2
  exit 1
fi

if [[ ! -f "$PAYLOAD_FILE" ]]; then
  echo "Missing payload file: $PAYLOAD_FILE" >&2
  exit 1
fi

if [[ -z "$REPO" ]]; then
  REMOTE_URL="$(git -C "$ROOT_DIR" remote get-url origin)"
  REPO="$(echo "$REMOTE_URL" | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')"
fi

if [[ -z "$REPO" ]]; then
  echo "Could not infer repository. Pass it explicitly, e.g. ./scripts/enable-branch-protection.sh main owner/repo" >&2
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "gh auth is not valid. Run: gh auth login -h github.com" >&2
  exit 1
fi

echo "Applying branch protection to $REPO:$BRANCH ..."
gh api \
  --method PUT \
  -H "Accept: application/vnd.github+json" \
  "repos/$REPO/branches/$BRANCH/protection" \
  --input "$PAYLOAD_FILE" >/dev/null

echo "Branch protection applied."
echo "Verifying required status checks..."
gh api \
  -H "Accept: application/vnd.github+json" \
  "repos/$REPO/branches/$BRANCH/protection/required_status_checks" \
  --jq '.contexts'
