import type {
  CustomEmotionDefinition,
  CustomEmotionState,
  EmotionDimension,
  MemoryPools,
} from '../types/index.js';
import type { TriggerType } from '../types/actions.js';

const CORE_DIMS: EmotionDimension[] = [
  'joy',
  'sadness',
  'anger',
  'anxiety',
  'longing',
  'trust',
];

const DEFAULT_MAX_ENTRIES = 12;
const DEFAULT_MAX_STEP = 0.08;
const DEFAULT_HALF_LIFE: Record<'affect' | 'preference' | 'motif', number> = {
  affect: 4,
  preference: 8,
  motif: 16,
};
const MAX_ABS_PROJECTION_WEIGHT = 0.6;
const MAX_SUM_PROJECTION_WEIGHT = 1.2;

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

function asFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function scaleProjectionWeights(
  projection: Partial<Record<EmotionDimension, number>>,
): Partial<Record<EmotionDimension, number>> {
  let sumAbs = 0;
  const bounded: Partial<Record<EmotionDimension, number>> = {};
  for (const dim of CORE_DIMS) {
    const v = projection[dim];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const clipped = clamp(
      -MAX_ABS_PROJECTION_WEIGHT,
      MAX_ABS_PROJECTION_WEIGHT,
      v,
    );
    bounded[dim] = clipped;
    sumAbs += Math.abs(clipped);
  }
  if (sumAbs <= MAX_SUM_PROJECTION_WEIGHT || sumAbs === 0) return bounded;

  const scale = MAX_SUM_PROJECTION_WEIGHT / sumAbs;
  const scaled: Partial<Record<EmotionDimension, number>> = {};
  for (const dim of CORE_DIMS) {
    const v = bounded[dim];
    if (typeof v !== 'number') continue;
    scaled[dim] = v * scale;
  }
  return scaled;
}

function inferType(name: string): 'affect' | 'preference' | 'motif' {
  const lowered = name.toLowerCase();
  if (lowered.includes('mood') || lowered.includes('emotion')) return 'affect';
  if (lowered.includes('motif') || lowered.includes('theme')) return 'motif';
  return 'preference';
}

function normalizeDefinitions(input: unknown): {
  definitions: Record<string, CustomEmotionDefinition>;
  diagnostics: string[];
} {
  if (!input || typeof input !== 'object') {
    return { definitions: {}, diagnostics: [] };
  }

  const diagnostics: string[] = [];
  const raw = input as Record<string, unknown>;
  const entries = Object.entries(raw).slice(0, DEFAULT_MAX_ENTRIES);
  const normalized: Record<string, CustomEmotionDefinition> = {};

  for (const [name, value] of entries) {
    if (!value || typeof value !== 'object') {
      diagnostics.push(`custom_emotion "${name}" ignored: not an object`);
      continue;
    }
    const obj = value as Record<string, unknown>;
    const rangeRaw = Array.isArray(obj.range) ? obj.range : null;
    const min = rangeRaw ? asFinite(rangeRaw[0]) : null;
    const max = rangeRaw ? asFinite(rangeRaw[1]) : null;
    const baselineRaw = asFinite(obj.baseline);
    if (min === null || max === null || baselineRaw === null || min >= max) {
      diagnostics.push(`custom_emotion "${name}" ignored: invalid range/baseline`);
      continue;
    }

    const explicitType = obj.type;
    const type = explicitType === 'affect'
      || explicitType === 'preference'
      || explicitType === 'motif'
      ? explicitType
      : inferType(name);

    const projection: Partial<Record<EmotionDimension, number>> = {};
    if (obj.projection && typeof obj.projection === 'object') {
      const rawProjection = obj.projection as Record<string, unknown>;
      for (const dim of CORE_DIMS) {
        const v = asFinite(rawProjection[dim]);
        if (v !== null) projection[dim] = v;
      }
    }

    const unknownFields = Object.keys(obj).filter(
      (k) => !['range', 'baseline', 'type', 'projection', 'half_life_hours', 'max_step'].includes(k),
    );
    if (unknownFields.length > 0) {
      diagnostics.push(
        `custom_emotion "${name}" ignored unknown fields: ${unknownFields.join(', ')}`,
      );
    }

    normalized[name] = {
      range: [min, max],
      baseline: clamp(min, max, baselineRaw),
      type,
      projection: scaleProjectionWeights(projection),
      half_life_hours: asFinite(obj.half_life_hours) ?? undefined,
      max_step: asFinite(obj.max_step) ?? undefined,
    };
  }

  return { definitions: normalized, diagnostics };
}

