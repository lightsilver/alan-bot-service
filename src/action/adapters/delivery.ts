/**
 * DeliveryAdapter — converts reply/hesitate/suppress to Anthropic-style responses.
 * Uses smart message splitter for natural segmentation.
 */

import type { Action, DeliveryMode } from '../../types/actions.js';
import type { ActionAdapter, ActionResult } from './base.js';
import { splitSegments, computeSegmentDelays } from './message-splitter.js';
import type { Segment } from './message-splitter.js';

export interface DeliveryPayload {
  content: string;
  delayed: Array<{ content: string; delay: number }>;
  retraction?: { delay_ms: number };
  /** Structured segments with computed delays (for API v1 responses) */
  segments?: Segment[];
  /** Active delivery mode */
  delivery_mode?: DeliveryMode;
}

export class DeliveryAdapter implements ActionAdapter {
  private delayed: Array<{ content: string; delay: number }> = [];

  canHandle(action: Action): boolean {
    return action.type === 'reply' || action.type === 'hesitate' || action.type === 'suppress';
  }

  /** Legacy: simple delimiter split (preserved for backward compatibility in tests). */
  static splitMultiMessage(content: string): string[] {
    const DELIMITER = '\n\n---\n\n';
    const parts = content.split(DELIMITER).map(s => s.trim()).filter(Boolean);
    return parts.length > 0 ? parts : [content];
  }

  async execute(action: Action): Promise<ActionResult> {
    switch (action.type) {
      case 'reply': {
        const mode: DeliveryMode = ('delivery_mode' in action ? action.delivery_mode : undefined) ?? 'fragmented';

        // Use smart splitter for all modes
        const rawSegments = splitSegments(action.content);
        const segments = computeSegmentDelays(rawSegments, mode);

        if (mode === 'minimal') {
          const payload: DeliveryPayload = {
            content: segments[0].content,
            delayed: [...this.delayed],
            segments,
            delivery_mode: mode,
          };
          this.delayed = [];
          return { success: true, payload };
        }

        if (mode === 'single') {
          const payload: DeliveryPayload = {
            content: action.content,
            delayed: [...this.delayed],
            segments,
            delivery_mode: mode,
          };
          this.delayed = [];
          return { success: true, payload };
        }

        // burst and fragmented
        if (segments.length === 1) {
          const payload: DeliveryPayload = {
            content: segments[0].content,
            delayed: [...this.delayed],
            segments,
            delivery_mode: mode,
          };
          this.delayed = [];
          return { success: true, payload };
        }

        // Build delayed[] from segments (legacy format for backward compatibility)
        const delayed = segments.slice(1).map(seg => ({
          content: seg.content,
          delay: seg.delay_ms,
        }));

        const payload: DeliveryPayload = {
          content: segments[0].content,
          delayed: [...delayed, ...this.delayed],
          segments,
          delivery_mode: mode,
        };
        this.delayed = [];
        return { success: true, payload };
      }
      case 'hesitate': {
        const delay_ms = 2000 + Math.floor(Math.random() * 3000);
        return {
          success: true,
          payload: {
            content: '...',
            delayed: [],
            retraction: { delay_ms },
            segments: [{ content: '...', delay_ms: 0 }],
            delivery_mode: 'single' as DeliveryMode,
          } as DeliveryPayload,
        };
      }
      case 'suppress':
        return {
          success: true,
          payload: {
            content: 'HEARTBEAT_OK',
            delayed: [],
            segments: [{ content: 'HEARTBEAT_OK', delay_ms: 0 }],
            delivery_mode: 'single' as DeliveryMode,
          } as DeliveryPayload,
        };
      default:
        return { success: false, error: `DeliveryAdapter cannot handle ${(action as Action).type}` };
    }
  }

  /** Called by the transport layer after delay_ms to retract the hesitation message. */
  retractHesitation(messageId: string): { action: 'delete' | 'edit'; content: string } {
    return { action: 'edit', content: '' };
  }

  /** Queue a delayed reply (called by dispatcher for multi-message sequences). */
  queueDelayed(content: string, delay: number): void {
    this.delayed.push({ content, delay });
  }
}
