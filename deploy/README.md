# Deployment Runbook (R1)

> 2026-03-14 current production deploy path:
> - use the repo-root `/Users/lightsilver/workspace/alan-bot-service/deploy.sh`
> - production Alan runtime port is `7090`
> - production PG is server-local; Supabase is only the one-time bootstrap source
> - production deploy now expects `/root/p/alan-bot-service/.env.server`
> - this file remains useful for component-level health checks and side services

## Systemd

The production deploy script can install either unit. `--install-systemd`
picks `deploy/${ALAN_SERVICE_NAME}.service` when present, so every flavor
carries its own `EnvironmentFile` in the repo and is reproducible from a
clean machine.

### Soulvai (default, port 7090, `.env.server`)

```bash
cd /Users/lightsilver/workspace/alan-bot-service
./deploy.sh --install-systemd
```

- template: `deploy/alan-bot.service`
- env: `/root/p/alan-bot-service/.env.server`
- unit: `/etc/systemd/system/alan-bot.service`

### Clawti (port 8090, `.env.clawti`)

```bash
cd /Users/lightsilver/workspace/alan-bot-service
ALAN_SERVICE_NAME=clawti-alan-bot ALAN_PORT=8090 ./deploy.sh --install-systemd
```

- template: `deploy/clawti-alan-bot.service`
- env: `/root/p/alan-bot-service/.env.clawti`
- unit: `/etc/systemd/system/clawti-alan-bot.service`

Rule of thumb: any new flavor **must** ship a matching
`deploy/<service-name>.service` with the correct `EnvironmentFile=` line,
so the systemd unit and the intended env file can never drift silently
(we previously edited `.env.server` expecting the clawti unit to pick
it up — it didn't, because the clawti unit reads `.env.clawti`).

This folder contains rollout helpers for the single-app Alan service and its
dependencies.

## 1) Embedding Proxy

```bash
./deploy/deploy-embedding-proxy.sh /opt/alan/embedding-proxy
cd /opt/alan/embedding-proxy
export EMBEDDING_PROXY_PORT=8098
export SILICONFLOW_API_KEY=sk-xxx
npm start
```

Health:

```bash
curl -s http://127.0.0.1:8098/health
```

## 2) Social Event Bus Server

```bash
./deploy/deploy-social-server.sh /opt/alan/social-server
cd /opt/alan/social-server
export ALAN_SOCIAL_PORT=8099
export ALAN_SOCIAL_DB=./social.db
npm run social:start
```

Health:

```bash
curl -s http://127.0.0.1:8099/health
```

## 3) Alan Service

The runtime is now a single HTTP app. Public product routes, `/api/v1/*`, and
`/console/*` all share the same port.

Set in Alan runtime:

- `ALAN_PORT=7090`
- `ALAN_SERVICE_KEY=...`
- `ALAN_EMBEDDING_URL=http://127.0.0.1:8098`
- `ALAN_EVENT_BUS_URL=http://127.0.0.1:8099`

Optional:

- `ALAN_PG_URL=postgres://...`
- `ALAN_WORKSPACE_ROOT=/srv/alan/workspace-cache`

## 4) Full Health Check

```bash
EMBED_URL=http://127.0.0.1:8098 \
SOCIAL_URL=http://127.0.0.1:8099 \
ALAN_URL=http://127.0.0.1:7090 \
./deploy/healthcheck.sh
```

If `jq` is unavailable, remove the `| jq '.'` segments in the script.

## 5) SS Docker Deployment

For the SS product flavor, prefer Docker over a bare-repo systemd runtime.
This avoids native dependency drift such as `better-sqlite3` bindings on new
machines.

Files:

- `Dockerfile`
- `deploy/ss-alan.compose.yml`
- `deploy/deploy-ss-alan-docker.sh`

Expected env file on the target host:

- `/root/p/alan-bot-service/.env.ss`

Expected runtime:

- host: `usa-ny2`
- port: `8290`
- route prefix: `/ss/*`

Typical remote flow:

```bash
cd /root/p/alan-bot-service
bash deploy/deploy-ss-alan-docker.sh
curl -s http://127.0.0.1:8290/ss/health
```
