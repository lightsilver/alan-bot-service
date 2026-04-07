import { describe, expect, it } from 'vitest';

import {
  getProviderCatalogEntry,
  inferProviderFromApiFormat,
  PROVIDER_CATALOG,
} from '../provider-catalog.js';
import { splitRuntimeConfig } from '../runtime-config.js';
import { createTestAlanConfig } from '../../testkit/engine-factory.js';

describe('provider catalog', () => {
  it('exposes stable built-in provider entries', () => {
    expect(Object.keys(PROVIDER_CATALOG).sort()).toEqual(['anthropic', 'openai']);
    expect(getProviderCatalogEntry('anthropic')).toMatchObject({
      provider: 'anthropic',
      apiFormat: 'anthropic',
      usageShape: 'anthropic',
      chatPath: '/v1/messages',
    });
    expect(getProviderCatalogEntry('openai')).toMatchObject({
      provider: 'openai',
      apiFormat: 'openai',
      usageShape: 'openai',
      chatPath: '/v1/chat/completions',
    });
  });

  it('infers provider entries from api format', () => {
    expect(inferProviderFromApiFormat('anthropic')).toBe(PROVIDER_CATALOG.anthropic);
    expect(inferProviderFromApiFormat('openai')).toBe(PROVIDER_CATALOG.openai);
  });

  it('splits runtime config into env-authoritative model endpoints and non-model runtime config', () => {
    const config = createTestAlanConfig('/tmp/provider-catalog-test', {
      system1_api_format: 'anthropic',
      system2_api_format: 'openai',
      import_llm_api_format: 'openai',
      parse_llm_base_url: 'https://example.com/openai-compatible',
      parse_llm_model: 'parse-model',
      parse_llm_api_key: 'parse-key',
      explicit_segment_contract: false,
      full_path_behavior_context_view: true,
    });

    const runtime = splitRuntimeConfig(config);

    expect(runtime.modelEndpoints.system1).toMatchObject({
      role: 'system1',
      provider: 'anthropic',
      apiFormat: 'anthropic',
    });
    expect(runtime.modelEndpoints.system2).toMatchObject({
      role: 'system2',
      provider: 'openai',
      apiFormat: 'openai',
    });
    expect(runtime.modelEndpoints.import_llm).toMatchObject({
      role: 'import_llm',
      provider: 'openai',
      apiFormat: 'openai',
    });
    expect(runtime.modelEndpoints.parse_llm).toMatchObject({
      role: 'parse_llm',
      provider: 'openai',
      model: 'parse-model',
    });
    expect(runtime.nonModel).toMatchObject({
      workspacePath: '/tmp/provider-catalog-test',
      explicitSegmentContract: false,
      fullPathBehaviorContextView: true,
    });
  });
});
