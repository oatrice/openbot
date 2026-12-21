import type { ComposerDraftRecord } from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { draftKeyOf } from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { type SetStateAction, useCallback } from "react";
import { create } from "zustand";
import { outboxChatKey } from "./outbox";

export type ChatDraftTarget = Parameters<typeof outboxChatKey>[0];

export interface ComposerDraftEntry {
  serverId: string;
  text: string;
  updatedAt: number;
  id?: string;
}

const useComposerDrafts = create<{ drafts: Readonly<Record<string, ComposerDraftEntry>> }>(() => ({ drafts: {} }));

function writeDraft({ serverId }: ChatDraftTarget, key: string, value: SetStateAction<string>): void {
  useComposerDrafts.setState(({ drafts }) => {
    const current = drafts[key]?.text ?? "";
    const text = typeof value === "function" ? value(current) : value;
    if (text === current) return {};
    const { [key]: _previous, ...rest } = drafts;
    const id = drafts[key]?.id;
    return {
      drafts: text ? { ...rest, [key]: { serverId, text, updatedAt: Date.now(), ...(id ? { id } : {}) } } : rest,
    };
  });
}

export function useComposerDraftSetter(chat: ChatDraftTarget): (value: SetStateAction<string>) => void {
  const key = outboxChatKey(chat);
  const { kind, serverId, id } = chat;
  return useCallback(
    (value: SetStateAction<string>) => writeDraft({ kind, serverId, id }, key, value),
    [key, kind, serverId, id],
  );
}

export function useComposerDraftText(chat: ChatDraftTarget): string {
  const key = outboxChatKey(chat);
  return useComposerDrafts((state) => state.drafts[key]?.text ?? "");
}

export function appendComposerDraft(chat: ChatDraftTarget, text: string): void {
  writeDraft(chat, outboxChatKey(chat), (current) => (current.trim() ? `${current.trimEnd()}\n${text}` : text));
}

export function getComposerDraft(chat: ChatDraftTarget): string {
  return useComposerDrafts.getState().drafts[outboxChatKey(chat)]?.text ?? "";
}

export function deleteServerDrafts(serverIds: ReadonlySet<string>): void {
  useComposerDrafts.setState(({ drafts }) => {
    const kept = Object.entries(drafts).filter(([, draft]) => !serverIds.has(draft.serverId));
    return kept.length === Object.keys(drafts).length ? {} : { drafts: Object.fromEntries(kept) };
  });
}

export function deleteComposerDrafts(): void {
  useComposerDrafts.setState({ drafts: {} });
}

// v0.88 session-context compatibility: the fork persists drafts per account in
// composer-draft-persistence, so these only reset the in-memory store.
export function openAccountComposerDrafts(_account: string | null): void {
  useComposerDrafts.setState({ drafts: {} });
}

export function deleteSavedComposerDrafts(): void {
  useComposerDrafts.setState({ drafts: {} });
}

export function exportComposerDrafts(): ({ key: string } & ComposerDraftEntry)[] {
  return Object.entries(useComposerDrafts.getState().drafts).map(([key, draft]) => ({ key, ...draft }));
}

export function hydrateComposerDrafts(entries: readonly ({ key: string } & ComposerDraftEntry)[]): void {
  if (!entries.length) return;
  useComposerDrafts.setState(({ drafts }) => {
    const next = { ...drafts };
    let changed = false;
    for (const entry of entries) {
      if (next[entry.key]) continue;
      if (!entry.text) continue;
      next[entry.key] = {
        serverId: entry.serverId,
        text: entry.text,
        updatedAt: entry.updatedAt,
        ...(entry.id ? { id: entry.id } : {}),
      };
      changed = true;
    }
    return changed ? { drafts: next } : {};
  });
}

export function mergeComposerDrafts(records: readonly ComposerDraftRecord[]): void {
  if (!records.length) return;
  useComposerDrafts.setState(({ drafts }) => {
    const next = { ...drafts };
    let changed = false;
    for (const record of records) {
      const key = draftKeyOf(record);
      const current = next[key];
      if (record.deleted) {
        if (!current) continue;
        delete next[key];
        changed = true;
        continue;
      }
      if (current && current.updatedAt > record.updatedAt) continue;
      if (!record.text) continue;
      if (current?.text === record.text && current.updatedAt === record.updatedAt) continue;
      next[key] = { serverId: record.serverId, text: record.text, updatedAt: record.updatedAt, id: record.id };
      changed = true;
    }
    return changed ? { drafts: next } : {};
  });
}

export function reconcileComposerDrafts(serverId: string, records: readonly ComposerDraftRecord[]): void {
  mergeComposerDrafts(records);
  const known = new Set(records.map((record) => record.id));
  useComposerDrafts.setState(({ drafts }) => {
    const next = { ...drafts };
    let changed = false;
    for (const [key, draft] of Object.entries(drafts)) {
      if (draft.serverId !== serverId || draft.id === undefined || known.has(draft.id)) continue;
      delete next[key];
      changed = true;
    }
    return changed ? { drafts: next } : {};
  });
}

export function draftEntries(): readonly ({ key: string } & ComposerDraftEntry)[] {
  return exportComposerDrafts();
}

export function assignComposerDraftId(key: string, id: string): void {
  useComposerDrafts.setState(({ drafts }) => {
    const current = drafts[key];
    if (!current || current.id === id) return {};
    return { drafts: { ...drafts, [key]: { ...current, id } } };
  });
}

export function subscribeComposerDrafts(listener: () => void): () => void {
  return useComposerDrafts.subscribe(listener);
}
