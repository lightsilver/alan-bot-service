/**
 * Smart Message Splitter — splits long replies into natural segments.
 *
 * Split strategy (priority order):
 *   1. Explicit `\n\n---\n\n` delimiters (author intent)
 *   2. Double-newline paragraph boundaries
 *   3. Merge short segments (<30 chars) with the next segment
 *   4. Split long segments (>300 chars) on sentence boundaries
 */

export interface Segment {
  content: string;
  delay_ms: number;
}

const EXPLICIT_DELIMITER = '\n\n---\n\n';
const MIN_SEGMENT_LENGTH = 30;
const MAX_SEGMENT_LENGTH = 300;

// Sentence-ending patterns (CJK + EN)
const SENTENCE_BOUNDARY = /([。！？\n]|(?:\.\s)|(?:!\s)|(?:\?\s))/;

/**
 * Split text into natural segments, respecting paragraph and sentence boundaries.
 */
export function splitSegments(text: string): string[] {
  if (!text || text.trim().length === 0) return [''];

  // 1. Try explicit delimiters first — author intent, no merge
  if (text.includes(EXPLICIT_DELIMITER)) {
    const parts = text.split(EXPLICIT_DELIMITER).map(s => s.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
    // Fall through if only 1 meaningful part
  }

  // 2. Split on double-newline paragraph boundaries
  const paragraphs = text.split(/\n\n+/).map(s => s.trim()).filter(Boolean);
  if (paragraphs.length > 1) {
    const merged = mergeShort(paragraphs);
    // 4. Split any oversized segments on sentence boundaries
    return merged.flatMap(seg => splitLong(seg));
  }

  // Single paragraph — try sentence splitting if oversized
  if (text.trim().length > MAX_SEGMENT_LENGTH) {
    const split = splitLong(text.trim());
    if (split.length > 1) return split;
  }

  return [text.trim()];
}

/**
 * Merge segments shorter than MIN_SEGMENT_LENGTH with the next segment.
 */
function mergeShort(segments: string[]): string[] {
  const result: string[] = [];
  let buffer = '';

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (buffer) {
      buffer += '\n\n' + seg;
      if (buffer.length >= MIN_SEGMENT_LENGTH || i === segments.length - 1) {
        result.push(buffer);
        buffer = '';
      }
    } else if (seg.length < MIN_SEGMENT_LENGTH && i < segments.length - 1) {
      buffer = seg;
    } else {
      result.push(seg);
    }
  }

  if (buffer) {
    // Append trailing short buffer to the last segment
    if (result.length > 0) {
      result[result.length - 1] += '\n\n' + buffer;
    } else {
      result.push(buffer);
    }
  }

  return result;
}

/**
 * Split a single oversized segment on sentence boundaries.
 * Tries to keep each piece between MIN_SEGMENT_LENGTH and MAX_SEGMENT_LENGTH.
 */
function splitLong(text: string): string[] {
  if (text.length <= MAX_SEGMENT_LENGTH) return [text];

  const results: string[] = [];
  let remaining = text;

  while (remaining.length > MAX_SEGMENT_LENGTH) {
    // Find the last sentence boundary within MAX_SEGMENT_LENGTH
    const window = remaining.slice(0, MAX_SEGMENT_LENGTH);
    let splitIdx = -1;

    // Walk backwards from the end of window to find last sentence boundary
    for (let i = window.length - 1; i >= MIN_SEGMENT_LENGTH; i--) {
      const char = window[i];
      if (char === '。' || char === '！' || char === '？' || char === '\n') {
        splitIdx = i + 1;
        break;
      }
      // English sentence endings: ". " / "! " / "? "
      if ((char === '.' || char === '!' || char === '?') && window[i + 1] === ' ') {
        splitIdx = i + 1;
        break;
      }
    }

    if (splitIdx === -1) {
      // No sentence boundary found — hard split at MAX_SEGMENT_LENGTH
      splitIdx = MAX_SEGMENT_LENGTH;
    }

    results.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }

  if (remaining.length > 0) {
    // Merge very short remainder with last segment
    if (remaining.length < MIN_SEGMENT_LENGTH && results.length > 0) {
      results[results.length - 1] += remaining;
    } else {
      results.push(remaining);
    }
  }

  return results;
}

/**
 * Compute delays for a segment array based on delivery mode.
 *
 * @param segments - text segments from splitSegments()
 * @param mode     - burst/fragmented/minimal/single
 * @param charDelayMs - typing simulation ms per character (default 15)
 * @param maxTypingMs - cap on per-segment typing delay (default 5000)
 * @returns Segment[] with delay_ms (first segment always 0)
 */
export function computeSegmentDelays(
  segments: string[],
  mode: 'burst' | 'fragmented' | 'minimal' | 'single',
  charDelayMs = 15,
  maxTypingMs = 5000,
): Segment[] {
  if (mode === 'single') {
    return [{ content: segments.join('\n\n'), delay_ms: 0 }];
  }

  if (mode === 'minimal') {
    return [{ content: segments[0], delay_ms: 0 }];
  }

  const baseRange = mode === 'burst'
    ? { min: 300, max: 800 }
    : { min: 1000, max: 3000 };

  let cumulative = 0;
  return segments.map((content, i) => {
    if (i === 0) return { content, delay_ms: 0 };

    const baseDelay = baseRange.min + Math.floor(Math.random() * (baseRange.max - baseRange.min));
    const typingDelay = Math.min(content.length * charDelayMs, maxTypingMs);
    cumulative += baseDelay + typingDelay;

    return { content, delay_ms: cumulative };
  });
}
