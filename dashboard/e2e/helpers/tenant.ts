import { expect, type Page } from '@playwright/test';

import { createContextBoundApi } from './api-client';

interface ProactiveMessage {
  id: string;
  content: string;
}

interface ProactiveListPayload {
  ok?: boolean;
  data?: {
    messages?: ProactiveMessage[];
  };
}

function tenantHeaders(tenantId: string): Record<string, string> {
  return {
    'x-alan-tenant-id': tenantId,
  };
}

export async function enqueueProactiveForTenant(
  page: Page,
  tenantId: string,
  content: string,
): Promise<void> {
  const api = createContextBoundApi(page);
  await api.postOk('/api/v1/proactive/messages', {
    headers: tenantHeaders(tenantId),
    data: {
      characterId: `char-${tenantId}`,
      content,
    },
  });
}

export async function listProactiveForTenant(
  page: Page,
  tenantId: string,
): Promise<ProactiveMessage[]> {
  const api = createContextBoundApi(page);
  const payload = await api.getJson<ProactiveListPayload>('/api/v1/proactive/messages', {
    headers: tenantHeaders(tenantId),
  });
  return Array.isArray(payload.data?.messages) ? payload.data.messages : [];
}

export async function expectTenantHasMessage(
  page: Page,
  tenantId: string,
  content: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const messages = await listProactiveForTenant(page, tenantId);
      return messages.some((item) => item.content === content);
    })
    .toBe(true);
}

export async function expectTenantMissingMessage(
  page: Page,
  tenantId: string,
  content: string,
): Promise<void> {
  const messages = await listProactiveForTenant(page, tenantId);
  expect(messages.some((item) => item.content === content)).toBe(false);
}
