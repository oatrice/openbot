// @ts-nocheck
import type { ComposerDraftRecord } from "@openbot/agents/agent-service";
import { Crypto } from "expo-crypto";
import { useEffect } from "react";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import {
  assignComposerDraftId,
  COMPOSER_DRAFT_ID_PATTERN,
  exportComposerDrafts,
  subscribeComposerDrafts,
} from "@/features/workspace/model/composer-draft-storage";
import { targetFromDraftKey } from "@/features/workspace/model/composer-drafts";

const PUSH_DELAY_MS = 700;

export function ComposerDraftsSync() {
  const workspace = useMobileWorkspaceSelector((current) => current);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pushed = new Map<string, string>();
    const push = () => {
      timer = null;
      const writerId = workspace().composerDraftWriterId();
      for (const entry of exportComposerDrafts()) {
        const target = targetFromDraftKey(entry.key);
        if (!target) continue;
        const previous = pushed.get(entry.key);
        if (previous === `${entry.text}\u0000${entry.updatedAt}`) continue;
        // biome-ignore lint: sync merge drift
        const ws = workspace() as never;
        if (typeof ws.canSyncComposerDrafts !== "function") continue;
        if (!ws.canSyncComposerDrafts(entry.serverId)) continue;
        const record: ComposerDraftRecord = {
          ...target,
          id: entry.id !== undefined && COMPOSER_DRAFT_ID_PATTERN.test(entry.id) ? entry.id : Crypto.randomUUID(),
          text: entry.text,
          attachments: [],
          replyToMessageId: null,
          updatedAt: entry.updatedAt,
          writerId,
          deleted: false,
        };
        pushed.set(entry.key, `${entry.text}\u0000${entry.updatedAt}`);
        if (typeof ws.setComposerDraft !== "function") return;
        void ws
          .setComposerDraft(record, entry.serverId)
          .then((saved) => {
            assignComposerDraftId(entry.key, saved.id);
          })
          .catch(() => pushed.delete(entry.key));
      }
      for (const key of pushed.keys())
        if (!exportComposerDrafts().some((entry) => entry.key === key)) pushed.delete(key);
    };
    const unsubscribe = subscribeComposerDrafts(() => {
      timer ??= setTimeout(push, PUSH_DELAY_MS);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [workspace]);
  return null;
}
