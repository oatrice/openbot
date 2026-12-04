import { INPUT_LIMITS } from "../input-limits";
import { type AttachmentSummary, isAttachmentSummary } from "../ipc-attachments";
import { isDynamicRecord, isNumber, isString } from "../runtime-values";
import {
  type AdminDecoder,
  adminRoute,
  boolean,
  count,
  empty,
  fields,
  identifier,
  list,
  nullable,
  type OptionalRouteCodec,
  oneOf,
  string,
} from "./admin-wire";

export const COMPOSER_DRAFTS_CAPABILITY = "composer-drafts-v1";

export const COMPOSER_DRAFTS_ROUTES = {
  read: "/v1/composer-drafts",
  set: "/v1/composer-drafts/set",
  batch: "/v1/composer-drafts/batch",
  delete: "/v1/composer-drafts/delete",
  deleteAll: "/v1/composer-drafts/delete-all",
} as const;

export const COMPOSER_DRAFTS_LIMITS = {
  drafts: 500,
  tombstones: 2_000,
  batchItems: 50,
  batchBytes: 512 * 1024,
  textBytes: 64 * 1024,
  memberBytes: 32 * 1024 * 1024,
  id: 64,
  writerId: 128,
} as const;

export type ComposerDraftKind = "agent" | "channel";

export interface ComposerDraftTarget {
  kind: ComposerDraftKind;
  serverId: string;
  targetId: string;
  threadId: string | null;
}

export interface ComposerDraftRecord extends ComposerDraftTarget {
  id: string;
  text: string;
  attachments: AttachmentSummary[];
  replyToMessageId: string | null;
  updatedAt: number;
  writerId: string;
  deleted: boolean;
}

export const COMPOSER_DRAFT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;

export function isComposerDraftId(value: unknown): value is string {
  return isString(value) && COMPOSER_DRAFT_ID_PATTERN.test(value);
}

export function composerDraftTextBytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export function isComposerDraftTarget(value: unknown): value is ComposerDraftTarget {
  return (
    isDynamicRecord(value) &&
    (value.kind === "agent" || value.kind === "channel") &&
    isString(value.serverId) &&
    value.serverId.length > 0 &&
    isString(value.targetId) &&
    value.targetId.length > 0 &&
    (value.threadId === null || isString(value.threadId))
  );
}

export function isComposerDraftRecord(value: unknown): value is ComposerDraftRecord {
  if (!isDynamicRecord(value)) return false;
  const attachments = value.attachments;
  return (
    isComposerDraftTarget(value) &&
    isComposerDraftId(value.id) &&
    isString(value.text) &&
    composerDraftTextBytes(value.text) <= COMPOSER_DRAFTS_LIMITS.textBytes &&
    Array.isArray(attachments) &&
    attachments.length <= INPUT_LIMITS.attachments &&
    attachments.every(isAttachmentSummary) &&
    (value.replyToMessageId === null || isString(value.replyToMessageId)) &&
    isNumber(value.updatedAt) &&
    Number.isSafeInteger(value.updatedAt) &&
    value.updatedAt >= 0 &&
    isString(value.writerId) &&
    value.writerId.length > 0 &&
    typeof value.deleted === "boolean"
  );
}

export function draftKeyOf(target: ComposerDraftTarget): string {
  const base = `${target.kind}:${encodeURIComponent(target.serverId)}:${encodeURIComponent(target.targetId)}`;
  return target.threadId === null ? base : `${base}:thread:${encodeURIComponent(target.threadId)}`;
}

export function targetFromDraftKey(key: string): ComposerDraftTarget | null {
  const [kind, serverId, targetId, marker, threadId] = key.split(":");
  if ((kind !== "agent" && kind !== "channel") || !serverId || !targetId) return null;
  if (marker !== undefined && (marker !== "thread" || threadId === undefined)) return null;
  return {
    kind,
    serverId: decodeURIComponent(serverId),
    targetId: decodeURIComponent(targetId),
    threadId: threadId === undefined ? null : decodeURIComponent(threadId),
  };
}

