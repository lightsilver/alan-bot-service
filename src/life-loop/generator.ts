export interface LifeLoopInput {
  nowIso: string;
  localHour: number;
  hoursSinceLastInteraction: number;
  lastEventAt?: string | null;
}

export interface LifeEvent {
  content: string;
  tags: string[];
}

const LIFE_EVENT_TEMPLATES = [
  '今天路过花店，想到你会喜欢那种淡色花束。',
  '刚泡了杯茶，窗外风有点凉，突然想起你前几天说的那句话。',
  '傍晚散步时看到一只很像你描述过的猫，我停下来多看了两眼。',
  '整理书架的时候翻到一页折角，想起我们聊过的那个话题。',
];

export function maybeGenerateLifeEvent(input: LifeLoopInput): LifeEvent | null {
  if (input.hoursSinceLastInteraction < 6) return null;

  const hour = ((Math.trunc(input.localHour) % 24) + 24) % 24;
  if (hour >= 0 && hour <= 6) return null;

  if (input.lastEventAt) {
    const lastMs = new Date(input.lastEventAt).getTime();
    const nowMs = new Date(input.nowIso).getTime();
    if (Number.isFinite(lastMs) && Number.isFinite(nowMs)) {
      const gapHours = (nowMs - lastMs) / 3_600_000;
      if (gapHours < 12) return null;
    }
  }

  const now = new Date(input.nowIso);
  const idx = (now.getUTCDate() + hour) % LIFE_EVENT_TEMPLATES.length;
  return {
    content: LIFE_EVENT_TEMPLATES[idx],
    tags: ['life_loop', 'daily'],
  };
}
