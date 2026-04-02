import type { CustomEmotionDefinition } from '../../types/index.js';

export const DEFAULT_GENERATED_CUSTOM_EMOTIONS: Record<string, CustomEmotionDefinition> = {
  jealousy: {
    range: [0, 1],
    baseline: 0.2,
    projection: {
      anger: 0.5,
      anxiety: 0.3,
      longing: 0.2,
      trust: -0.2,
    },
    max_step: 0.08,
    type: 'affect',
  },
};
