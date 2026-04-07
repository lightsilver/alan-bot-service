export interface AttachmentInput {
  type?: string;
  mime_type?: string;
  name?: string;
  url?: string;
}

export interface AttachmentGateResult {
  ok: boolean;
  status?: number;
  error?: {
    code: string;
    message: string;
  };
}

function attachmentCapability(attachment: AttachmentInput): 'image' | 'file' {
  if (attachment.type === 'image') return 'image';
  if (typeof attachment.mime_type === 'string' && attachment.mime_type.startsWith('image/')) {
    return 'image';
  }
  return 'file';
}

export function gateAttachments(input: {
  attachments?: AttachmentInput[];
  supportedModalities?: Array<'text' | 'image' | 'file'>;
  modelCapabilities?: Array<'text' | 'image' | 'file'>;
}): AttachmentGateResult {
  const attachments = input.attachments ?? [];
  if (attachments.length === 0) {
    return { ok: true };
  }
  const supported = input.modelCapabilities ?? input.supportedModalities ?? ['text'];

  const unsupported = attachments.find((attachment) => {
    const capability = attachmentCapability(attachment);
    return !supported.includes(capability);
  });

  if (!unsupported) {
    return { ok: true };
  }

  return {
    ok: false,
    status: 400,
    error: {
      code: 'ATTACHMENT_MODALITY_UNSUPPORTED',
      message: `Attachments of type "${attachmentCapability(unsupported)}" are not supported on this route yet.`,
    },
  };
}
