import type { Hono } from 'hono';

export function withTenantHeader(
  tenantId: string,
  init: RequestInit = {},
): RequestInit {
  const headers = new Headers(init.headers);
  headers.set('x-alan-tenant-id', tenantId);
  return {
    ...init,
    headers,
  };
}

export function tenantRequest(
  app: Hono,
  url: string,
  tenantId: string,
  init: RequestInit = {},
): Promise<Response> {
  return Promise.resolve(app.request(url, withTenantHeader(tenantId, init)));
}
