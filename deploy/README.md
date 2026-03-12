# Deployment Runbook (R1)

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

- `ALAN_PORT=7088`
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
ALAN_URL=http://127.0.0.1:7088 \
./deploy/healthcheck.sh
```

If `jq` is unavailable, remove the `| jq '.'` segments in the script.
