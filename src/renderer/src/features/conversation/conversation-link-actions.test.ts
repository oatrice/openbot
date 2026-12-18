import { DRAFT_THREAD_ID, MAIN_THREAD_ID } from "@openbot/ui/features/conversation/threads/thread-types";
import { describe, expect, it } from "vitest";
import {
  conversationLinkFromUrl,
  conversationLinkRequest,
  requestConversationLink,
  takeConversationLinkRequest,
  threadDeepLink,
  threadKeyForLink,
} from "./conversation-link-actions";

const AGENT_ID = "agent-0ac3754a-3959-4685-b5d0-7a2f9a090b8f";
const THREAD_KEY = "task-7f3d";

describe("threadKeyForLink", () => {
  it("keeps a real task id", () => {
    expect(threadKeyForLink(THREAD_KEY)).toBe(THREAD_KEY);
  });

  it.each([
    ["the main thread", MAIN_THREAD_ID],
    ["the draft thread", DRAFT_THREAD_ID],
    ["no thread", undefined],
    ["a null thread", null],
  ])("drops %s", (_name, value) => {
    expect(threadKeyForLink(value)).toBeUndefined();
  });
});

describe("conversationLinkFromUrl", () => {
  it("parses openbot conversation links and ignores web urls", () => {
    const link = conversationLinkFromUrl(`openbot://chat/${AGENT_ID}?server=srv-1&thread=${THREAD_KEY}`);
    expect(link).toEqual({ kind: "chat", agentId: AGENT_ID, serverId: "srv-1", threadKey: THREAD_KEY });
    expect(conversationLinkFromUrl("https://example.com")).toBeNull();
  });

  it("queues a conversation link request and consumes it by nonce", () => {
    const link = conversationLinkFromUrl(`openbot://thread/${THREAD_KEY}?agent=${AGENT_ID}`);
    expect(link).not.toBeNull();
    if (!link) return;
    requestConversationLink(link);
    const accessor = conversationLinkRequest();
    const request = accessor();
    expect(request?.link).toEqual(link);
    if (!request) return;
    takeConversationLinkRequest(request.nonce + 1);
    expect(accessor()).not.toBeNull();
    takeConversationLinkRequest(request.nonce);
    expect(accessor()).toBeNull();
  });
});

describe("threadDeepLink", () => {
  it("builds a thread link with the agent and server", () => {
    expect(threadDeepLink({ agentId: AGENT_ID, serverId: "srv-1", threadId: THREAD_KEY })).toBe(
      `openbot://thread/${THREAD_KEY}?agent=${AGENT_ID}&server=srv-1`,
    );
  });

  it("builds a chat link for the main thread", () => {
    expect(threadDeepLink({ agentId: AGENT_ID, serverId: "srv-1", threadId: MAIN_THREAD_ID })).toBe(
      `openbot://chat/${AGENT_ID}?server=srv-1`,
    );
  });

  it("returns null instead of a broken link when the agent id is unusable", () => {
    expect(threadDeepLink({ agentId: "agent with space", threadId: THREAD_KEY })).toBeNull();
    expect(threadDeepLink({ agentId: "", threadId: THREAD_KEY })).toBeNull();
  });

  it("returns null when the thread id is unusable", () => {
    expect(threadDeepLink({ agentId: AGENT_ID, threadId: "../escape" })).toBeNull();
  });
});
