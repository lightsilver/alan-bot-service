import { describe, expect, it } from 'vitest';

import { buildResponseLocaleDirective } from '../response-locale-directive.js';

describe('buildResponseLocaleDirective', () => {
  it('adds a strict locale-follow instruction when the policy is enabled', () => {
    expect(
      buildResponseLocaleDirective(
        {
          response_locale_policy: 'follow_user_locale',
          preferred_output_locale: 'fr',
        },
        'en'
      )
    ).toContain('Reply entirely in natural French by default.');
  });

  it('prefers an explicit language override over the default locale', () => {
    expect(
      buildResponseLocaleDirective(
        {
          response_locale_policy: 'follow_user_locale',
          preferred_output_locale: 'zh',
          explicit_language_override: 'en',
        },
        'zh'
      )
    ).toContain('The user explicitly asked for English in this turn.');
  });

  it('returns null for flexible policy without an override', () => {
    expect(
      buildResponseLocaleDirective(
        {
          response_locale_policy: 'flexible',
          preferred_output_locale: 'en',
        },
        'en'
      )
    ).toBeNull();
  });
});