export function targetFromLegacy(bucket: "agents" | "channels" | "threads", legacyKey: string): ComposerDraftTarget {
  const separator = legacyKey.indexOf("\0");
  const threadId = bucket === "threads" && separator >= 0 ? legacyKey.slice(separator + 1) : null;
  const head = bucket === "threads" ? (separator >= 0 ? legacyKey.slice(0, separator) : legacyKey) : legacyKey;
  const split = head.indexOf(":");
  const kind: ComposerDraftKind = bucket === "channels" ? "channel" : "agent";
  if (split <= 0) return { kind, serverId: "local", targetId: head, threadId };
  return { kind, serverId: head.slice(0, split), targetId: head.slice(split + 1), threadId };
}

export function draftWins(candidate: ComposerDraftRecord, current: ComposerDraftRecord): boolean {
  if (candidate.updatedAt !== current.updatedAt) return candidate.updatedAt > current.updatedAt;
  return candidate.writerId > current.writerId;
}

export interface SetComposerDraftInput {
  draft: ComposerDraftRecord;
}

export interface DeleteComposerDraftInput {
  id?: string;
  target?: ComposerDraftTarget;
}

export function parseSetComposerDraftInput(value: unknown): SetComposerDraftInput {
  if (!isDynamicRecord(value) || !isComposerDraftRecord(value.draft)) throw new Error("Invalid composer draft input.");
  return { draft: value.draft };
}

export function parseDeleteComposerDraftInput(value: unknown): DeleteComposerDraftInput {
  if (!isDynamicRecord(value)) throw new Error("Invalid composer draft delete input.");
  const id = value.id;
  const target = value.target;
  if (isString(id) && isComposerDraftId(id)) return { id };
  if (isComposerDraftTarget(target)) return { target };
  throw new Error("Invalid composer draft delete input.");
}

const draftIdDecoder: AdminDecoder = (value) => {
  if (!isComposerDraftId(value)) throw new Error("Invalid composer draft id.");
  return value;
};

const draftTextDecoder: AdminDecoder = (value) => {
  if (!isString(value) || value.length > INPUT_LIMITS.messageText) throw new Error("Invalid composer draft text.");
  return value;
};

const attachmentDecoder: AdminDecoder = (value) => {
  if (!isAttachmentSummary(value)) throw new Error("Invalid composer draft attachment.");
  return {
    id: value.id,
    name: value.name,
    size: value.size,
    kind: value.kind,
    mimeType: value.mimeType,
    previewKind: value.previewKind,
    previewUrl: value.previewUrl,
    ...(value.width === undefined ? {} : { width: value.width }),
    ...(value.height === undefined ? {} : { height: value.height }),
  };
};

const attachmentsDecoder = list(attachmentDecoder, INPUT_LIMITS.attachments);

const targetDecoder: AdminDecoder = fields({
  kind: oneOf("agent", "channel"),
  serverId: identifier,
  targetId: identifier,
  threadId: nullable(identifier),
});

const recordDecoder: AdminDecoder = fields({
  id: draftIdDecoder,
  kind: oneOf("agent", "channel"),
  serverId: identifier,
  targetId: identifier,
  threadId: nullable(identifier),
  text: draftTextDecoder,
  attachments: attachmentsDecoder,
  replyToMessageId: nullable(identifier),
  updatedAt: count,
  writerId: string(COMPOSER_DRAFTS_LIMITS.writerId),
  deleted: boolean,
});

const draftListDecoder = (maximum: number): AdminDecoder => list(recordDecoder, maximum);
const draftsResponse = fields({
  drafts: draftListDecoder(COMPOSER_DRAFTS_LIMITS.drafts + COMPOSER_DRAFTS_LIMITS.tombstones),
});
const singleDraftResponse = fields({ draft: recordDecoder });

export const COMPOSER_DRAFTS_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [COMPOSER_DRAFTS_ROUTES.read, adminRoute(empty, draftsResponse)],
  [COMPOSER_DRAFTS_ROUTES.set, adminRoute(fields({ draft: recordDecoder }), singleDraftResponse)],
  [
    COMPOSER_DRAFTS_ROUTES.batch,
    adminRoute(fields({ drafts: draftListDecoder(COMPOSER_DRAFTS_LIMITS.batchItems) }), draftsResponse),
  ],
  [
    COMPOSER_DRAFTS_ROUTES.delete,
    adminRoute(fields({}, { id: draftIdDecoder, target: targetDecoder }), fields({ deleted: boolean })),
  ],
  [COMPOSER_DRAFTS_ROUTES.deleteAll, adminRoute(empty, fields({ deleted: count }))],
]);
