type ResponseLocalePolicy = 'follow_user_locale' | 'flexible';

function normalizeLocale(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveLocaleLabel(locale: string): string {
  const normalized = locale.toLowerCase();
  if (normalized === 'zh') return 'Simplified Chinese';
  if (normalized === 'zh-tw') return 'Traditional Chinese';
  if (normalized === 'en') return 'English';
  if (normalized === 'ja') return 'Japanese';
  if (normalized === 'ko') return 'Korean';
  if (normalized === 'fr') return 'French';
  if (normalized === 'es') return 'Spanish';
  if (normalized === 'ar') return 'Arabic';
  if (normalized === 'ru') return 'Russian';
  return locale;
}

export function buildResponseLocaleDirective(
  metadata: Record<string, unknown> | undefined,
  runtimeLanguage: 'zh' | 'en' | 'ja'
): string | null {
  const localePolicy = metadata?.response_locale_policy as
    | ResponseLocalePolicy
    | undefined;
  const preferredOutputLocale =
    normalizeLocale(metadata?.preferred_output_locale) ?? runtimeLanguage;
  const explicitLanguageOverride = normalizeLocale(
    metadata?.explicit_language_override
  );
  const targetLocale = explicitLanguageOverride ?? preferredOutputLocale;
  const targetLabel = resolveLocaleLabel(targetLocale);

  if (explicitLanguageOverride) {
    return [
      `The user explicitly asked for ${targetLabel} in this turn.`,
      `Reply entirely in natural ${targetLabel} for this response.`,
    ].join(' ');
  }

  if (localePolicy === 'follow_user_locale') {
    return [
      `Reply entirely in natural ${targetLabel} by default.`,
      'Do not switch languages unless the user explicitly asks in the current turn.',
    ].join(' ');
  }

  return null;
}
