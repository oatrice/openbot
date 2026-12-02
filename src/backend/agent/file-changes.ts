import { isAbsolute, relative, resolve } from "node:path";
import {
  CONVERSATION_FILE_CHANGES_LIMIT,
  type ConversationFileChange,
  type ConversationFileChangeKind,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { getArray, getRecord, getString, type ThreadItem } from "../protocol";
import { toolUsage } from "./thread-items";

export interface TurnFileChangesSnapshot {
  total: number;
  files: ConversationFileChange[];
}

interface AccumulatedChange {
  path: string;
  kind: ConversationFileChangeKind;
  additions?: number | undefined;
  deletions?: number | undefined;
  outside?: true | undefined;
}

export class TurnFileChanges {
  readonly #turns = new Map<string, Map<string, AccumulatedChange>>();

  begin(turnId: string): void {
    this.#turns.set(turnId, new Map());
  }

  observe(
    turnId: string,
    item: ThreadItem,
    workspacePath: string | undefined,
    completed: boolean,
  ): TurnFileChangesSnapshot | null {
    if (!completed) return null;
    const status = getString(item, "status");
    if (status === "failed" || status === "declined" || status === "interrupted" || status === "cancelled") return null;
    if (toolUsage(item)?.kind !== "file_change") return null;
    const changes = fileChangesFromItem(item);
    if (changes.length === 0) return null;
    const map = this.#turns.get(turnId) ?? new Map<string, AccumulatedChange>();
    this.#turns.set(turnId, map);
    for (const change of changes) {
      const normalized = workspaceChangePath(workspacePath, change.path);
      const existing = map.get(normalized.path);
      map.set(normalized.path, {
        path: normalized.path,
        kind: change.kind,
        additions: sum(existing?.additions, change.additions),
        deletions: sum(existing?.deletions, change.deletions),
        ...(normalized.outside || existing?.outside ? { outside: true as const } : {}),
      });
    }
    return this.snapshot(turnId);
  }

  snapshot(turnId: string): TurnFileChangesSnapshot | null {
    const map = this.#turns.get(turnId);
    if (!map || map.size === 0) return null;
    const files = [...map.values()].slice(0, CONVERSATION_FILE_CHANGES_LIMIT).map((change) => ({
      path: change.path,
      kind: change.kind,
      ...(change.additions === undefined ? {} : { additions: change.additions }),
      ...(change.deletions === undefined ? {} : { deletions: change.deletions }),
      ...(change.outside ? { outside: true as const } : {}),
    }));
    return { total: map.size, files };
  }

  take(turnId: string): TurnFileChangesSnapshot | null {
    const snapshot = this.snapshot(turnId);
    this.#turns.delete(turnId);
    return snapshot;
  }

  drop(turnId: string): void {
    this.#turns.delete(turnId);
  }

  clear(): void {
    this.#turns.clear();
  }
}

export function fileChangesFromItem(item: ThreadItem): ConversationFileChange[] {
  const direct = getArray(item, "fileChanges").flatMap((change): ConversationFileChange[] => {
    const path = getString(change, "path");
    const kind = fileChangeKind(getString(change, "kind"));
    if (!path || !kind) return [];
    return [
      {
        path,
        kind,
        ...(numberField(change, "additions") === undefined ? {} : { additions: numberField(change, "additions") }),
        ...(numberField(change, "deletions") === undefined ? {} : { deletions: numberField(change, "deletions") }),
      },
    ];
  });
  if (direct.length > 0) return direct;
  if (item.type !== "fileChange") return [];
  return getArray(item, "changes").flatMap((change): ConversationFileChange[] => {
    const path = getString(change, "path");
    if (!path) return [];
    const kind = fileChangeKind(getString(getRecord(change, "kind"), "type")) ?? "update";
    const counts = diffLineCounts(getString(change, "diff") ?? getString(change, "content") ?? "");
    return [{ path, kind, ...counts }];
  });
}

export function workspaceChangePath(workspacePath: string | undefined, path: string): { path: string; outside?: true } {
  const written = path.replaceAll("\\", "/");
  if (!workspacePath) return isAbsolute(path) ? { path: written, outside: true } : { path: written };
  const root = workspacePath.replaceAll("\\", "/");
  const absolute = isAbsolute(path) ? path : resolve(root, path);
  const nested = relative(root, absolute).replaceAll("\\", "/");
  if (nested.length > 0 && nested !== ".." && !nested.startsWith("../") && !isAbsolute(nested)) return { path: nested };
  return { path: absolute.replaceAll("\\", "/"), outside: true };
}

export function diffLineCounts(diff: string): { additions?: number; deletions?: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("@@")) continue;
    if (line.startsWith("+")) additions += 1;
    else if (line.startsWith("-")) deletions += 1;
  }
  return additions + deletions > 0 ? { additions, deletions } : {};
}

function fileChangeKind(value: string | null): ConversationFileChangeKind | null {
  if (value === "add" || value === "create" || value === "created") return "add";
  if (value === "delete" || value === "remove" || value === "deleted") return "delete";
  if (value === "move" || value === "rename" || value === "moved") return "move";
  if (value === "update" || value === "edit" || value === "modified") return "update";
  return null;
}

function numberField(value: unknown, field: string): number | undefined {
  if (!isDynamicRecord(value)) return undefined;
  const item = value[field];
  return typeof item === "number" && Number.isFinite(item) && item >= 0 ? item : undefined;
}

function sum(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return left + right;
}
