export interface JsonContractCase<TContext, TPayload = unknown> {
  name: string;
  request: (context: TContext) => Response | Promise<Response>;
  assert: (result: {
    context: TContext;
    response: Response;
    payload: TPayload;
  }) => void | Promise<void>;
}

export function createJsonContractRuns<TContext>(
  contextFactory: () => TContext | Promise<TContext>,
  cases: ReadonlyArray<JsonContractCase<TContext>>,
): Array<{ name: string; run: () => Promise<void> }> {
  return cases.map((testCase) => ({
    name: testCase.name,
    run: async () => {
      const context = await contextFactory();
      const response = await testCase.request(context);
      const payload = await response.json();
      await testCase.assert({
        context,
        response,
        payload,
      });
    },
  }));
}
