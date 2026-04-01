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
  if (!/[A-Za-z0-9\u4e00-\u9fff]/.test(dialogue)) return null;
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

/**
 * Detect if `next` is a continuation of `prev` that was broken by a spurious
 * \n\n from the LLM. Indicators:
 * - prev ends with a comma, dash, or open clause
 * - next starts with a character that doesn't begin a new sentence
 */
function isContinuation(prev: string, next: string): boolean {
  const prevTrimmed = prev.trimEnd();
  const nextTrimmed = next.trimStart();
  if (!prevTrimmed || !nextTrimmed) return false;
  const lastChar = prevTrimmed[prevTrimmed.length - 1];
  // Previous ends with continuation punctuation (comma, dash, colon, semicolon)
  const endsWithContinuation = /[，,、；;：:—–\-]$/.test(prevTrimmed);
  // Next starts with a character that clearly continues previous sentence
  // (not a sentence-starting pattern like 她/他/你/我, not a marker like **, not a quote)
  const startsWithContinuation = /^[^\n\r*"「『]/.test(nextTrimmed)
    && !/^[她他它你我我们你们您]/.test(nextTrimmed)
    && !/^[A-Z]/.test(nextTrimmed);
  return endsWithContinuation && startsWithContinuation;
}

function looksLikeActionNarration(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (/^(?:你|我|我们|你们)/.test(value)) return false;
  if (/[?？!！]/.test(value)) return false;
  if (/[“””「」『』]/.test(value)) return false;
  // Chinese third-person action patterns
  if (/^(?:(?:她|他|它|[\u4e00-\u9fff]{2,4})?(?:把|将|在|轻轻|轻声|低声|轻笑|低笑|抬眼|抬手|伸手|看着|看向|望向|垂眼|低头|靠近|走近|推开|推远|放下|压低|递给|拿起|端起|拂开|吹散|指尖|手指|目光|眉梢|声音))/.test(value)) {
    return true;
  }
  // English third-person action patterns
  if (/^(?:She|He|It|They|The)\s/.test(value) && !/[?!]/.test(value)) {
    return true;
  }
  return false;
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

  const lines = trimmed
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (lines.length > 1) {
    const lineSegments = lines.map((line) => classifyPlainText(line));
    const hasNarrationLine = lineSegments.some((segments) =>
      segments.some((segment) => segment.type === 'narration')
    );
    const hasDialogueLine = lineSegments.some((segments) =>
      segments.some((segment) => segment.type === 'dialogue')
    );
    if (hasNarrationLine && hasDialogueLine) {
      return lineSegments.flat();
    }
  }

  const rawParagraphs = trimmed
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  // Merge paragraphs that are continuations of the previous sentence.
  // LLMs sometimes insert \n\n mid-sentence. Detect this: if the previous
  // paragraph ends with a comma/continuation and the next starts with a
  // lowercase letter or non-sentence-starting character, merge them.
  const paragraphs: string[] = [];
  for (const para of rawParagraphs) {
    const prev = paragraphs[paragraphs.length - 1];
    if (prev && isContinuation(prev, para)) {
      paragraphs[paragraphs.length - 1] = prev + para;
    } else {
      paragraphs.push(para);
    }
  }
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

    // Skip marker extraction if the entire part is wrapped in quotes
    const quoteTrimmed = part.trim();
    const startsWithQuote = /^["""「『]/.test(quoteTrimmed);
    const endsWithQuote = /["""」』]$/.test(quoteTrimmed);
    const isFullyQuoted = startsWithQuote && endsWithQuote;

    const markerRegex = /\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*/g;
    let lastIndex = 0;
    let match = isFullyQuoted ? null : markerRegex.exec(part);
    let hasMarker = false;

    while (match !== null) {
      hasMarker = true;
      const before = part.slice(lastIndex, match.index).trim();
      if (before) {
        for (const segment of classifyPlainText(before)) {
          pushSegment(result, segment);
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
