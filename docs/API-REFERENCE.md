# Alan Engine API Reference

更新时间: 2026-03-10

> 吸收并替代:
> - `docs/api-v1-interface-spec.md`
> - `docs/debug-console-api-v1-examples.md`
> - `docs/debug-console-api-v1-openapi.yaml`

## 1. 适用范围

这份文档描述当前真实可用的 HTTP 面，并给出每组 API 的调用链。

当前只有一个 base URL:

- `http://localhost:7088`

## 2. 认证与作用域

### 2.1 产品路由认证

- `/soulvai2/*`、`/clawti/*`: `x-service-key`, 匹配 `CLAWTI_SERVICE_KEY` 或 `ALAN_SERVICE_KEY`
- `/soulvai/*`: `x-service-key`, 匹配 `SOULVAI_SERVICE_KEY` 或 `ALAN_SERVICE_KEY` 或 `CLAWTI_SERVICE_KEY`
- `/health`、`/soulvai2/health`、`/clawti/health`、`/soulvai/health`: 无认证

### 2.2 `/api/v1/*` 认证

- `/api/v1/health`: 无认证
- 其余 `/api/v1/*`: `serviceKeyAuth`
- 支持:
  - `x-service-key`
  - `Authorization: Bearer ...`
  - `Authorization: Basic ...`

### 2.3 PG scope 命中规则

`/api/v1/*` 中，以下输入会尝试命中 `ClawtiEngine`:

1. `workspace_key`
2. `product=soulvai2|clawti` + `character_id + user_id`

否则回退到 `AlanEngine` 路径。

## 3. 路由家族总表

### 3.1 产品与兼容路由

