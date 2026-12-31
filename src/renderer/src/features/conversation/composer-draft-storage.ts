import { rewriteAttachmentReferences } from "@openbot/contracts/attachment-references";
import { type DraftAttachment, isAttachmentSummary } from "@openbot/contracts/ipc";
import { isDynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";
import { createEffect, onCleanup } from "solid-js";
import { EMPTY_DRAFT } from "./composer-draft";
import { composerDraftKey } from "./conversation-keys";
import type { ComposerDraft } from "./conversation-types";

const COMPOSER_DRAFTS_STORAGE_KEY = "openbot:composer-drafts";
const COMPOSER_DRAFTS_STORAGE_KEY_V2 = "openbot:composer-drafts:v2";
const COMPOSER_DRAFTS_WRITER_KEY = "openbot:composer-drafts:writer";
const WRITE_DELAY_MS = 300;

type Drafts = Record<string, ComposerDraft>;

export interface StoredComposerDrafts {
  agents: Drafts;
  channels: Drafts;
  threads: Drafts;
}

interface ComposerDraftOwner {
  drafts: () => Drafts;
  channelDrafts: () => Drafts;
  threadDrafts: () => Drafts;
  editingAgentId: () => string | null;
  editingServerId: () => string | null;
  editingDraftBackup: () => ComposerDraft | null;
  threadQueueEdit: () => { draftKey: string; backup: ComposerDraft } | null;
  unsentDrafts: () => Record<string, Pick<ComposerDraft, "text" | "attachments">[]>;
}

interface StoredDraftV2 {
  text: string;
  attachments: DraftAttachment[];
  replyToMessageId: string | null;
  updatedAt: number;
  writerId: string;
}

function emptyDrafts(): StoredComposerDrafts {
  return { agents: {}, channels: {}, threads: {} };
}

export function readStoredComposerDrafts(keepAttachments = true): StoredComposerDrafts {
  try {
    const storedV2 = window.localStorage.getItem(COMPOSER_DRAFTS_STORAGE_KEY_V2);
    if (storedV2 !== null) return decodeStoredV2(JSON.parse(storedV2), keepAttachments);
    return decodeStoredDrafts(
      JSON.parse(window.localStorage.getItem(COMPOSER_DRAFTS_STORAGE_KEY) ?? "null"),
      keepAttachments,
    );
  } catch {
    return emptyDrafts();
  }
}

function decodeStoredDrafts(value: unknown, keepAttachments: boolean): StoredComposerDrafts {
  return isDynamicRecord(value)
    ? {
        agents: decodeDrafts(value.agents, keepAttachments),
        channels: decodeDrafts(value.channels),
        threads: decodeThreadDrafts(value.threads),
      }
    : emptyDrafts();
}

function decodeStoredV2(value: unknown, keepAttachments: boolean): StoredComposerDrafts {
  return isDynamicRecord(value)
    ? {
        agents: decodeDraftsV2(value.agents, keepAttachments),
        channels: decodeDraftsV2(value.channels, false),
        threads: decodeDraftsV2(value.threads, false),
      }
    : emptyDrafts();
}

export function clearStoredComposerDrafts(): void {
  try {
    window.localStorage.removeItem(COMPOSER_DRAFTS_STORAGE_KEY);
    window.localStorage.removeItem(COMPOSER_DRAFTS_STORAGE_KEY_V2);
  } catch {}
}

export function composerDraftWriterId(): string {
  try {
    const stored = window.localStorage.getItem(COMPOSER_DRAFTS_WRITER_KEY);
    if (stored) return stored;
    const created = globalThis.crypto?.randomUUID?.() ?? `writer-${Date.now()}`;
    window.localStorage.setItem(COMPOSER_DRAFTS_WRITER_KEY, created);
    return created;
  } catch {
    return "device";
  }
}

export function writeStoredComposerDrafts(snapshot: StoredComposerDrafts, at = Date.now()): void {
  try {
    const writerId = composerDraftWriterId();
    const previous = readPreviousV2();
    const agents = v2Drafts(snapshot.agents, previous.agents, writerId, at);
    const channels = v2Drafts(snapshot.channels, previous.channels, writerId, at);
    const threads = v2Drafts(snapshot.threads, previous.threads, writerId, at);
    window.localStorage.setItem(
      COMPOSER_DRAFTS_STORAGE_KEY_V2,
      JSON.stringify({ version: 2, agents, channels, threads }),
    );
    window.localStorage.setItem(
      COMPOSER_DRAFTS_STORAGE_KEY,
      JSON.stringify({
        agents: storableDrafts(snapshot.agents),
        channels: storableDrafts(snapshot.channels),
        threads: storableThreadDrafts(snapshot.threads),
      }),
    );
  } catch {}
}

export function writeComposerDraftsOnChange(owner: ComposerDraftOwner): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    clearTimeout(timer);
    timer = undefined;
    const agents = { ...owner.drafts() };
    const editAgentId = owner.editingAgentId();
    const editServerId = owner.editingServerId();
    if (editAgentId && editServerId)
      agents[composerDraftKey({ agentId: editAgentId, serverId: editServerId })] =
        owner.editingDraftBackup() ?? EMPTY_DRAFT;
    const threads = { ...owner.threadDrafts() };
    const threadEdit = owner.threadQueueEdit();
    if (threadEdit) threads[threadEdit.draftKey] = threadEdit.backup;
    for (const [key, unsent] of Object.entries(owner.unsentDrafts())) {
      const draft = agents[key] ?? EMPTY_DRAFT;
      agents[key] = {
        ...draft,
        text: [...unsent.map((item) => item.text), draft.text].filter((text) => text.trim()).join("\n\n"),
        attachments: uniqueAttachments([...unsent.flatMap((item) => item.attachments), ...draft.attachments]),
      };
    }
    writeStoredComposerDrafts({ agents, channels: owner.channelDrafts(), threads });
  };
  createEffect(
    () =>
      [
        owner.drafts(),
        owner.channelDrafts(),
        owner.threadDrafts(),
        owner.editingAgentId(),
        owner.editingDraftBackup(),
        owner.threadQueueEdit(),
        owner.unsentDrafts(),
      ] as const,
    () => {
      timer ??= setTimeout(write, WRITE_DELAY_MS);
    },
    { defer: true },
  );
  const flush = () => {
    if (timer !== undefined) write();
  };
  window.addEventListener("pagehide", flush);
  onCleanup(() => {
    window.removeEventListener("pagehide", flush);
    flush();
  });
}

