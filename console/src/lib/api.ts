import { useAuthStore } from '../store/auth';

const BASE = '/api/v1';

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const nickname = useAuthStore.getState().nickname;
  const headers = new Headers(init?.headers);
  if (nickname) {
    headers.set('x-alan-tenant-id', nickname);
  }
  return fetch(`${BASE}${path}`, { ...init, headers });
}
