# Alan Engine Overview (ASCII)

更新时间: 2026-04-02

## Overview

```text
+----------------------------------------------------------------------------------+
|                                  Control Layer                                   |
|----------------------------------------------------------------------------------|
| Human / Product / Ops / Debug / Console                                          |
|                                                                                  |
|  - soulvai2 / clawti / soulvai product callers                                   |
|  - /api/v1/* control + debug + proactive APIs                                    |
|  - /console/* operator UI                                                        |
|  - control-plane bootstrap / debug parity                                        |
+-------------------------------------------+--------------------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                               Service Surface Layer                              |
|----------------------------------------------------------------------------------|
| Single HTTP app / single listener                                                |
|                                                                                  |
|  /soulvai2/*   /clawti/*   /soulvai/*   /v1/messages   /api/v1/*   /console/*   |
+-------------------------------------------+--------------------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                          Scope + Domain Policy Layer                             |
|----------------------------------------------------------------------------------|
| Resolve who/where/how this run should behave                                     |
|                                                                                  |
|  - tenant / workspace / character / user / session                               |
|  - domain_profile                                                                |
|  - creator consent / boundary policy                                             |
|  - response_locale                                                               |
|  - goal_context (mission / baseline / hints)                                     |
|                                                                                  |
| Canonical behavior tendency lives mainly here:                                   |
|  companion_safe | therapeutic_support | creator_adult                            |
+-------------------------------------------+--------------------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                          Product / Runtime Adapter Layer                         |
|----------------------------------------------------------------------------------|
| Translate HTTP/product request into kernel input                                 |
|                                                                                  |
|  - AlanEngine                                                                    |
|  - AlanBotEngine (current soulvai2 main adapter)                                 |
|  - SoulvaiEngine (legacy)                                                        |
|                                                                                  |
|  Inputs into runtime event:                                                      |
|  trigger, content, metadata, session_id, domain_profile, goal hints              |
+-------------------------------------------+--------------------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                             User Interaction Layer                               |
|----------------------------------------------------------------------------------|
| Two entry families                                                               |
|                                                                                  |
|  1. Passive / reactive                                                           |
|     user_message / direct_message / social_notification                          |
|                                                                                  |
|  2. Active / system initiated                                                    |
|     proactive_authorized / heartbeat / cron / fact_sync / system_event           |
|                                                                                  |
|  This is where "user talks to Alan" and "Alan initiates behavior" meet.          |
+-------------------------------------------+--------------------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                           Alan Behavior Kernel                                   |
|----------------------------------------------------------------------------------|
| Shared decision core                                                             |
|                                                                                  |
|  [Admission / Entry Guard]                                                       |
|      decide whether full / limited / reject / degrade                            |
|                                                                                  |
|  [State Hydration]                                                               |
|      runtime_state + emotion + relationship + goals + memory                     |
|                                                                                  |
|  [System 1 / Interpretation]                                                     |
|      classify event, infer meaning, propose behavior hints                       |
|                                                                                  |
|  [Planner]                                                                       |
|      choose act family / turn goal / await contract / delivery intent            |
|                                                                                  |
|  [Prompt Assembly]                                                               |
|      system prompt + SOUL + card_data + WI + memory + goals + domain constraints |
|                                                                                  |
|  [System 2 / Execution]                                                          |
|      generate reply stream                                                       |
|                                                                                  |
|  [Post-processing]                                                               |
|      guards, banned-word checks, segmentation, delivery mode                     |
+-------------------------------------------+--------------------------------------+
                                            |
                    +-----------------------+------------------------+
                    |                                                |
                    v                                                v
+--------------------------------------+          +--------------------------------------+
|         Reactive Reply Path          |          |      Proactive / Public-Life Path    |
|--------------------------------------|          |--------------------------------------|
|  - reply / hesitate / suppress       |          |  - proactive evaluation               |
|  - stream to caller                  |          |  - public-life bridge                 |
|  - delivery_mode / action list       |          |  - post_moment / notify / side effects|
+-------------------+------------------+          +------------------+-------------------+
                    |                                                |
                    +-----------------------+------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                           Persistence + Observability                            |
|----------------------------------------------------------------------------------|
|  - chat_history / sessions                                                       |
|  - runtime_state                                                                 |
|  - emotion_state                                                                 |
|  - structured memory                                                             |
|  - goals / proactive state                                                       |
|  - traces / metrics / faults                                                     |
|  - public_life / public_profile / plaza                                          |
+-------------------------------------------+--------------------------------------+
                                            |
                                            v
+----------------------------------------------------------------------------------+
|                               External Execution                                 |
|----------------------------------------------------------------------------------|
|  - System 1 provider                                                             |
|  - System 2 provider                                                             |
|  - embeddings / WI                                                               |
|  - optional tool orchestration (domain-gated)                                    |
+----------------------------------------------------------------------------------+
```

## One-Line Summary

```text
Control/API -> Scope+Domain -> Adapter -> Trigger/Event -> Behavior Kernel
-> Reply/Proactive Actions -> Persistence/Trace -> External Models/Tools
```
