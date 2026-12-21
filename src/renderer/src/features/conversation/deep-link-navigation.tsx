import type { ConversationDeepLink } from "@openbot/contracts/conversation-links";
import { createEffect, onSettled } from "solid-js";
import { appPort } from "../../app-port";
import { useServerSelection } from "../servers/server-selection";
import { useServerSwitch } from "../servers/server-switch";
import { useServers } from "../servers/servers-context";
import { conversationLinkRequest, takeConversationLinkRequest } from "./conversation-link-actions";

const DUPLICATE_WINDOW_MS = 2_000;
let lastHandled: { signature: string; at: number } | undefined;

function signatureOf(link: ConversationDeepLink): string {
  switch (link.kind) {
    case "chat":
    case "agent":
      return `${link.kind}:${link.agentId}`;
    case "thread":
      return `thread:${link.threadKey}`;
    case "channel":
      return `channel:${link.channelId}`;
    case "message":
      return `message:${link.messageId}`;
  }
}

/**
 * Turns an `openbot://` conversation link into a selection in the workspace.
 * Pending selections survive a server switch, so a link that points at another
 * server is applied after `selectServer` finishes.
 */
export function DeepLinkBridge() {
  const { activeServerId } = useServers();
  const { selectServer } = useServerSelection();
  const {
    setPendingAgentSelection,
    setPendingThreadSelection,
    setPendingChannelSelection,
    setPendingMessageSelection,
  } = useServerSwitch();

  function apply(link: ConversationDeepLink): void {
    switch (link.kind) {
      case "chat":
      case "agent":
        setPendingAgentSelection(link.agentId);
        return;
      case "thread":
        if (!link.agentId) return;
        setPendingAgentSelection(link.agentId);
        setPendingThreadSelection({ agentId: link.agentId, threadId: link.threadKey });
        return;
      case "channel":
        setPendingChannelSelection(link.channelId);
        return;
      case "message":
        if (!link.agentId) return;
        if (link.threadKey) {
          setPendingAgentSelection(link.agentId);
          setPendingThreadSelection({ agentId: link.agentId, threadId: link.threadKey });
        }
        setPendingMessageSelection({
          serverId: link.serverId ?? activeServerId(),
          accountId: null,
          agentId: link.agentId,
          messageId: link.messageId,
        });
        return;
    }
  }

  async function handle(link: ConversationDeepLink): Promise<void> {
    const signature = signatureOf(link);
    const now = Date.now();
    if (lastHandled && lastHandled.signature === signature && now - lastHandled.at < DUPLICATE_WINDOW_MS) return;
    lastHandled = { signature, at: now };
    const targetServerId = "serverId" in link ? link.serverId : undefined;
    if (targetServerId && targetServerId !== activeServerId()) {
      const selected = await selectServer(targetServerId);
      if (!selected) return;
    }
    apply(link);
  }

  createEffect(conversationLinkRequest(), (request) => {
    if (!request) return;
    takeConversationLinkRequest(request.nonce);
    void handle(request.link);
  });

  onSettled(() => {
    const unsubscribe = appPort().onDeepLinkOpened((link) => {
      void handle(link);
    });
    void appPort()
      .takePendingDeepLink()
      .then((link) => {
        if (link) void handle(link);
      })
      .catch(() => undefined);
    return unsubscribe;
  });

  return null;
}
