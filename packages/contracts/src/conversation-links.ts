export const OPENBOT_CONVERSATION_HOSTS = {
  chat: "chat",
  thread: "thread",
  channel: "channel",
  agent: "agent",
  message: "message",
} as const;

export type ConversationDeepLinkKind = keyof typeof OPENBOT_CONVERSATION_HOSTS;

export type ConversationDeepLink =
  | { kind: "chat"; agentId: string; serverId?: string; threadKey?: string }
  | { kind: "thread"; threadKey: string; agentId?: string; serverId?: string }
  | { kind: "channel"; channelId: string; serverId?: string }
  | { kind: "agent"; agentId: string; serverId?: string }
  | { kind: "message"; messageId: string; agentId?: string; serverId?: string; threadKey?: string };

const CONVERSATION_DEEP_LINK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

const KINDS = new Set<string>(Object.keys(OPENBOT_CONVERSATION_HOSTS));

const SEARCH_PARAMETERS = {
  agentId: "agent",
  serverId: "server",
  threadKey: "thread",
} as const;

export function isConversationDeepLinkKind(value: string): value is ConversationDeepLinkKind {
  return KINDS.has(value);
}

export function isConversationDeepLinkId(value: string): boolean {
  return CONVERSATION_DEEP_LINK_ID_PATTERN.test(value);
}

function assertDeepLinkId(value: string): void {
  if (!isConversationDeepLinkId(value)) throw new Error("The OpenBot conversation link is invalid.");
}

function requiredId(link: ConversationDeepLink): string {
  switch (link.kind) {
    case "chat":
    case "agent":
      return link.agentId;
    case "thread":
      return link.threadKey;
    case "channel":
      return link.channelId;
    case "message":
      return link.messageId;
  }
}

/**
 * Builds the canonical `openbot://<kind>/<id>?agent=&server=&thread=` link for a
 * conversation target. Ids that would break the URL throw instead of being
 * silently encoded, so a caller cannot copy a link that the parser rejects.
 */
export function conversationDeepLinkUrl(link: ConversationDeepLink): string {
  const id = requiredId(link);
  assertDeepLinkId(id);
  const search = new URLSearchParams();
  const put = (name: keyof typeof SEARCH_PARAMETERS, value: string | undefined) => {
    if (value === undefined) return;
    assertDeepLinkId(value);
    search.set(SEARCH_PARAMETERS[name], value);
  };
  switch (link.kind) {
    case "chat":
      put("serverId", link.serverId);
      put("threadKey", link.threadKey);
      break;
    case "thread":
      put("agentId", link.agentId);
      put("serverId", link.serverId);
      break;
    case "channel":
      put("serverId", link.serverId);
      break;
    case "agent":
      put("serverId", link.serverId);
      break;
    case "message":
      put("agentId", link.agentId);
      put("serverId", link.serverId);
      put("threadKey", link.threadKey);
      break;
  }
  const query = search.toString();
  return `openbot://${OPENBOT_CONVERSATION_HOSTS[link.kind]}/${id}${query ? `?${query}` : ""}`;
}

/**
 * Tolerant reader for conversation links: anything that is not a well-formed
 * `openbot://` conversation link returns null instead of throwing, so an N-1
 * build can ignore a host it does not know.
 */
export function parseConversationLink(value: string): ConversationDeepLink | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "openbot:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
  if (!isConversationDeepLinkKind(url.hostname)) return null;
  if (url.hash !== "") return null;
  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  if (segments.length !== 1) return null;
  const id = segments[0] ?? "";
  if (!isConversationDeepLinkId(id)) return null;
  const agentId = optionalId(url.searchParams.get(SEARCH_PARAMETERS.agentId));
  const serverId = optionalId(url.searchParams.get(SEARCH_PARAMETERS.serverId));
  const threadKey = optionalId(url.searchParams.get(SEARCH_PARAMETERS.threadKey));
  if (agentId === null || serverId === null || threadKey === null) return null;
  const optionalServerId = serverId === undefined ? {} : { serverId };
  const optionalAgentId = agentId === undefined ? {} : { agentId };
  const optionalThreadKey = threadKey === undefined ? {} : { threadKey };
  switch (url.hostname) {
    case "chat":
      return { kind: "chat", agentId: id, ...optionalServerId, ...optionalThreadKey };
    case "thread":
      return { kind: "thread", threadKey: id, ...optionalAgentId, ...optionalServerId };
    case "channel":
      return { kind: "channel", channelId: id, ...optionalServerId };
    case "agent":
      return { kind: "agent", agentId: id, ...optionalServerId };
    case "message":
      return { kind: "message", messageId: id, ...optionalAgentId, ...optionalServerId, ...optionalThreadKey };
  }
  return null;
}

function optionalId(value: string | null): string | undefined | null {
  if (value === null || value === "") return undefined;
  return isConversationDeepLinkId(value) ? value : null;
}
