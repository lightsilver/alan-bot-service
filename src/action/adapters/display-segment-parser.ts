export type DisplaySegment =
  | { type: 'narration'; content: string }
  | { type: 'dialogue'; content: string }
  | { type: 'image'; content: string; url: string };

function pushSegment(segments: DisplaySegment[], segment: DisplaySegment | null) {
  if (!segment) return;
  if (segment.type !== 'image' && segment.content.trim().length === 0) return;
  if (segment.type === 'image' && segment.url.trim().length === 0) return;
  segments.push(segment);
}

function stripOuterQuotes(text: string): string {
  return text
    .trim()
    .replace(/^["“”「『]+/, '')
    .replace(/["“”」』]+$/, '')
    .trim();
}

function splitChineseSpeechCue(content: string): {
  narration: string;
  dialogue: string;
} | null {
  const match = content.match(
    /^(.*?[，,])(?:她|他|它|[\u4e00-\u9fff]{2,4})?(?:(?:轻声|低声|柔声|沉声)(?:说|问|提醒|告诉你|告诉)?|开口|说道|说|问道|问|提醒|告诉你|告诉|丢下一句)[：:，,]?(.*)$/
  );
  if (!match) return null;
  const narration = match[1]?.trim();
  const dialogue = (match[2] ?? '')
    .trim()
    .replace(/^(?:说|问|提醒|告诉你|告诉|道|着)?[:：，,\s]*/, '')
    .trim();
  if (!narration || !dialogue) return null;
  return { narration, dialogue };
}

function parseMarkdownImage(part: string): DisplaySegment | null {
  const match = part.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
  if (!match) return null;
  return {
    type: 'image',
    content: match[1] ?? '',
    url: match[2] ?? '',
  };
}

function splitDisplayParts(content: string): string[] {
  return content
    .split(/\n\n---\n\n/g)
    .flatMap((block) =>
      block
        .split(/(!\[[^\]]*\]\([^)]+\))/g)
        .map((part) => part.trim())
        .filter(Boolean)
    );
}

function looksLikeActionNarration(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (/^(?:你|我|我们|你们)/.test(value)) return false;
  if (/[?？!！]/.test(value)) return false;
  if (/[“”"「」『』]/.test(value)) return false;
  return /^(?:她|他|它|[\u4e00-\u9fff]{2,4})?.{0,24}(?:走|近|把|递|压|放|看|握|推|轻|低|笑|靠|望|垂|抬|伸|拿|端|拂|吹|绕|别回去|递给)/.test(
    value
  );
}

function parseQuotedDisplay(text: string): DisplaySegment[] | null {
  const match = text.match(
    /^(.*?)(?:"([^"\n]+)"|“([^”]+)”|「([^」]+)」|『([^』]+)』)$/
  );
  if (!match) return null;
  const narration = match[1]?.trim();
  const dialogue = match
    .slice(2)
    .find((value) => typeof value === 'string' && value.trim().length > 0)
    ?.trim();
  const segments: DisplaySegment[] = [];
  if (narration) {
    pushSegment(segments, { type: 'narration', content: narration });
  }
  if (dialogue) {
    pushSegment(segments, {
      type: 'dialogue',
      content: stripOuterQuotes(dialogue),
    });
  }
  return segments.length > 0 ? segments : null;
}

function classifyPlainText(text: string): DisplaySegment[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const speechCue = splitChineseSpeechCue(trimmed);
  if (speechCue) {
    return [
      { type: 'narration', content: speechCue.narration },
      { type: 'dialogue', content: stripOuterQuotes(speechCue.dialogue) },
    ];
  }

  const quoted = parseQuotedDisplay(trimmed);
  if (quoted) return quoted;

  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (paragraphs.length > 1) {
    return paragraphs.flatMap((paragraph) => classifyPlainText(paragraph));
  }

  return [
    {
      type: looksLikeActionNarration(trimmed) ? 'narration' : 'dialogue',
      content: trimmed,
    },
  ];
}

export function parseDisplaySegments(content: string): DisplaySegment[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  const result: DisplaySegment[] = [];
  const parts = splitDisplayParts(trimmed);

  for (const part of parts) {
    const image = parseMarkdownImage(part);
    if (image) {
      pushSegment(result, image);
      continue;
    }

    const markerRegex = /\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*/g;
    let lastIndex = 0;
    let match = markerRegex.exec(part);
    let hasMarker = false;

    while (match !== null) {
      hasMarker = true;
      const before = part.slice(lastIndex, match.index).trim();
      if (before) {
        const quotedBefore = parseQuotedDisplay(before);
        if (quotedBefore) {
          for (const segment of quotedBefore) {
            pushSegment(result, segment);
          }
        } else {
          pushSegment(result, {
            type: looksLikeActionNarration(before) ? 'narration' : 'dialogue',
            content: before,
          });
        }
      }

      const narration = (match[1] ?? match[2])?.trim();
      if (narration) {
        pushSegment(result, { type: 'narration', content: narration });
      }

      lastIndex = markerRegex.lastIndex;
      match = markerRegex.exec(part);
    }

    if (hasMarker) {
      const after = part.slice(lastIndex).trim();
      if (after) {
        for (const segment of classifyPlainText(after)) {
          pushSegment(result, segment);
        }
      }
      continue;
    }

    for (const segment of classifyPlainText(part)) {
      pushSegment(result, segment);
    }
  }

  return result;
}
