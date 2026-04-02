/**
 * Incremental display segment parser.
 *
 * Deterministic state machine over the token accumulator.
 * Emits segment boundary events as structural markers arrive.
 * Final output must match the batch `parseDisplaySegments()` result.
 *
 * Only explicit structural markers trigger transitions:
 *   - `**...**`  → narration
 *   - quote open/close (`"`, `"..."`, `「...」`, `『...』`) → dialogue
 *   - `\n\n---\n\n` → segment boundary (multi-message delimiter)
 *   - stream end → close final segment
 *
 * No semantic/keyword classification. No action-verb heuristics.
 */

export interface IncrementalSegment {
  type: 'narration' | 'dialogue' | 'unknown';
  content: string;
}

export interface SegmentBoundaryEvent {
  kind: 'segment_start' | 'segment_end';
  segmentIndex: number;
  segmentType: 'narration' | 'dialogue' | 'unknown';
}

type QuoteStyle =
  | 'none'
  | 'ascii_double'
  | 'cn_double_left'
  | 'corner_cn'
  | 'corner_jp';

const QUOTE_OPEN_MAP: Record<string, QuoteStyle> = {
  '\u201C': 'cn_double_left', // "
  '\u300C': 'corner_cn', // 「
  '\u300E': 'corner_jp', // 『
};

const QUOTE_CLOSE_MAP: Record<string, QuoteStyle> = {
  '\u201D': 'cn_double_left', // "
  '\u300D': 'corner_cn', // 」
  '\u300F': 'corner_jp', // 』
};

const DELIMITER = '\n\n---\n\n';

export class IncrementalSegmentParser {
  private buffer = '';
  private segments: IncrementalSegment[] = [];
  private events: SegmentBoundaryEvent[] = [];

  // Current state
  private openQuote: QuoteStyle = 'none';
  private inNarrationMarker = false;
  private currentMode: 'unknown' | 'narration' | 'dialogue' = 'unknown';
  private currentSegmentContent = '';
  private segmentStarted = false;

  /** Feed a token/grapheme into the parser. Returns any new boundary events. */
  feed(token: string): SegmentBoundaryEvent[] {
    const newEvents: SegmentBoundaryEvent[] = [];
    this.buffer += token;

    // Process character by character from where we left off
    // We need to be careful with multi-char markers like ** and \n\n---\n\n
    // So we re-scan the buffer for boundaries

    this.processBuffer(newEvents);
    return newEvents;
  }

  /** Signal end of stream. Close any open segment. */
  finish(): SegmentBoundaryEvent[] {
    const newEvents: SegmentBoundaryEvent[] = [];

    if (this.segmentStarted && this.currentSegmentContent.length > 0) {
      this.closeCurrentSegment(newEvents);
    } else if (!this.segmentStarted && this.buffer.length > 0) {
      // Never started a segment but have buffered text — emit as unknown
      this.openSegment('unknown', newEvents);
      this.currentSegmentContent = this.buffer;
      this.closeCurrentSegment(newEvents);
    }

    return newEvents;
  }

  /** Get the current accumulated segments (may be partial). */
  getSegments(): IncrementalSegment[] {
    const result = [...this.segments];
    if (this.segmentStarted && this.currentSegmentContent.length > 0) {
      result.push({
        type: this.currentMode,
        content: this.currentSegmentContent,
      });
    }
    return result;
  }

  /** Get all boundary events emitted so far. */
  getAllEvents(): SegmentBoundaryEvent[] {
    return [...this.events];
  }

