import { INPUT_LIMITS } from "./input-limits";
import { isBoundedString, isFiniteNumber } from "./ipc-bounded-values";
import { isDynamicRecord } from "./runtime-values";

export const CONVERSATION_FILE_CHANGE_KINDS = ["add", "update", "delete", "move"] as const;
export type ConversationFileChangeKind = (typeof CONVERSATION_FILE_CHANGE_KINDS)[number];

export const CONVERSATION_FILE_CHANGES_LIMIT = 50;

export interface ConversationFileChange {
  path: string;
  kind: ConversationFileChangeKind;
  additions?: number | undefined;
  deletions?: number | undefined;
  outside?: true | undefined;
}

export interface ConversationFileChanges {
  total: number;
  files: ConversationFileChange[];
}

export function isConversationFileChangeKind(value: unknown): value is ConversationFileChangeKind {
  return value === "add" || value === "update" || value === "delete" || value === "move";
}

export function isConversationFileChange(value: unknown): value is ConversationFileChange {
  return (
    isDynamicRecord(value) &&
    isBoundedString(value.path, INPUT_LIMITS.path) &&
    value.path.length > 0 &&
    isConversationFileChangeKind(value.kind) &&
    (value.additions === undefined || (isFiniteNumber(value.additions) && value.additions >= 0)) &&
    (value.deletions === undefined || (isFiniteNumber(value.deletions) && value.deletions >= 0)) &&
    (value.outside === undefined || value.outside === true)
  );
}

export function isConversationFileChanges(value: unknown): value is ConversationFileChanges {
  return (
    isDynamicRecord(value) &&
    isFiniteNumber(value.total) &&
    Number.isInteger(value.total) &&
    value.total >= 0 &&
    Array.isArray(value.files) &&
    value.files.length <= CONVERSATION_FILE_CHANGES_LIMIT &&
    value.files.every(isConversationFileChange)
  );
}
