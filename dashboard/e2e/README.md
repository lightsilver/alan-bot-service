# Dashboard E2E

## Smoke test scope

- Verify backend API through dashboard rewrites (`/api/v1/health`, `/api/v1/models`).
- Open `/chat` and verify chat input is interactive.
- Navigate to `/import`, `/models`, `/debug` using sidebar links.
- Assert route transitions and key page headings.
- Run quick setup flow: parse/probe (mocked), assign S1/S2, then send chat input.
- Run import flow: upload card/worldbook/preset, toggle worldbook/preset, run debug simulate.
- Verify tenant isolation for proactive messages via tenant-specific headers.

## Reusable helpers

- `helpers/api-client.ts`: context-bound API wrapper based on `page.request`
  to keep E2E requests tenant-safe and assertion-friendly.
- `helpers/flows.ts`: reusable dashboard flows (quick setup, S1/S2 assign,
  worldbook/preset upload, enable/disable checks).
- `helpers/provider-mock.ts`: local OpenAI-compatible mock provider shared by
  parse/probe E2E scenarios.
- `helpers/tenant.ts`: tenant-scoped request helpers for proactive isolation
  checks.

## Commands

```bash
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:ui
```

## First-time setup

```bash
npm install
npm run test:e2e:install
```

## Runtime prerequisites

By default, `npm run test:e2e` auto-starts:

- `alan` backend (`../`, with `ALAN_WORKSPACE=test-workspace/e2e-run`)
- `dashboard` frontend (`./`)

You can also run against an existing dashboard server:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```
