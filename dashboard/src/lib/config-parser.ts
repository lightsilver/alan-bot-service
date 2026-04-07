/**
 * Smart config parser — extracts base URL and API key from pasted text.
 * Handles export statements, env files, JSON configs, bare URLs, etc.
 */

export interface ParsedConfig {
  baseUrl: string | null;
  apiKey: string | null;
  apiFormat: 'anthropic' | 'openai' | null;
  provider: 'anthropic' | 'openai' | null;
}

export function parseConfig(text: string): ParsedConfig {
  let baseUrl: string | null = null;
  let apiKey: string | null = null;
  let apiFormat: 'anthropic' | 'openai' | null = null;

  // Try extracting URL
  // Match common env var patterns first
  const urlEnvMatch = text.match(/(?:BASE_URL|BASEURL|API_URL|ENDPOINT|base_url|baseUrl|url)\s*[=:"']+\s*["']?(https?:\/\/[^\s"'`]+)/i);
  if (urlEnvMatch) {
    baseUrl = urlEnvMatch[1].replace(/["'`;\s]+$/, '');
  }

  // Fallback: any HTTPS URL
  if (!baseUrl) {
    const urlMatch = text.match(/(https?:\/\/[^\s"'`<>]+)/);
    if (urlMatch) {
      baseUrl = urlMatch[1].replace(/["'`;\s]+$/, '');
    }
  }

  // Strip trailing path components that are clearly API paths (we want the base)
  if (baseUrl) {
    if (/\/v1\/messages(?:\/|$)?/i.test(baseUrl)) {
      apiFormat = 'anthropic';
    } else if (/\/v1\/chat\/completions(?:\/|$)?/i.test(baseUrl)) {
      apiFormat = 'openai';
    }
    baseUrl = baseUrl.replace(/\/v1\/(messages|chat|completions|models).*$/, '');
    baseUrl = baseUrl.replace(/\/+$/, '');
  }

  if (!apiFormat) {
    if (/anthropic-version/i.test(text) || /x-api-key/i.test(text)) {
      apiFormat = 'anthropic';
    } else if (/bearer\s+/i.test(text) || /chat\/completions/i.test(text)) {
      apiFormat = 'openai';
    }
  }

  // Try extracting API key
  // Pattern 1: env var assignment
  const keyEnvMatch = text.match(/(?:API_KEY|AUTH_TOKEN|TOKEN|APIKEY|api_key|apiKey|key)\s*[=:"']+\s*["']?([A-Za-z0-9_-]{10,})/i);
  if (keyEnvMatch) {
    apiKey = keyEnvMatch[1].replace(/["'`;\s]+$/, '');
  }

  // Pattern 2: sk-... or key-... token
  if (!apiKey) {
    const skMatch = text.match(/\b(sk-[A-Za-z0-9_-]{10,})/);
    if (skMatch) apiKey = skMatch[1];
  }

  // Pattern 3: Bearer token
  if (!apiKey) {
    const bearerMatch = text.match(/Bearer\s+([A-Za-z0-9_.-]{10,})/i);
    if (bearerMatch) apiKey = bearerMatch[1];
  }

  return {
    baseUrl,
    apiKey,
    apiFormat,
    provider: apiFormat,
  };
}
