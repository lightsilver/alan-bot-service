import fs from 'node:fs';
import path from 'node:path';
import type { RuntimeState } from './types.js';

export type PersonalityProfile = RuntimeState['personality_profile'];

const DEFAULT_PROFILE: PersonalityProfile = {
  initiative: 50,
  inhibition: 50,
  expressivity: 50,
  attachment_need: 50,
  boundary_sensitivity: 50,
  conflict_reactivity: 50,
};

const KEYWORD_RULES: Array<{
  pattern: RegExp;
  apply: (profile: PersonalityProfile) => void;
}> = [
  { pattern: /冷冽|克制|冷静|理性|完美主义|压抑/i, apply: (p) => { p.inhibition += 18; p.expressivity -= 10; } },
  { pattern: /锋利|尖锐|毒舌|高压/i, apply: (p) => { p.conflict_reactivity += 14; p.boundary_sensitivity += 10; } },
  { pattern: /持续关注|在意|推进亲密|渴望联结|害怕失去联结/i, apply: (p) => { p.attachment_need += 16; p.initiative += 6; } },
  { pattern: /温柔|外露|热情|主动/i, apply: (p) => { p.expressivity += 18; p.initiative += 12; p.inhibition -= 8; } },
  { pattern: /胆小|害怕打扰|自闭|退缩/i, apply: (p) => { p.inhibition += 20; p.initiative -= 14; } },
  { pattern: /边界|冒犯|拒绝|敏感/i, apply: (p) => { p.boundary_sensitivity += 16; } },
  { pattern: /宿敌|挑衅|拉扯|审判/i, apply: (p) => { p.conflict_reactivity += 12; } },
  // English keyword rules
  { pattern: /\b(cold|restrained|stoic|rational|perfectionist|repressed)\b/i, apply: (p) => { p.inhibition += 18; p.expressivity -= 10; } },
  { pattern: /\b(cheerful|warm|enthusiastic|outgoing|energetic)\b/i, apply: (p) => { p.expressivity += 18; p.initiative += 12; p.inhibition -= 8; } },
  { pattern: /\b(shy|timid|withdrawn|reclusive|introverted)\b/i, apply: (p) => { p.inhibition += 20; p.initiative -= 14; } },
  { pattern: /\b(sharp|caustic|sarcastic|aggressive)\b/i, apply: (p) => { p.conflict_reactivity += 14; p.boundary_sensitivity += 10; } },
  { pattern: /\b(clingy|needy|devoted|yearning|afraid.of.losing)\b/i, apply: (p) => { p.attachment_need += 16; p.initiative += 6; } },
  { pattern: /\b(boundary|offend|reject|sensitive)\b/i, apply: (p) => { p.boundary_sensitivity += 16; } },
  { pattern: /\b(rival|provocative|confrontational|judgmental)\b/i, apply: (p) => { p.conflict_reactivity += 12; } },
];

const MBTI_PRESETS: Record<string, Partial<PersonalityProfile>> = {
  INFP: { initiative: 35, inhibition: 70, expressivity: 60, attachment_need: 70, boundary_sensitivity: 65, conflict_reactivity: 35 },
  INTJ: { initiative: 45, inhibition: 68, expressivity: 30, attachment_need: 35, boundary_sensitivity: 55, conflict_reactivity: 40 },
  ENFJ: { initiative: 72, inhibition: 30, expressivity: 72, attachment_need: 68, boundary_sensitivity: 45, conflict_reactivity: 40 },
  INFJ: { initiative: 38, inhibition: 72, expressivity: 48, attachment_need: 66, boundary_sensitivity: 70, conflict_reactivity: 36 },
};

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function readText(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return '';
  }
}

function readJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

function mergeProfile(base: PersonalityProfile, patch: Partial<PersonalityProfile>): PersonalityProfile {
  return {
    initiative: clamp(patch.initiative ?? base.initiative),
    inhibition: clamp(patch.inhibition ?? base.inhibition),
    expressivity: clamp(patch.expressivity ?? base.expressivity),
    attachment_need: clamp(patch.attachment_need ?? base.attachment_need),
    boundary_sensitivity: clamp(patch.boundary_sensitivity ?? base.boundary_sensitivity),
    conflict_reactivity: clamp(patch.conflict_reactivity ?? base.conflict_reactivity),
  };
}

export function buildPersonalityProfileFromWorkspace(
  workspacePath: string,
  options?: { mbti?: string },
): PersonalityProfile {
  const override = readJson<Partial<PersonalityProfile>>(path.join(workspacePath, 'internal', 'personality-profile.json'));
  if (override) {
    return mergeProfile(DEFAULT_PROFILE, override);
  }

  let profile = { ...DEFAULT_PROFILE };

  const mbti = options?.mbti?.toUpperCase();
  if (mbti && MBTI_PRESETS[mbti]) {
    profile = mergeProfile(profile, MBTI_PRESETS[mbti]);
  }

  const identity = readText(path.join(workspacePath, 'IDENTITY.md'));
  const soul = readText(path.join(workspacePath, 'SOUL.md'));
  const cardData = readJson<{ system_prompt?: string; mes_example?: string; personality?: string; scenario?: string }>(path.join(workspacePath, 'internal', 'card-data.json'));
  const corpus = [identity, soul, cardData?.system_prompt ?? '', cardData?.mes_example ?? '', cardData?.personality ?? '', cardData?.scenario ?? ''].join('\n');

  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(corpus)) {
      rule.apply(profile);
    }
  }

  return mergeProfile(DEFAULT_PROFILE, profile);
}
