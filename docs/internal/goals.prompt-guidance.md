# Goal Prompt Guidance Templates

This document provides ready-to-use templates for `internal/goals.json`
to control proactive "motivation hints" in a safe and operable way.

Template file:
- `docs/internal/goals.prompt-guidance.template.json`

## What `prompt_guidance` Does

`prompt_guidance` is a per-goal writing hint that is injected into proactive
goal context and then passed into the S2 system prompt.

Supported forms:

1. String
```json
"prompt_guidance": "Keep trust first, keep upsell subtle."
```

2. Multi-language object
```json
"prompt_guidance": {
  "zh": "先建立被理解感，再轻触次要目标。",
  "en": "Make the user feel understood first, then keep secondary goals subtle.",
  "ja": "先に理解されている実感を作り、副目標は控えめに扱う。",
  "default": "Companionship-first, non-intrusive."
}
```

Language fallback order at runtime:
1. Current language key (`zh` or `en` or `ja`)
2. `default`
3. `en`

Length guard:
- Runtime trims and caps each hint at 280 chars.

## Recommended Profiles

The template includes four goal profiles:

1. `companion_delight`
- Purpose: maximize emotional understanding and companionship quality.

2. `gift_upsell_soft`
- Purpose: commercial secondary goal with low intrusion.
- Default completion rule: auto-disable secondary after purchase in 7 days.

3. `pet_safety_hint`
- Purpose: behavior safety nudges in pet-related scenarios.

4. `therapy_rehab_support`
- Purpose: rehab style gentle adherence support.
- Shipped as `enabled: false` by default.

## Fast Start

1. Copy template to workspace:
```bash
cp docs/internal/goals.prompt-guidance.template.json \
  <workspace>/internal/goals.json
```

2. Set mission goals for one user:
```bash
curl -X POST http://127.0.0.1:7088/api/v1/goals/mission \
  -H 'Content-Type: application/json' \
  -H 'x-alan-client-id: user-001' \
  -d '{
    "primary_goal_id": "companion_delight",
    "secondary_goal_id": "gift_upsell_soft"
  }'
```

3. Clear mission and return to baseline:
```bash
curl -X POST http://127.0.0.1:7088/api/v1/goals/mission/clear \
  -H 'Content-Type: application/json' \
  -H 'x-alan-client-id: user-001' \
  -d '{}'
```

## Operational Notes

- Primary goal remains dominant; secondary goal must stay subtle.
- Keep commercial hints short, concrete, and optional.
- Prefer switching/closing secondary goals when completion confidence reaches
  threshold (default 0.7).
- For users who recently purchased, default strategy is to disable commercial
  secondary and keep companionship-first baseline.
