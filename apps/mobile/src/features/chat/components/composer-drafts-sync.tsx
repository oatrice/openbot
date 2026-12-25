import {
  COMPOSER_DRAFT_ID_PATTERN,
  type ComposerDraftRecord,
  targetFromDraftKey,
} from "@openbot/contracts/team-protocol/composer-drafts-v1";
import * as Crypto from "expo-crypto";
import { useEffect } from "react";
import { useMobileSession } from "@/features/auth/context/mobile-session-context";
import { useMobileWorkspaceReader } from "@/features/workspace/context/workspace-store";
import { assignComposerDraftId, exportComposerDrafts, subscribeComposerDrafts } from "../model/composer-drafts";

const PUSH_DELAY_MS = 1_000;
const writerId = Crypto.randomUUID();

export function ComposerDraftsSync() {
  const { session } = useMobileSession();
  const workspace = useMobileWorkspaceReader();
  useEffect(() => {
    if (!session) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pushed = new Map<string, string>();
    const push = () => {
      timer = undefined;
      for (const entry of exportComposerDrafts()) {
        const target = targetFromDraftKey(entry.key);
        if (!target) continue;
        const previous = pushed.get(entry.key);
        if (previous === `${entry.text}\u0000${entry.updatedAt}`) continue;
        if (!(workspace() as any).canSyncComposerDrafts(entry.serverId)) continue;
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
        const ws: any = workspace() as any;
        if (typeof ws.setComposerDraft !== "function") return;
        void ws.setComposerDraft(record, entry.serverId)
          .then((saved: any) => {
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
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [session, workspace]);
  return null;
}
