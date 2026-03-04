# Deployment Runbook (R1)

This folder contains practical scripts for production rollout of Alan dependencies.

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

## 3) Engine Environment

Set in Alan runtime:

- `ALAN_EMBEDDING_URL=http://127.0.0.1:8098`
- `ALAN_EVENT_BUS_URL=http://127.0.0.1:8099`

## 4) Full Health Check

```bash
EMBED_URL=http://127.0.0.1:8098 \
SOCIAL_URL=http://127.0.0.1:8099 \
ALAN_URL=http://127.0.0.1:7089 \
./deploy/healthcheck.sh
```

If `jq` is unavailable, remove the `| jq '.'` segments in the script.
