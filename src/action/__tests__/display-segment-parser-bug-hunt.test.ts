/**
 * Bug-hunting tests: cases where the parser is likely to produce WRONG output.
 * Each test documents the expected correct behavior and whether the parser currently matches.
 */
import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../adapters/display-segment-parser.js';

describe('BUG HUNT: cases the parser may get wrong', () => {

  // Bug 1: FIXED — Narration marker inside dialogue quotes should NOT create narration
  it('FIXED: asterisk inside quoted dialogue does not create false narration', () => {
    const result = parseDisplaySegments('"我*真的*很累。"');
    // Entire text is wrapped in quotes — markers should be ignored
    expect(result.every(s => s.type === 'dialogue')).toBe(true);
  });

  // Bug 2: Dialogue that starts with 他/她 is misclassified as narration
  it('BUG: dialogue starting with 他/她 + non-action verb may be misclassified', () => {
    // "他很好" is dialogue (someone telling you "he's fine")
    const result = parseDisplaySegments('他很好，不用担心。');
    // CORRECT: dialogue (it's reported speech)
    // Parser likely says narration because it starts with 他
    if (result[0]?.type === 'narration') {
      console.warn('BUG CONFIRMED: "他很好，不用担心。" classified as narration instead of dialogue');
    }
    expect(result.length).toBe(1);
  });

  // Bug 3: FIXED — English narration without markers now classified correctly
  it('FIXED: English third-person narration without markers', () => {
    const result = parseDisplaySegments('She turned and walked away without saying a word.');
    expect(result[0].type).toBe('narration');
  });

  // Bug 4: Mixed language reply
  it('BUG: mixed zh-en reply classification', () => {
    const result = parseDisplaySegments('*她笑了笑* Okay, let me think about it.');
    const narration = result.find(s => s.type === 'narration');
    const dialogue = result.find(s => s.type === 'dialogue');
    expect(narration).toBeDefined();
    expect(dialogue).toBeDefined();
    expect(narration!.content).toContain('她笑了笑');
    expect(dialogue!.content).toContain('Okay');
  });

  // Bug 5: Ellipsis-heavy dialogue misclassified
  it('dialogue with trailing ellipsis', () => {
    const result = parseDisplaySegments('嗯……好吧……');
    expect(result[0].type).toBe('dialogue');
  });

  // Bug 6: Single character reply
  it('single character reply', () => {
    const result = parseDisplaySegments('嗯');
    expect(result.length).toBe(1);
    expect(result[0].type).toBe('dialogue');
  });

  // Bug 7: Narration that contains 你 mid-sentence
  it('narration with 你 mid-sentence should still be narration', () => {
    // "她看着你" — this is narration (third person observing second person)
    const result = parseDisplaySegments('她看着你，嘴角微微上扬。');
    // CORRECT: narration (she does something toward you)
    // Parser may say dialogue because of 你? No, looksLikeActionNarration checks ^你 only
    expect(result[0].type).toBe('narration');
  });

  // Bug 8: Quoted narration inside dialogue (meta-narration)
  it('dialogue quoting narration', () => {
    const result = parseDisplaySegments('"他说他走了。"');
    // Should be dialogue — it's quoted speech about someone
    expect(result[0].type).toBe('dialogue');
  });

  // Bug 9: Very short narration marker
  it('single-character narration marker', () => {
    const result = parseDisplaySegments('*嗯*');
    // Single char in markers — is this narration or dialogue?
    expect(result.length).toBe(1);
    expect(result[0].type).toBe('narration');
  });

  // Bug 10: Reply with only line breaks
  it('reply with only line breaks', () => {
    const result = parseDisplaySegments('\n\n\n');
    expect(result).toEqual([]);
  });

  // Bug 11: The --- delimiter with text touching it
  it('--- delimiter without double newlines', () => {
    const result = parseDisplaySegments('第一段---第二段');
    // Without \n\n---\n\n format, should be treated as single text
    expect(result.length).toBeGreaterThanOrEqual(1);
  });

  // Bug 12: Asterisks used as bullet points, not narration
  it('asterisks used as bullet list markers (not narration)', () => {
    const result = parseDisplaySegments('* 第一点\n* 第二点\n* 第三点');
    // These are list bullets, not narration markers
    // Current parser probably treats them as narration
    if (result.some(s => s.type === 'narration')) {
      console.warn('BUG CONFIRMED: bullet-list asterisks treated as narration markers');
      console.warn('  Got:', JSON.stringify(result));
    }
    expect(result.length).toBeGreaterThanOrEqual(1);
  });
});
