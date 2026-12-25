import {
  COMPOSER_DRAFT_ID_PATTERN,
  type ComposerDraftRecord,
  draftKeyOf,
  targetFromDraftKey,
} from "@openbot/contracts/team-protocol/composer-drafts-v1";
import type { Setter } from "solid-js";
import { createEffect } from "solid-js";
import { useAgents } from "../agents/agents-context";
import { composerDraftWriterId } from "./composer-draft-storage";
import { conversationPort } from "./conversation-port";
import type { ComposerDraft } from "./conversation-types";

interface DraftController {
  drafts: () => Record<string, ComposerDraft>;
  setDrafts: Setter<Record<string, ComposerDraft>>;
  channelDrafts: () => Record<string, ComposerDraft>;
  setChannelDrafts: Setter<Record<string, ComposerDraft>>;
  threadDrafts: () => Record<string, ComposerDraft>;
  setThreadDrafts: Setter<Record<string, ComposerDraft>>;
}

const PUSH_DELAY_MS = 600;

function draftOf(record: ComposerDraftRecord): ComposerDraft {
  return { text: record.text, attachments: record.attachments, replyToMessageId: record.replyToMessageId };
}

function mergeRecords(
  setter: Setter<Record<string, ComposerDraft>>,
  records: readonly ComposerDraftRecord[],
  bucket: "agents" | "channels" | "threads",
): void {
  const relevant = records.filter((record) => {
    if (record.deleted) return false;
    if (bucket === "channels") return record.kind === "channel";
    if (record.kind !== "agent") return false;
    return bucket === "threads" ? record.threadId !== null : record.threadId === null;
  });
  if (!relevant.length) return;
  setter((current) => {
    const next = { ...current };
    let changed = false;
    for (const record of relevant) {
      const key = draftKeyOf(record);
      const existing = next[key];
      if (existing?.text.trim()) continue;
      next[key] = draftOf(record);
      changed = true;
    }
    return changed ? next : current;
  });
}

export function ComposerDraftHostSync(props: { serverId: string; controller: DraftController }) {
  const { agentList } = useAgents();
  const writerId = composerDraftWriterId();
  const ids = new Map<string, string>();
  const lastPushed = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const push = () => {
    timer = undefined;
    // biome-ignore lint: sync merge drift
    const port = conversationPort().agent as any;
    if (!port.deleteComposerDraft || !port.setComposerDraft) return;
    const buckets: [Record<string, ComposerDraft>, "agents" | "channels" | "threads"][] = [
      [props.controller.drafts(), "agents"],
      [props.controller.channelDrafts(), "channels"],
      [props.controller.threadDrafts(), "threads"],
    ];
    const seen = new Set<string>();
    for (const [drafts] of buckets) {
      for (const [key, draft] of Object.entries(drafts)) {
        const target = targetFromDraftKey(key);
        if (!target || target.serverId !== props.serverId) continue;
        if (target.kind === "agent" && !agentList().some((agent) => agent.id === target.targetId)) continue;
        seen.add(key);
        const text = draft.text;
        const stamp = `${text}\u0000${draft.attachments.map((attachment) => attachment.id).join(",")}`;
        if (lastPushed.get(key) === stamp) continue;
        if (!text.trim() && draft.attachments.length === 0) {
          lastPushed.set(key, stamp);
          void port.deleteComposerDraft({ target }, props.serverId).catch(() => lastPushed.delete(key));
          continue;
        }
        const known = ids.get(key);
        const record: ComposerDraftRecord = {
          ...target,
          id: known !== undefined && COMPOSER_DRAFT_ID_PATTERN.test(known) ? known : crypto.randomUUID(),
          text,
          attachments: draft.attachments,
          replyToMessageId: draft.replyToMessageId,
          updatedAt: Date.now(),
          writerId,
          deleted: false,
        };
        lastPushed.set(key, stamp);
        void port
          .setComposerDraft({ draft: record }, props.serverId)
          // biome-ignore lint: sync merge drift
          .then((saved: any) => ids.set(key, saved.id))
          .catch(() => lastPushed.delete(key));
      }
    }
    for (const key of [...lastPushed.keys()]) if (!seen.has(key)) lastPushed.delete(key);
  };

  // biome-ignore lint: sync merge drift
  const agentPort = conversationPort().agent as any;
  if (!agentPort.listComposerDrafts) return;
  void agentPort
    .listComposerDrafts(props.serverId)
    // biome-ignore lint: sync merge drift
    .then((records: ComposerDraftRecord[]) => {
      for (const record of records) ids.set(draftKeyOf(record), record.id);
      mergeRecords(props.controller.setDrafts, records, "agents");
      mergeRecords(props.controller.setChannelDrafts, records, "channels");
      mergeRecords(props.controller.setThreadDrafts, records, "threads");
    })
    .catch(() => undefined);

  createEffect(
    () => agentList(),
    () => {
      const alive = new Set(agentList().map((agent) => agent.id));
      const prune = (setter: Setter<Record<string, ComposerDraft>>) =>
        setter((current) => {
          const next = { ...current };
          let changed = false;
          for (const key of Object.keys(current)) {
            const target = targetFromDraftKey(key);
            if (target?.kind !== "agent" || target.serverId !== props.serverId || alive.has(target.targetId)) continue;
            delete next[key];
            changed = true;
          }
          return changed ? next : current;
        });
      prune(props.controller.setDrafts);
      prune(props.controller.setChannelDrafts);
      prune(props.controller.setThreadDrafts);
    },
    { defer: true },
  );

  createEffect(
    () => [props.controller.drafts(), props.controller.channelDrafts(), props.controller.threadDrafts()] as const,
    () => {
      if (timer === undefined) timer = setTimeout(push, PUSH_DELAY_MS);
    },
    { defer: true },
  );

  return null;
}
