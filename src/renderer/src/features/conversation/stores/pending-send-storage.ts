import { isAttachmentSummary } from "@openbot/contracts/ipc";
import { isBoolean, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import type { ComposerDraft } from "../conversation-types";
import type { PendingSend } from "./pending-send-store";

const STORAGE_KEY = "openbot:pending-sends:v1";

type StoredQueues = Record<string, PendingSend[]>;

function isDraft(value: unknown): value is ComposerDraft {
  return (
    isDynamicRecord(value) &&
    isString(value.text) &&
    Array.isArray(value.attachments) &&
    value.attachments.every(isAttachmentSummary) &&
    (value.replyToMessageId === null || isString(value.replyToMessageId))
  );
}

function isState(value: unknown): value is PendingSend["state"] {
  return value === "waiting" || value === "sending" || value === "failed" || value === "sent";
}

function isStoredSend(value: unknown): value is PendingSend {
  if (!isDynamicRecord(value)) return false;
  if (!isString(value.clientMessageId) || !isDraft(value.draft) || !isString(value.text)) return false;
  if (!isString(value.createdAt) || !isState(value.state)) return false;
  if (!(value.messageId === null || isString(value.messageId))) return false;
  if (!(value.error === null || isString(value.error))) return false;
  if (!(value.errorReference === null || isString(value.errorReference))) return false;
  if (!isBoolean(value.retrySafe) || !isBoolean(value.unconfirmed)) return false;
  if (!(value.voiceRecordingDraftId === null || isString(value.voiceRecordingDraftId))) return false;
  if (!isBoolean(value.spoken) || !isBoolean(value.queued) || !isBoolean(value.sentDuringWelcome)) return false;
  if (!isBoolean(value.late) || !isBoolean(value.starting)) return false;
  return true;
}

function restoreSend(send: PendingSend): PendingSend {
  // A reload interrupts in-flight delivery. Never auto-resume an ambiguous send.
  if (send.state === "waiting" || send.state === "sending") {
    return {
      ...send,
      state: "failed",
      // "waiting" never left the client; "sending" may have reached the server.
      unconfirmed: send.state === "sending",
      retrySafe: send.state === "sending" ? false : send.retrySafe,
      starting: false,
    };
  }
  // A sent row without a message id cannot be reconciled; keep it visible.
  if (send.state === "sent" && !send.messageId) {
    return { ...send, state: "failed", unconfirmed: true, retrySafe: false, starting: false };
  }
  return { ...send, starting: false };
}

export function loadStoredPendingSends(): StoredQueues {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const value = JSON.parse(raw);
    if (!isDynamicRecord(value) || !isDynamicRecord(value.queues)) return {};
    const queues: StoredQueues = {};
    for (const [key, queue] of Object.entries(value.queues)) {
      if (!Array.isArray(queue)) continue;
      const restored = queue.filter(isStoredSend).map(restoreSend);
      if (restored.length > 0) queues[key] = restored;
    }
    return queues;
  } catch {
    return {};
  }
}

function storableDraft(draft: ComposerDraft): ComposerDraft {
  return {
    text: draft.text,
    attachments: draft.attachments.filter(isAttachmentSummary),
    replyToMessageId: draft.replyToMessageId,
  };
}

function storableSend(send: PendingSend): PendingSend {
  return { ...send, draft: storableDraft(send.draft) };
}

function storableQueues(queues: ReadonlyMap<string, readonly PendingSend[]>): StoredQueues {
  const out: StoredQueues = {};
  for (const [key, queue] of queues) {
    if (queue.length > 0) out[key] = queue.map(storableSend);
  }
  return out;
}

export function scheduleWritePendingSends(queues: ReadonlyMap<string, readonly PendingSend[]>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, queues: storableQueues(queues) }));
  } catch {
    // Ignore storage quota / privacy mode failures; in-memory queue still works.
  }
}

export function flushPendingSendsWrite(queues: ReadonlyMap<string, readonly PendingSend[]>): void {
  scheduleWritePendingSends(queues);
}

export function clearStoredPendingSends(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {}
}
