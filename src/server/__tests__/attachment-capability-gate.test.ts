import { describe, expect, it } from 'vitest';
import { gateAttachments } from '../attachments/capability-gate.js';

describe('attachment capability gate', () => {
  it('allows text-only requests when no attachments are present', () => {
    expect(
      gateAttachments({
        attachments: [],
        supportedModalities: ['text'],
      }),
    ).toEqual({ ok: true });
  });

  it('rejects image attachments on text-only routes', () => {
    const result = gateAttachments({
      attachments: [{ type: 'image', mime_type: 'image/png', url: 'https://example.com/a.png' }],
      supportedModalities: ['text'],
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
    expect(result.error?.code).toBe('ATTACHMENT_MODALITY_UNSUPPORTED');
  });
});
