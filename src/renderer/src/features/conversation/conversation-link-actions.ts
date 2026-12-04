import {
  type ConversationDeepLink,
  conversationDeepLinkUrl,
  isConversationDeepLinkId,
  parseConversationLink,
} from "@openbot/contracts/conversation-links";
import { DRAFT_THREAD_ID, MAIN_THREAD_ID } from "@openbot/ui/features/conversation/threads/thread-types";
import { currentText } from "@openbot/ui/text";
import { createSignal } from "solid-js";
import { actionToast } from "../../action-toast";
import { writeClipboardText } from "../../clipboard";

/** A real thread key, or undefined for the main thread and the unsent draft. */
export function threadKeyForLink(threadId: string | null | undefined): string | undefined {
  return threadId === null || threadId === undefined || threadId === MAIN_THREAD_ID || threadId === DRAFT_THREAD_ID
    ? undefined
    : threadId;
}

export function threadDeepLink(input: {
  agentId: string;
  serverId?: string | undefined;
  threadId: string | null | undefined;
}): string | null {
  const threadKey = threadKeyForLink(input.threadId);
  const link: ConversationDeepLink = threadKey
    ? {
        kind: "thread",
        threadKey,
        agentId: input.agentId,
        ...(input.serverId === undefined ? {} : { serverId: input.serverId }),
      }
    : {
        kind: "chat",
        agentId: input.agentId,
        ...(input.serverId === undefined ? {} : { serverId: input.serverId }),
      };
  if (!isConversationDeepLinkId(input.agentId)) return null;
  if (threadKey !== undefined && !isConversationDeepLinkId(threadKey)) return null;
  try {
    return conversationDeepLinkUrl(link);
  } catch {
    return null;
  }
}

export async function copyThreadDeepLink(input: {
  agentId: string;
  serverId?: string | undefined;
  threadId: string | null | undefined;
}): Promise<boolean> {
  const url = threadDeepLink(input);
  if (!url) return false;
  try {
    await writeClipboardText(url);
    actionToast.success(currentText().t("common.copied"));
    return true;
  } catch {
    actionToast.error(currentText().t("app.clipboard.copyFailed"));
    return false;
  }
}

const [requestedConversationLink, setRequestedConversationLink] = createSignal<{
  link: ConversationDeepLink;
  nonce: number;
} | null>(null);
let requestNonce = 0;

/** Routes a link typed or pasted in a message through the in-app navigator. */
export function requestConversationLink(link: ConversationDeepLink): void {
  requestNonce += 1;
  setRequestedConversationLink({ link, nonce: requestNonce });
}

export function conversationLinkRequest() {
  return requestedConversationLink;
}

export function takeConversationLinkRequest(nonce: number): void {
  setRequestedConversationLink((current) => (current?.nonce === nonce ? null : current));
}

export function conversationLinkFromUrl(url: string): ConversationDeepLink | null {
  return parseConversationLink(url);
}
