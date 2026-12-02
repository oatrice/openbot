import { adminRoute, count, fields, identifier, nullable, type OptionalRouteCodec } from "./admin-wire";

export const AGENT_THREAD_UNREADS_CAPABILITY = "agent-thread-unreads-v1";

export const AGENT_THREAD_UNREADS_ROUTES = {
  mark: "/v1/agent-threads/unread",
} as const;

export const AGENT_THREAD_UNREADS_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [
    AGENT_THREAD_UNREADS_ROUTES.mark,
    adminRoute(
      fields({ agentId: identifier, taskId: identifier, fromMessageId: nullable(identifier) }),
      fields({
        taskId: identifier,
        unreadCount: count,
        firstUnreadMessageId: nullable(identifier),
        throughMessageId: nullable(identifier),
      }),
    ),
  ],
]);
