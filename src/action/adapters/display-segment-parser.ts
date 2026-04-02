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

function classifyPlainText(
  text: string,
  mode: 'default' | 'narration_context' = 'default'
): DisplaySegment[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const quoted = parseQuotedDisplay(trimmed);
  if (quoted) return quoted;

  return [
    {
      type: mode === 'narration_context' ? 'narration' : 'dialogue',
      content: trimmed,
    },
  ];
}

export function parseDisplaySegments(content: string): DisplaySegment[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  const result: DisplaySegment[] = [];
  const parts = splitDisplayParts(trimmed);

  for (const [index, part] of parts.entries()) {
    const image = parseMarkdownImage(part);
    if (image) {
      pushSegment(result, image);
      continue;
    }

    const previousPart = parts[index - 1] ?? null;
    const nextPart = parts[index + 1] ?? null;
    const adjacentToImage =
      (previousPart ? parseMarkdownImage(previousPart) : null) !== null ||
      (nextPart ? parseMarkdownImage(nextPart) : null) !== null;

    // Skip marker extraction if the entire part is wrapped in quotes
    const quoteTrimmed = part.trim();
    const startsWithQuote = /^["""「『]/.test(quoteTrimmed);
    const endsWithQuote = /["""」』]$/.test(quoteTrimmed);
    const isFullyQuoted = startsWithQuote && endsWithQuote;

    const markerRegex = /\*\*([^*\n]+?)\*\*/g;
    let lastIndex = 0;
    let match = isFullyQuoted ? null : markerRegex.exec(part);
    let hasMarker = false;
    let seenNarrationMarker = false;

    while (match !== null) {
      hasMarker = true;
      const before = part.slice(lastIndex, match.index).trim();
      if (before) {
        for (const segment of classifyPlainText(
          before,
          seenNarrationMarker ? 'default' : 'narration_context'
        )) {
          pushSegment(result, segment);
        }
      }

      const narration = match[1]?.trim();
      if (narration) {
        pushSegment(result, { type: 'narration', content: narration });
      }
      seenNarrationMarker = true;

      lastIndex = markerRegex.lastIndex;
      match = markerRegex.exec(part);
    }

    if (hasMarker) {
      const after = part.slice(lastIndex).trim();
      if (after) {
        for (const segment of classifyPlainText(after, 'default')) {
          pushSegment(result, segment);
        }
      }
      continue;
    }

    for (const segment of classifyPlainText(
      part,
      adjacentToImage ? 'narration_context' : 'default'
    )) {
      pushSegment(result, segment);
    }
  }

  return result;
}