function localRuleDelta(
  name: string,
  eventContent: string,
  trigger: TriggerType,
): number {
  if (
    trigger !== 'user_message'
    && trigger !== 'direct_message'
    && trigger !== 'social_notification'
  ) {
    return 0;
  }
  const text = eventContent.toLowerCase();
  if (!text) return 0;
  const normalizedName = name.toLowerCase();
  const compactName = normalizedName.replace(/_/g, ' ');

  let delta = 0;
  if (text.includes(normalizedName) || text.includes(compactName)) {
    delta += 0.04;
  }
  if (/like|love|ador|喜欢|爱|好感|亲近/.test(text) && /affinity|bond|attach/.test(normalizedName)) {
    delta += 0.03;
  }
  if (/stress|tired|anxious|pressure|烦|累|压力|焦虑/.test(text) && /stress|pressure|anxiety/.test(normalizedName)) {
    delta += 0.03;
  }
  return delta;
}

export interface EvolveCustomEmotionsInput {
  definitions?: unknown;
  previousValues?: CustomEmotionState;
  elapsedHours: number;
  eventContent: string;
  trigger: TriggerType;
  s1CustomDeltas?: Record<string, number>;
  maxEntries?: number;
}

export interface EvolveCustomEmotionsResult {
  values: CustomEmotionState;
  projectedCoreDeltas: Partial<Record<EmotionDimension, number>>;
  diagnostics: string[];
}

export function evolveCustomEmotions(
  input: EvolveCustomEmotionsInput,
): EvolveCustomEmotionsResult {
  const { definitions, diagnostics } = normalizeDefinitions(input.definitions);
  const previous = input.previousValues ?? {};
  const s1Deltas = input.s1CustomDeltas ?? {};
  const maxEntries = Math.max(1, input.maxEntries ?? DEFAULT_MAX_ENTRIES);

  const projectedCoreDeltas: Partial<Record<EmotionDimension, number>> = {};
  for (const dim of CORE_DIMS) projectedCoreDeltas[dim] = 0;

  const values: CustomEmotionState = {};
  const names = Object.keys(definitions).slice(0, maxEntries);
  for (const name of names) {
    const def = definitions[name];
    const [min, max] = def.range;
    const old = clamp(min, max, previous[name] ?? def.baseline);
    const halfLife = def.half_life_hours
      ?? DEFAULT_HALF_LIFE[def.type ?? inferType(name)];
    const decayed = def.baseline + (old - def.baseline) * Math.exp(-input.elapsedHours / halfLife);
    const rawDelta = (s1Deltas[name] ?? 0) + localRuleDelta(name, input.eventContent, input.trigger);
    const maxStep = Math.max(0.005, def.max_step ?? DEFAULT_MAX_STEP);
    const boundedDelta = clamp(-maxStep, maxStep, rawDelta);
    const next = clamp(min, max, decayed + boundedDelta);
    values[name] = next;

    const change = next - old;
    const projection = def.projection ?? {};
    for (const dim of CORE_DIMS) {
      const weight = projection[dim];
      if (typeof weight !== 'number' || !Number.isFinite(weight)) continue;
      const current = projectedCoreDeltas[dim] ?? 0;
      projectedCoreDeltas[dim] = clamp(-0.3, 0.3, current + change * weight);
    }
  }

  return { values, projectedCoreDeltas, diagnostics };
}

export function mergeEmotionDeltas(
  base: Partial<Record<EmotionDimension, number>>,
  projected: Partial<Record<EmotionDimension, number>>,
): Partial<Record<EmotionDimension, number>> {
  const merged: Partial<Record<EmotionDimension, number>> = { ...base };
  for (const dim of CORE_DIMS) {
    const baseDelta = merged[dim] ?? 0;
    const projectedDelta = projected[dim] ?? 0;
    merged[dim] = baseDelta + projectedDelta;
  }
  return merged;
}

export function makeDefaultMemoryPools(): MemoryPools {
  return { attachment_pool: 0, stress_pool: 0 };
}

export function evolveMemoryPools(params: {
  previous?: MemoryPools;
  elapsedHours: number;
  decision: 'reply' | 'hesitate' | 'suppress';
  trigger: TriggerType;
}): MemoryPools {
  const prev = params.previous ?? makeDefaultMemoryPools();
  const attachmentDecay = Math.exp(-params.elapsedHours / 72);
  const stressDecay = Math.exp(-params.elapsedHours / 48);

  let attachment = prev.attachment_pool * attachmentDecay;
  let stress = prev.stress_pool * stressDecay;

  if (params.decision === 'reply') {
    if (params.trigger === 'user_message' || params.trigger === 'direct_message') {
      attachment += 0.08;
    } else {
      attachment += 0.03;
    }
    stress -= 0.05;
  } else if (params.decision === 'hesitate') {
    attachment -= 0.01;
    stress += 0.04;
  } else {
    attachment -= 0.02;
    stress += 0.08;
    if (params.trigger === 'user_message' || params.trigger === 'direct_message') {
      stress += 0.03;
    }
  }

  return {
    attachment_pool: clamp(0, 1, attachment),
    stress_pool: clamp(0, 1, stress),
  };
}
