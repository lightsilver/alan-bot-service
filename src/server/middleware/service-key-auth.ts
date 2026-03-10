import { timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function serviceKeyAuth(input?: {
  allowPaths?: string[];
  envNames?: string[];
}): MiddlewareHandler {
  const allowPaths = new Set(input?.allowPaths ?? []);
  const envNames = input?.envNames ?? ['ALAN_SERVICE_KEY'];

  return async (c, next) => {
    if (allowPaths.has(c.req.path)) {
      await next();
      return;
    }

    const configuredKey = envNames
      .map((envName) => process.env[envName]?.trim())
      .find((value) => value && value.length > 0);

    if (!configuredKey) {
      return c.json(
        { error: `${envNames.join(' or ')} not configured` },
        500,
      );
    }

    const provided = extractProvidedKey(c.req.header('x-service-key'), c.req.header('authorization'));
    if (!provided || !safeCompare(provided, configuredKey)) {
      c.header('WWW-Authenticate', 'Basic realm="Alan Console"');
      return c.json({ error: 'Unauthorized' }, 401);
    }

    await next();
  };
}

export function extractProvidedKey(
  serviceKeyHeader: string | undefined,
  authorizationHeader: string | undefined,
): string {
  const direct = serviceKeyHeader?.trim();
  if (direct) return direct;

  const auth = authorizationHeader?.trim();
  if (!auth) return '';

  if (auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }

  if (!auth.startsWith('Basic ')) {
    return '';
  }

  const encoded = auth.slice('Basic '.length).trim();
  try {
    const decoded = Buffer.from(encoded, 'base64').toString('utf-8');
    const separator = decoded.indexOf(':');
    if (separator === -1) {
      return decoded.trim();
    }
    return decoded.slice(separator + 1).trim();
  } catch {
    return '';
  }
}