| Method | Path | 调用链 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/health` | `healthRoutes -> JSON` | 服务健康检查 |
| `POST` | `/v1/messages` | `anthropicRoutes -> AlanEngine.inbox.submit -> AlanEngine.run -> Pipeline.run` | Anthropic compatibility |
| `GET` | `/soulvai2/health` | `createPgChatRoutes -> JSON` | 主产品健康检查 |
| `POST` | `/soulvai2/chat` | `createPgChatRoutes -> resolveWorkspaceKey -> MessageInbox -> ClawtiEngine.run -> PG flush` | 主产品非流式聊天 |
| `POST` | `/soulvai2/chat/stream` | `createPgChatRoutes -> MessageInbox(hooks) -> ClawtiEngine.run -> Anthropic SSE` | 主产品流式聊天 |
| `GET` | `/clawti/health` | `createPgChatRoutes -> deprecated header -> JSON` | 兼容健康检查 |
| `POST` | `/clawti/chat` | `createPgChatRoutes -> deprecated header -> ClawtiEngine.run` | 兼容非流式聊天 |
| `POST` | `/clawti/chat/stream` | `createPgChatRoutes -> deprecated header -> ClawtiEngine.run -> Anthropic SSE` | 兼容流式聊天 |
| `GET` | `/soulvai/health` | `soulvaiRoutes -> JSON` | 旧 soulvai 健康检查 |
| `POST` | `/soulvai/chat` | `soulvaiRoutes -> validate workspace_key -> MessageInbox -> SoulvaiEngine.run` | 旧 soulvai 非流式聊天 |
| `POST` | `/soulvai/chat/stream` | `soulvaiRoutes -> MessageInbox(onSystem2Chunk) -> SoulvaiEngine.run -> Anthropic SSE` | 旧 soulvai 流式聊天 |

### 3.2 `/console/*`

| Method | Path | 调用链 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/console/*` | `serviceKeyAuth -> serveStatic(console/dist)` | 控制台 SPA |

控制台前端自身的数据仍然走 `/api/v1/*`。

## 4. `/api/v1/*` 调用链规则

总规则:

```text
/api/v1/*
-> serviceKeyAuth
-> apiV1Routes()
-> resolveClawtiScope()
-> if PG scope:
     ClawtiEngine helper / PG-backed path
   else:
     forward(adminApp|debugApp|cardsApp|presetsApp|worldbooksApp|proactiveApp)
     or direct AlanEngine method
-> { ok, data | error }
```

## 5. `/api/v1/*` 端点索引

### 5.1 系统与配置

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | 否 | `apiV1Routes -> uptime/config snapshot` |
| `GET` | `/api/v1/state` | 是 | `resolveClawtiScope -> ClawtiEngine.getDebugStateSnapshot` or `forward(debugApp,/debug/state)` |
| `GET` | `/api/v1/schema` | 否 | `apiV1Routes -> buildSchema(engine.config)` |
| `GET` | `/api/v1/config` | 否 | `loadConfigOverrides(ops scope)` |
| `POST` | `/api/v1/config` | 否 | `saveConfigOverrides -> apply runtime overrides` |
| `GET` | `/api/v1/metrics` | 是 | `ClawtiEngine.listMetrics` or `forward(debugApp,/debug/metrics)` |

### 5.2 Cards / Presets / Worldbooks / Models

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/cards` | 否 | `forward(cardsApp,/admin/cards)` |
| `POST` | `/api/v1/cards/upload` | 否 | `forward(cardsApp,/admin/cards/upload)` |
| `GET` | `/api/v1/cards/:id` | 否 | `forward(cardsApp,/admin/cards/:id)` |
| `POST` | `/api/v1/cards/:id/activate` | 否 | `forward(cardsApp,/admin/cards/:id/activate)` |
| `GET` | `/api/v1/presets` | 否 | `forward(presetsApp,/admin/presets)` |
| `POST` | `/api/v1/presets/upload` | 否 | `forward(presetsApp,/admin/presets/upload)` |
| `GET` | `/api/v1/presets/:id` | 否 | `forward(presetsApp,/admin/presets/:id)` |
| `POST` | `/api/v1/presets/:id/activate` | 否 | `forward(presetsApp,/admin/presets/:id/activate)` |
| `POST` | `/api/v1/presets/:id/enable` | 否 | `forward(presetsApp,/admin/presets/:id/enable)` |
| `POST` | `/api/v1/presets/:id/disable` | 否 | `forward(presetsApp,/admin/presets/:id/disable)` |
| `GET` | `/api/v1/worldbooks` | 否 | `forward(worldbooksApp,/admin/worldbooks)` |
| `POST` | `/api/v1/worldbooks/upload` | 否 | `forward(worldbooksApp,/admin/worldbooks/upload)` |
| `GET` | `/api/v1/worldbooks/:id` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id)` |
| `POST` | `/api/v1/worldbooks/:id/activate` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id/activate)` |
| `POST` | `/api/v1/worldbooks/:id/enable` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id/enable)` |
| `POST` | `/api/v1/worldbooks/:id/disable` | 否 | `forward(worldbooksApp,/admin/worldbooks/:id/disable)` |
| `GET` | `/api/v1/models` | 否 | `loadModelRegistry(ops scope)` |
| `POST` | `/api/v1/models/parse` | 否 | `forward(modelsApp,/models/parse)` |
| `POST` | `/api/v1/models/probe` | 否 | `forward(modelsApp,/models/probe)` |
| `POST` | `/api/v1/models` | 否 | `save model registry entry` |
| `PUT` | `/api/v1/models/active` | 否 | `set active model in registry` |
| `DELETE` | `/api/v1/models/:id` | 否 | `delete model registry entry` |

### 5.3 Chat / Session / Public Profile

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/chat/sessions` | 是 | `ClawtiEngine.listChatSessions` or Alan fallback |
| `GET` | `/api/v1/chat/history` | 是 | `ClawtiEngine.getChatHistory` or Alan fallback |
| `POST` | `/api/v1/chat/messages` | 是 | `resolveClawtiScope -> ClawtiEngine.run` or `AlanEngine.inbox.submit` |
| `POST` | `/api/v1/chat/messages/stream` | 是 | `resolveClawtiScope -> ClawtiEngine.run(hooks)` or Alan SSE |
| `GET` | `/api/v1/public-profile` | 是 | `ClawtiEngine.getPublicProfile` or Alan fallback |
| `GET` | `/api/v1/plaza/read` | 是 | `ClawtiEngine.getPlazaReadModel` or Alan fallback |

### 5.4 Proactive

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/proactive/messages` | 是 | `ClawtiEngine.listProactiveMessages` or `forward(proactiveApp,/proactive/messages)` |
| `GET` | `/api/v1/proactive/status` | 是 | `ClawtiEngine.getProactiveStatus` or `forward(proactiveApp,/proactive/status)` |
| `POST` | `/api/v1/proactive/messages/:id/read` | 是 | `ClawtiEngine.markProactiveMessageRead` or proactive fallback |
| `POST` | `/api/v1/proactive/messages/:id/mute` | 是 | `ClawtiEngine.muteProactiveMessage` or proactive fallback |
| `POST` | `/api/v1/proactive/messages` | 是 | `ClawtiEngine.enqueueProactiveMessage` or proactive fallback |
| `GET` | `/api/v1/proactive/policy` | 是 | `ClawtiEngine.getProactivePolicyInfo` or `forward(adminApp,/admin/proactive/policy)` |
| `POST` | `/api/v1/proactive/policy` | 是 | `ClawtiEngine.updateProactivePolicy` or admin fallback |
| `POST` | `/api/v1/proactive/policy/reset` | 是 | `ClawtiEngine.resetProactivePolicy` or admin fallback |
| `GET` | `/api/v1/proactive/policy/templates` | 是 | `ClawtiEngine.listProactivePolicyTemplates` or admin fallback |
| `POST` | `/api/v1/proactive/policy/templates/:id/apply` | 是 | `ClawtiEngine.applyProactivePolicyTemplate` or admin fallback |
| `GET` | `/api/v1/proactive/policy/audit` | 是 | `ClawtiEngine.getProactivePolicyAudit` or admin fallback |
| `POST` | `/api/v1/proactive/evaluate` | 是 | `ClawtiEngine.evaluateProactiveNow` or admin fallback |
| `GET` | `/api/v1/proactive/evaluate` | 是 | `ClawtiEngine.evaluateProactiveNow` or admin fallback |

### 5.5 Goals

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/goals/state` | 是 | `ClawtiEngine.getGoalState` or `forward(adminApp,/admin/goals/state)` |
| `GET` | `/api/v1/goals/audit` | 是 | `ClawtiEngine.getGoalAudit` or admin fallback |
| `POST` | `/api/v1/goals/mission` | 是 | `ClawtiEngine.setMissionGoals` or admin fallback |
| `POST` | `/api/v1/goals/mission/clear` | 是 | `ClawtiEngine.clearMissionGoals` or admin fallback |
| `POST` | `/api/v1/goals/mission/swap` | 是 | `ClawtiEngine.swapMissionGoals` or admin fallback |
| `GET` | `/api/v1/goals/config` | 是 | `ClawtiEngine.getGoalConfig` or admin fallback |
| `POST` | `/api/v1/goals/config` | 是 | `ClawtiEngine.saveGoalConfig` or admin fallback |
| `POST` | `/api/v1/goals/config/validate` | 是 | `ClawtiEngine.validateGoalConfig` or admin fallback |

### 5.6 Testing / Memory / Admin

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/testing/reply-mode` | 是 | `ClawtiEngine.getReplyTestMode` or admin fallback |
| `POST` | `/api/v1/testing/reply-mode` | 是 | `ClawtiEngine.setReplyTestMode` or admin fallback |
| `GET` | `/api/v1/memory/commitments` | 是 | `ClawtiEngine.listCommitments` or admin fallback |
| `GET` | `/api/v1/memory/snapshot` | 是 | `ClawtiEngine.getStructuredMemorySnapshot` or admin fallback |
| `GET` | `/api/v1/memory/persist-stats` | 是 | `ClawtiEngine.getStructuredMemoryPersistStats` or admin fallback |
| `POST` | `/api/v1/memory/persist-stats/reset` | 是 | `ClawtiEngine.resetStructuredMemoryPersistStats` or admin fallback |
| `POST` | `/api/v1/memory/commitments/:id/status` | 是 | `ClawtiEngine.setCommitmentStatus` or admin fallback |
| `GET` | `/api/v1/admin/memory-extraction` | 否 | `forward(adminApp,/admin/memory-extraction)` |
| `POST` | `/api/v1/admin/memory-extraction/reload` | 否 | `forward(adminApp,/admin/memory-extraction/reload)` |

### 5.7 Debug

| Method | Path | PG scope | 调用链 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/debug/simulate` | 是 | `ClawtiEngine.run` or `forward(debugApp,/debug/simulate)` |
| `POST` | `/api/v1/debug/behavior/public-life/simulate` | 是 | `ClawtiEngine.runBehaviorPublicLifeBridge` or Alan fallback |
| `GET` | `/api/v1/debug/control-plane/runtime` | 是 | `ClawtiEngine.getBehaviorRuntimeControlPlaneDebug` or Alan fallback |
| `GET` | `/api/v1/debug/control-plane/public-profile` | 是 | `ClawtiEngine.getPublicProfileControlPlaneDebug` or Alan fallback |
| `GET` | `/api/v1/debug/control-plane/compare` | 是 | `ClawtiEngine.compareControlPlaneParity` or Alan fallback |
| `GET` | `/api/v1/debug/traces` | 是 | `ClawtiEngine.listTraces` or debug fallback |
| `GET` | `/api/v1/debug/traces/:id` | 是 | `ClawtiEngine.getTraceDetail` or debug fallback |
| `POST` | `/api/v1/debug/wi/explain` | 否 | `forward(debugApp,/debug/wi/explain)` |
| `GET` | `/api/v1/debug/faults` | 是 | `ClawtiEngine.getFaultInjectionState` or debug fallback |
| `POST` | `/api/v1/debug/faults` | 是 | `ClawtiEngine.setFaultInjectionState` or debug fallback |
| `GET` | `/api/v1/debug/faults/presets` | 是 | `ClawtiEngine.listFaultInjectionPresets` or debug fallback |
| `POST` | `/api/v1/debug/faults/presets/:id` | 是 | `ClawtiEngine.applyFaultInjectionPreset` or debug fallback |
| `GET` | `/api/v1/debug/export` | 是 | `ClawtiEngine debug export bundle` or debug fallback |
| `GET` | `/api/v1/custom-emotions` | 否 | `forward(adminApp,/admin/custom-emotions)` |
| `POST` | `/api/v1/custom-emotions` | 否 | `forward(adminApp,/admin/custom-emotions)` |

## 6. 请求示例

### 6.1 `soulvai2` 主聊天

```bash
curl --request POST \
  --url "http://127.0.0.1:7088/soulvai2/chat" \
  --header "x-service-key: ${CLAWTI_SERVICE_KEY}" \
  --header "Content-Type: application/json" \
  --data '{
    "message": "你好",
    "character_id": "agent-uuid",
    "user_id": "user-uuid"
  }'
```

### 6.2 `api/v1` PG-scope chat

```bash
curl --request POST \
  --url "http://127.0.0.1:7088/api/v1/chat/messages" \
  --header "x-service-key: ${ALAN_SERVICE_KEY}" \
  --header "Content-Type: application/json" \
  --data '{
    "message": "你好",
    "product": "soulvai2",
    "character_id": "agent-uuid",
    "user_id": "user-uuid"
  }'
```

### 6.3 debug export

```bash
curl \
  --header "x-service-key: ${ALAN_SERVICE_KEY}" \
  "http://127.0.0.1:7088/api/v1/debug/export?product=soulvai2&character_id=agent-uuid&user_id=user-uuid"
```

PG scope 下，`data.goals` 现在来自 `clawti_goal_runtime`，不再回退成旧的 Alan goals 语义。

## 7. 历史文档处理结论

旧的 interface spec / examples / openapi 草稿不再独立保留。  
原因不是信息没用，而是它们在当前代码里已经被一份更小、更新频率更高的 API 参考文档替代。
