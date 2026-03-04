# Alan Upgrade R1 Acceptance

Date: 2026-03-03  
Scope: FR-1 ~ FR-5 from `docs/alan-upgrade-r1-prd.md`

## 1. Automated Verification

Run in repo root:

```bash
npm run verify:r1
```

Expected:

- `typecheck` passes
- `test:r1` passes (admin routes, custom profile store, social compatibility)

## 2. API Smoke Verification

Assume Alan server is running at `http://127.0.0.1:7089`.

### 2.1 Custom Emotion Config Roundtrip

```bash
curl --silent --show-error http://127.0.0.1:7089/admin/custom-emotions | jq '.'
```

Then update:

```bash
curl --silent --show-error -X POST http://127.0.0.1:7089/admin/custom-emotions \
  -H 'Content-Type: application/json' \
  -d '{
    "custom_emotions": {
      "focus_mode": {
        "range": [0, 1],
        "baseline": 0.4,
        "projection": {"joy": -0.2, "anger": 0.8}
      }
    },
    "profile_gains": {
      "focus_mode": 1.25
    }
  }' | jq '.'
```

Expected:

- response `status: ok`
- next `GET /admin/custom-emotions` returns `focus_mode`
- runtime takes effect without restart (cache invalidation path)

### 2.2 Batch Eval + Report Persistence

```bash
curl --silent --show-error -X POST http://127.0.0.1:7089/admin/eval/batch \
  -H 'Content-Type: application/json' \
  -d '{
    "cases": [
      {"id": "case-a", "prompts": ["hello"]},
      {"id": "case-b", "prompts": ["who are you?"]}
    ]
  }' | jq '.'
```

Capture `report_id`, then query:

```bash
curl --silent --show-error http://127.0.0.1:7089/admin/eval/reports | jq '.'
curl --silent --show-error http://127.0.0.1:7089/admin/eval/reports/<report_id> | jq '.'
```

Expected:

- report appears in list
- detail API returns full case results and summary

## 3. Dashboard Manual QA

Assume dashboard dependencies are installed and dashboard is running.

```bash
cd dashboard
npm run dev
```

Checklist:

- `/custom` page loads and shows current custom state
- can add/remove emotion entries
- numeric validation blocks invalid range/baseline/projection/delta gain
- save success refreshes page data
- sidebar has `Custom` navigation entry

## 4. Deployment Pack QA

Deploy scripts and runbook path:

- `deploy/deploy-embedding-proxy.sh`
- `deploy/deploy-social-server.sh`
- `deploy/healthcheck.sh`
- `deploy/README.md`

Smoke command:

```bash
EMBED_URL=http://127.0.0.1:8098 \
SOCIAL_URL=http://127.0.0.1:8099 \
ALAN_URL=http://127.0.0.1:7089 \
./deploy/healthcheck.sh
```

Expected:

- embedding/social/alan health endpoints all return success

