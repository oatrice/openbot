import type { AttachmentSummary } from "@openbot/contracts/ipc";

export interface AttachmentLinkMessage {
  attachments?: readonly AttachmentSummary[] | undefined;
}

export type AttachmentLinkMatch =
  | { kind: "file"; attachment: AttachmentSummary }
  | { kind: "ambiguous"; count: number }
  | { kind: "none" };

export function matchAttachmentLink(input: {
  name: string;
  messages: readonly AttachmentLinkMessage[];
  references?: Readonly<Record<string, AttachmentLinkMessage>> | undefined;
}): AttachmentLinkMatch {
  const name = input.name.trim();
  if (!name) return { kind: "none" };

  const byId = new Map<string, AttachmentSummary>();
  const add = (message: AttachmentLinkMessage) => {
    for (const attachment of message.attachments ?? []) {
      if (!byId.has(attachment.id)) byId.set(attachment.id, attachment);
    }
  };
  for (const message of input.messages) add(message);
  for (const message of Object.values(input.references ?? {})) add(message);

  const all = [...byId.values()];
  const exact = all.filter((attachment) => attachment.name === name);
  const exactOnly = exact.length === 1 ? exact[0] : undefined;
  if (exactOnly) return { kind: "file", attachment: exactOnly };
  if (exact.length > 1) return { kind: "ambiguous", count: exact.length };

  const lower = name.toLowerCase();
  const loose = all.filter((attachment) => attachment.name.toLowerCase() === lower);
  const looseOnly = loose.length === 1 ? loose[0] : undefined;
  if (looseOnly) return { kind: "file", attachment: looseOnly };
  if (loose.length > 1) return { kind: "ambiguous", count: loose.length };
  return { kind: "none" };
}
