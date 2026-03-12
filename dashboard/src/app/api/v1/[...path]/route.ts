import type { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const API_BASE =
  process.env.ALAN_API_BASE_URL ?? 'http://127.0.0.1:7088';
const API_SERVICE_KEY =
  process.env.ALAN_API_SERVICE_KEY
  ?? process.env.ALAN_SERVICE_KEY
  ?? process.env.CLAWTI_SERVICE_KEY
  ?? process.env.SOULVAI_SERVICE_KEY
  ?? '';

type RouteContext = {
  params: Promise<{
    path?: string[];
  }>;
};

function firstHeaderValue(raw: string | null): string | null {
  if (!raw) return null;
  const first = raw.split(',')[0]?.trim();
  return first || null;
}

function resolveTenantFromRequest(req: NextRequest): string {
  const explicitTenant = firstHeaderValue(req.headers.get('x-alan-tenant-id'));
  if (explicitTenant) return explicitTenant;

  const explicitClient = firstHeaderValue(req.headers.get('x-alan-client-id'));
  if (explicitClient) return `client:${explicitClient}`;

  const ip =
    firstHeaderValue(req.headers.get('x-forwarded-for'))
    ?? firstHeaderValue(req.headers.get('x-real-ip'))
    ?? firstHeaderValue(req.headers.get('cf-connecting-ip'))
    ?? 'local';
  return `ip:${ip}`;
}

async function proxy(req: NextRequest, ctx: RouteContext): Promise<Response> {
  const { path = [] } = await ctx.params;
  const target = new URL(`/api/v1/${path.join('/')}`, API_BASE);
  target.search = req.nextUrl.search;

  const headers = new Headers(req.headers);
  headers.delete('host');
  headers.delete('connection');
  headers.delete('content-length');
  headers.set('x-alan-tenant-id', resolveTenantFromRequest(req));
  if (API_SERVICE_KEY) {
    headers.set('x-service-key', API_SERVICE_KEY);
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const body = hasBody ? await req.arrayBuffer() : undefined;

  try {
    const upstream = await fetch(target, {
      method,
      headers,
      body,
      redirect: 'manual',
      // Keep large/slow model calls alive in debug mode.
      cache: 'no-store',
    });

    const resHeaders = new Headers(upstream.headers);
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: resHeaders,
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: {
          code: 'UPSTREAM_UNREACHABLE',
          message:
            err instanceof Error ? err.message : 'Failed to reach Alan API',
        },
      },
      { status: 502 },
    );
  }
}

export async function GET(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}

export async function PUT(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}

export async function OPTIONS(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}

export async function HEAD(req: NextRequest, ctx: RouteContext) {
  return proxy(req, ctx);
}