function readPreviousV2(): {
  agents: Record<string, StoredDraftV2>;
  channels: Record<string, StoredDraftV2>;
  threads: Record<string, StoredDraftV2>;
} {
  try {
    const value = JSON.parse(window.localStorage.getItem(COMPOSER_DRAFTS_STORAGE_KEY_V2) ?? "null");
    if (!isDynamicRecord(value)) return { agents: {}, channels: {}, threads: {} };
    return {
      agents: decodeV2Entries(value.agents),
      channels: decodeV2Entries(value.channels),
      threads: decodeV2Entries(value.threads),
    };
  } catch {
    return { agents: {}, channels: {}, threads: {} };
  }
}

function v2Drafts(
  drafts: Drafts,
  previous: Record<string, StoredDraftV2>,
  writerId: string,
  at: number,
): Record<string, StoredDraftV2> {
  const stored: Record<string, StoredDraftV2> = {};
  for (const [key, draft] of Object.entries(drafts)) {
    const text = rewriteAttachmentReferences(draft.text, () => null);
    if (!text.trim() && draft.attachments.length === 0) continue;
    const before = previous[key];
    const unchanged =
      before !== undefined &&
      before.text === text &&
      before.replyToMessageId === draft.replyToMessageId &&
      sameAttachments(before.attachments, draft.attachments);
    stored[key] = {
      text,
      attachments: draft.attachments,
      replyToMessageId: draft.replyToMessageId,
      updatedAt: unchanged ? before.updatedAt : at,
      writerId,
    };
  }
  return stored;
}

function sameAttachments(left: readonly DraftAttachment[], right: readonly DraftAttachment[]): boolean {
  return left.length === right.length && left.every((attachment, index) => attachment.id === right[index]?.id);
}

function uniqueAttachments(attachments: DraftAttachment[]): DraftAttachment[] {
  return [...new Map(attachments.map((attachment) => [attachment.id, attachment])).values()];
}

function decodeV2Entries(value: unknown): Record<string, StoredDraftV2> {
  if (!isDynamicRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, draft]): [string, StoredDraftV2][] => {
      if (!isDynamicRecord(draft) || !isString(draft.text)) return [];
      const attachments = Array.isArray(draft.attachments) ? draft.attachments.filter(isAttachmentSummary) : [];
      return [
        [
          key,
          {
            text: draft.text,
            attachments,
            replyToMessageId: isString(draft.replyToMessageId) ? draft.replyToMessageId : null,
            updatedAt: isNumber(draft.updatedAt) && Number.isSafeInteger(draft.updatedAt) ? draft.updatedAt : 0,
            writerId: isString(draft.writerId) && draft.writerId ? draft.writerId : "legacy",
          },
        ],
      ];
    }),
  );
}

function decodeDraftsV2(value: unknown, keepAttachments = true): Drafts {
  return Object.fromEntries(
    Object.entries(decodeV2Entries(value)).map(([key, draft]) => [key, draftOf(draft, keepAttachments)]),
  );
}

function draftOf(stored: StoredDraftV2, keepAttachments: boolean): ComposerDraft {
  const attachments = keepAttachments ? stored.attachments : [];
  return {
    text: keepAttachments
      ? stored.text
      : rewriteAttachmentReferences(stored.text, (reference) =>
          attachments.some((attachment) => attachment.id === reference.attachmentId) ? reference : null,
        ),
    attachments,
    replyToMessageId: stored.replyToMessageId,
  };
}

function storableDrafts(
  drafts: Drafts,
  keepAttachments = false,
): Record<string, { text: string; attachments?: DraftAttachment[] }> {
  return Object.fromEntries(
    Object.entries(drafts).flatMap(([key, draft]) => {
      const attachments = keepAttachments ? draft.attachments : [];
      const text = rewriteAttachmentReferences(draft.text, (reference) =>
        attachments.some((attachment) => attachment.id === reference.attachmentId) ? reference : null,
      );
      if (attachments.length > 0) return [[key, { text, attachments }]];
      return text.trim() ? [[key, { text }]] : [];
    }),
  );
}

function storableThreadDrafts(drafts: Drafts): Record<string, string> {
  return Object.fromEntries(Object.entries(storableDrafts(drafts)).map(([key, draft]) => [key, draft.text]));
}

function decodeDrafts(value: unknown, keepAttachments = false): Drafts {
  if (!isDynamicRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, draft]) =>
      isDynamicRecord(draft) && isString(draft.text)
        ? [
            [
              key,
              {
                text: draft.text,
                attachments:
                  keepAttachments && Array.isArray(draft.attachments)
                    ? draft.attachments.filter(isAttachmentSummary)
                    : [],
                replyToMessageId: null,
              },
            ],
          ]
        : [],
    ),
  );
}

function decodeThreadDrafts(value: unknown): Drafts {
  if (!isDynamicRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, text]) =>
      isString(text) ? [[key, { text, attachments: [], replyToMessageId: null }]] : [],
    ),
  );
}