  private processBuffer(newEvents: SegmentBoundaryEvent[]) {
    // Scan from beginning, consuming recognized patterns
    let cursor = 0;

    while (cursor < this.buffer.length) {
      // Check for delimiter \n\n---\n\n
      if (this.buffer.startsWith(DELIMITER, cursor)) {
        // Flush any pending text before delimiter
        const pending = this.buffer.slice(0, cursor);
        if (pending.length > 0 && !this.segmentStarted) {
          this.classifyAndEmitPending(pending, newEvents);
        } else if (this.segmentStarted) {
          this.currentSegmentContent += this.buffer.slice(
            this.currentSegmentContent.length > 0 ? 0 : 0,
            cursor
          ).slice(this.currentSegmentContent.length);
          this.closeCurrentSegment(newEvents);
        }

        this.buffer = this.buffer.slice(cursor + DELIMITER.length);
        cursor = 0;
        continue;
      }

      // Check for ** narration marker
      if (
        this.buffer[cursor] === '*' &&
        this.buffer[cursor + 1] === '*' &&
        this.openQuote === 'none'
      ) {
        if (!this.inNarrationMarker) {
          // Opening **
          const before = this.buffer.slice(0, cursor).trim();
          if (before.length > 0) {
            if (this.segmentStarted) {
              // Add remaining text to current segment and close
              this.currentSegmentContent = before;
              this.closeCurrentSegment(newEvents);
            } else {
              this.classifyAndEmitPending(before, newEvents);
            }
          }
          this.inNarrationMarker = true;
          this.buffer = this.buffer.slice(cursor + 2);
          cursor = 0;

          // Start a narration segment
          this.openSegment('narration', newEvents);
          continue;
        }

        // Closing **
        const narrationContent = this.buffer.slice(0, cursor).trim();
        this.inNarrationMarker = false;
        this.currentSegmentContent = narrationContent;
        this.closeCurrentSegment(newEvents);
        this.buffer = this.buffer.slice(cursor + 2);
        cursor = 0;
        continue;
      }

      // Check for quote open
      const char = this.buffer[cursor]!;

      if (this.openQuote === 'none' && !this.inNarrationMarker) {
        // ASCII double quote — toggle behavior
        if (char === '"') {
          const before = this.buffer.slice(0, cursor).trim();
          if (before.length > 0) {
            if (this.segmentStarted) {
              this.currentSegmentContent = before;
              this.closeCurrentSegment(newEvents);
            } else {
              this.classifyAndEmitPending(before, newEvents);
            }
          }
          this.openQuote = 'ascii_double';
          this.buffer = this.buffer.slice(cursor + 1);
          cursor = 0;
          this.openSegment('dialogue', newEvents);
          continue;
        }

        // Unicode quote open
        const quoteStyle = QUOTE_OPEN_MAP[char];
        if (quoteStyle) {
          const before = this.buffer.slice(0, cursor).trim();
          if (before.length > 0) {
            if (this.segmentStarted) {
              this.currentSegmentContent = before;
              this.closeCurrentSegment(newEvents);
            } else {
              this.classifyAndEmitPending(before, newEvents);
            }
          }
          this.openQuote = quoteStyle;
          this.buffer = this.buffer.slice(cursor + 1);
          cursor = 0;
          this.openSegment('dialogue', newEvents);
          continue;
        }
      }

      // Check for quote close
      if (this.openQuote !== 'none') {
        let isClose = false;
        if (this.openQuote === 'ascii_double' && char === '"') {
          isClose = true;
        } else if (QUOTE_CLOSE_MAP[char] === this.openQuote) {
          isClose = true;
        }

        if (isClose) {
          const dialogueContent = this.buffer.slice(0, cursor);
          this.currentSegmentContent = dialogueContent;
          this.openQuote = 'none';
          this.closeCurrentSegment(newEvents);
          this.buffer = this.buffer.slice(cursor + 1);
          cursor = 0;
          continue;
        }
      }

      cursor += 1;
    }

    // If we're in the middle of accumulating and have a started segment,
    // update current segment content with what we have
    if (this.segmentStarted && !this.inNarrationMarker && this.openQuote === 'none') {
      this.currentSegmentContent = this.buffer;
    } else if (this.segmentStarted && this.openQuote !== 'none') {
      // Inside a quote — accumulate into dialogue content
      this.currentSegmentContent = this.buffer;
    } else if (this.segmentStarted && this.inNarrationMarker) {
      this.currentSegmentContent = this.buffer;
    }
  }

  private classifyAndEmitPending(
    text: string,
    newEvents: SegmentBoundaryEvent[]
  ) {
    // Text before any marker — classify as unknown (will be resolved on finish
    // or when first marker arrives)
    const trimmed = text.trim();
    if (!trimmed) return;
    this.openSegment('unknown', newEvents);
    this.currentSegmentContent = trimmed;
    this.closeCurrentSegment(newEvents);
  }

  private openSegment(
    type: 'narration' | 'dialogue' | 'unknown',
    newEvents: SegmentBoundaryEvent[]
  ) {
    if (this.segmentStarted) {
      this.closeCurrentSegment(newEvents);
    }
    this.currentMode = type;
    this.currentSegmentContent = '';
    this.segmentStarted = true;

    const event: SegmentBoundaryEvent = {
      kind: 'segment_start',
      segmentIndex: this.segments.length,
      segmentType: type,
    };
    this.events.push(event);
    newEvents.push(event);
  }

  private closeCurrentSegment(newEvents: SegmentBoundaryEvent[]) {
    if (!this.segmentStarted) return;

    const content = this.currentSegmentContent.trim();
    if (content.length > 0) {
      this.segments.push({
        type: this.currentMode,
        content,
      });

      const event: SegmentBoundaryEvent = {
        kind: 'segment_end',
        segmentIndex: this.segments.length - 1,
        segmentType: this.currentMode,
      };
      this.events.push(event);
      newEvents.push(event);
    }

    this.segmentStarted = false;
    this.currentMode = 'unknown';
    this.currentSegmentContent = '';
  }
}
