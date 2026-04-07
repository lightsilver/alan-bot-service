export type ProviderName = 'anthropic' | 'openai';
export type ProviderApiFormat = 'anthropic' | 'openai';
export type ProviderAccessType = 'api_key';
export type ProviderUsageShape = 'anthropic' | 'openai';

export interface ProviderCatalogEntry {
  provider: ProviderName;
  apiFormat: ProviderApiFormat;
  accessType: ProviderAccessType;
  usageShape: ProviderUsageShape;
  modelListPath: string;
  chatPath: string;
  authHeader: 'x-api-key' | 'authorization';
}

export const PROVIDER_CATALOG: Record<ProviderName, ProviderCatalogEntry> = {
  anthropic: {
    provider: 'anthropic',
    apiFormat: 'anthropic',
    accessType: 'api_key',
    usageShape: 'anthropic',
    modelListPath: '/v1/models',
    chatPath: '/v1/messages',
    authHeader: 'x-api-key',
  },
  openai: {
    provider: 'openai',
    apiFormat: 'openai',
    accessType: 'api_key',
    usageShape: 'openai',
    modelListPath: '/v1/models',
    chatPath: '/v1/chat/completions',
    authHeader: 'authorization',
  },
};

export function getProviderCatalogEntry(provider: ProviderName): ProviderCatalogEntry {
  return PROVIDER_CATALOG[provider];
}

export function inferProviderFromApiFormat(
  apiFormat: ProviderApiFormat,
): ProviderCatalogEntry {
  return PROVIDER_CATALOG[apiFormat];
}
