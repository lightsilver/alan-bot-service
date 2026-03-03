/**
 * BehavioralEngine default values — ensures all fields are populated
 * even when the card provides no or partial behavioral_engine config.
 */

import type { BehavioralEngineConfig } from './types.js';

const DEFAULTS: Required<BehavioralEngineConfig> = {
  schema_version: '1.0',
  emotion_baseline: {
    joy: 0.5,
    sadness: 0.3,
    anger: 0.2,
    anxiety: 0.3,
    longing: 0.3,
    trust: 0.5,
  },
  sensitivity: {
    joy: 1.0,
    sadness: 1.0,
    anger: 1.0,
    anxiety: 1.0,
    longing: 1.0,
    trust: 1.0,
  },
  thresholds: {
    fire: 0.6,
    suppress_ceiling: 0.3,
  },
  emotion_templates: {},
  custom_emotions: {},
};

/**
 * Apply defaults to a partial BehavioralEngineConfig.
 * Undefined input returns a complete default config.
 */
export function applyDefaults(
  config?: Partial<BehavioralEngineConfig>,
): BehavioralEngineConfig {
  return {
    schema_version: config?.schema_version ?? DEFAULTS.schema_version,
    emotion_baseline: { ...DEFAULTS.emotion_baseline, ...config?.emotion_baseline },
    sensitivity: { ...DEFAULTS.sensitivity, ...config?.sensitivity },
    thresholds: { ...DEFAULTS.thresholds, ...config?.thresholds },
    emotion_templates: { ...DEFAULTS.emotion_templates, ...config?.emotion_templates },
    custom_emotions: { ...DEFAULTS.custom_emotions, ...config?.custom_emotions },
  };
}
