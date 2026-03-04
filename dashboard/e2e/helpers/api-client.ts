import { expect, type APIRequestContext, type Page } from '@playwright/test';

type GetOptions = Parameters<APIRequestContext['get']>[1];
type PostOptions = Parameters<APIRequestContext['post']>[1];
type DeleteOptions = Parameters<APIRequestContext['delete']>[1];

type PageLike = Pick<Page, 'request'>;

function assertOk(
  ok: boolean,
  method: string,
  path: string,
  status: number,
): void {
  expect(
    ok,
    `${method} ${path} failed with status ${status}`,
  ).toBeTruthy();
}

export function createContextBoundApi(page: PageLike) {
  const request = page.request;

  const get = async (path: string, options?: GetOptions) => {
    return request.get(path, options);
  };

  const post = async (path: string, options?: PostOptions) => {
    return request.post(path, options);
  };

  const del = async (path: string, options?: DeleteOptions) => {
    return request.delete(path, options);
  };

  const getJson = async <T>(path: string, options?: GetOptions): Promise<T> => {
    const res = await get(path, options);
    assertOk(res.ok(), 'GET', path, res.status());
    return (await res.json()) as T;
  };

  const getJsonIfOk = async <T>(
    path: string,
    options?: GetOptions,
  ): Promise<T | null> => {
    const res = await get(path, options);
    if (!res.ok()) {
      return null;
    }
    return (await res.json()) as T;
  };

  const postJson = async <T>(path: string, options?: PostOptions): Promise<T> => {
    const res = await post(path, options);
    assertOk(res.ok(), 'POST', path, res.status());
    return (await res.json()) as T;
  };

  const postOk = async (path: string, options?: PostOptions) => {
    const res = await post(path, options);
    assertOk(res.ok(), 'POST', path, res.status());
    return res;
  };

  const deleteOk = async (path: string, options?: DeleteOptions) => {
    const res = await del(path, options);
    assertOk(res.ok(), 'DELETE', path, res.status());
    return res;
  };

  return {
    get,
    getJson,
    getJsonIfOk,
    post,
    postJson,
    postOk,
    del,
    deleteOk,
  };
}
