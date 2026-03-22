export function useMaxCompletionTokens(model: string): boolean {
  return /^(gpt-5|gpt-4\.5|gpt-4o|o[1-9])/i.test(model.trim());
}

export function buildOpenAITokenParams(
  model: string,
  value: number
): Record<string, number> {
  return useMaxCompletionTokens(model)
    ? { max_completion_tokens: value }
    : { max_tokens: value };
}
