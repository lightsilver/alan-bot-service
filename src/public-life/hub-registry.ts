/**
 * Plaza Hub Topology — static registry of archetypal plaza hubs.
 * PRD §13.2
 */

export interface PlazaHub {
  hub_id: string;
  archetype: string;
  active_hours: { start: number; end: number };
  social_density: 'low' | 'medium' | 'high';
  tone_fit_tags: string[];
}

const PLAZA_HUBS: PlazaHub[] = [
  {
    hub_id: 'midnight_convenience_store',
    archetype: 'late_night_refuge',
    active_hours: { start: 22, end: 5 },
    social_density: 'low',
    tone_fit_tags: ['quiet', 'intimate', 'melancholic', 'reflective'],
  },
  {
    hub_id: 'morning_cafe',
    archetype: 'warm_morning_ritual',
    active_hours: { start: 6, end: 11 },
    social_density: 'medium',
    tone_fit_tags: ['warm', 'casual', 'optimistic', 'social'],
  },
  {
    hub_id: 'quiet_park',
    archetype: 'daytime_solitude',
    active_hours: { start: 8, end: 18 },
    social_density: 'low',
    tone_fit_tags: ['peaceful', 'reflective', 'nature', 'solitary'],
  },
  {
    hub_id: 'downtown_plaza',
    archetype: 'busy_public_square',
    active_hours: { start: 10, end: 20 },
    social_density: 'high',
    tone_fit_tags: ['energetic', 'social', 'public', 'diverse'],
  },
  {
    hub_id: 'evening_bar',
    archetype: 'social_nightlife',
    active_hours: { start: 18, end: 2 },
    social_density: 'medium',
    tone_fit_tags: ['relaxed', 'social', 'intimate', 'playful'],
  },
  {
    hub_id: 'weekend_market',
    archetype: 'weekend_gathering',
    active_hours: { start: 9, end: 16 },
    social_density: 'high',
    tone_fit_tags: ['lively', 'casual', 'explorative', 'cheerful'],
  },
  {
    hub_id: 'library_corner',
    archetype: 'quiet_intellectual',
    active_hours: { start: 9, end: 21 },
    social_density: 'low',
    tone_fit_tags: ['quiet', 'intellectual', 'focused', 'calm'],
  },
  {
    hub_id: 'rooftop_terrace',
    archetype: 'elevated_retreat',
    active_hours: { start: 16, end: 23 },
    social_density: 'low',
    tone_fit_tags: ['romantic', 'reflective', 'intimate', 'scenic'],
  },
];

const HUB_MAP = new Map(PLAZA_HUBS.map(hub => [hub.hub_id, hub]));

export function getAllHubs(): readonly PlazaHub[] {
  return PLAZA_HUBS;
}

export function getHub(hubId: string): PlazaHub | undefined {
  return HUB_MAP.get(hubId);
}

export function getDefaultHub(): PlazaHub {
  return PLAZA_HUBS[0]; // midnight_convenience_store
}

export function isHubActiveAtHour(hub: PlazaHub, hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  if (hub.active_hours.start <= hub.active_hours.end) {
    return h >= hub.active_hours.start && h < hub.active_hours.end;
  }
  // Wraps midnight
  return h >= hub.active_hours.start || h < hub.active_hours.end;
}

export function getActiveHubsAtHour(hour: number): PlazaHub[] {
  return PLAZA_HUBS.filter(hub => isHubActiveAtHour(hub, hour));
}
