// @vitest-environment node

import {
  type ConversationDeepLink,
  conversationDeepLinkUrl,
  parseConversationLink,
} from "@openbot/contracts/conversation-links";
import { describe, expect, it } from "vitest";
import { parseDeepLink } from "./deep-link-router";

const AGENT_ID = "agent-0ac3754a-3959-4685-b5d0-7a2f9a090b8f";
const SERVER_ID = "srv-1";
const THREAD_KEY = "task-7f3d";
const CHANNEL_ID = "channel-9";
const MESSAGE_ID = "0f8a1f9e-7c1b-4b74-9a51-2b8f1f0f9a11";

describe("conversationDeepLinkUrl", () => {
  it("builds a chat link with server and thread", () => {
    expect(
      conversationDeepLinkUrl({ kind: "chat", agentId: AGENT_ID, serverId: SERVER_ID, threadKey: THREAD_KEY }),
    ).toBe(`openbot://chat/${AGENT_ID}?server=${SERVER_ID}&thread=${THREAD_KEY}`);
  });

  it("builds a message link with context", () => {
    expect(
      conversationDeepLinkUrl({
        kind: "message",
        messageId: MESSAGE_ID,
        agentId: AGENT_ID,
        serverId: SERVER_ID,
        threadKey: THREAD_KEY,
      }),
    ).toBe(`openbot://message/${MESSAGE_ID}?agent=${AGENT_ID}&server=${SERVER_ID}&thread=${THREAD_KEY}`);
  });

  it("builds thread, channel and agent links", () => {
    expect(conversationDeepLinkUrl({ kind: "thread", threadKey: THREAD_KEY, agentId: AGENT_ID })).toBe(
      `openbot://thread/${THREAD_KEY}?agent=${AGENT_ID}`,
    );
    expect(conversationDeepLinkUrl({ kind: "channel", channelId: CHANNEL_ID, serverId: SERVER_ID })).toBe(
      `openbot://channel/${CHANNEL_ID}?server=${SERVER_ID}`,
    );
    expect(conversationDeepLinkUrl({ kind: "agent", agentId: AGENT_ID })).toBe(`openbot://agent/${AGENT_ID}`);
  });

  it("rejects ids that would break the URL", () => {
    expect(() => conversationDeepLinkUrl({ kind: "agent", agentId: "agent with space" })).toThrow();
    expect(() => conversationDeepLinkUrl({ kind: "agent", agentId: "" })).toThrow();
    expect(() => conversationDeepLinkUrl({ kind: "thread", threadKey: "../escape" })).toThrow();
  });
});

describe("parseConversationLink", () => {
  it("parses every kind", () => {
    expect(parseConversationLink(`openbot://chat/${AGENT_ID}?server=${SERVER_ID}&thread=${THREAD_KEY}`)).toEqual({
      kind: "chat",
      agentId: AGENT_ID,
      serverId: SERVER_ID,
      threadKey: THREAD_KEY,
    });
    expect(parseConversationLink(`openbot://thread/${THREAD_KEY}?agent=${AGENT_ID}&server=${SERVER_ID}`)).toEqual({
      kind: "thread",
      threadKey: THREAD_KEY,
      agentId: AGENT_ID,
      serverId: SERVER_ID,
    });
    expect(parseConversationLink(`openbot://channel/${CHANNEL_ID}?server=${SERVER_ID}`)).toEqual({
      kind: "channel",
      channelId: CHANNEL_ID,
      serverId: SERVER_ID,
    });
    expect(parseConversationLink(`openbot://agent/${AGENT_ID}?server=${SERVER_ID}`)).toEqual({
      kind: "agent",
      agentId: AGENT_ID,
      serverId: SERVER_ID,
    });
    expect(
      parseConversationLink(
        `openbot://message/${MESSAGE_ID}?agent=${AGENT_ID}&server=${SERVER_ID}&thread=${THREAD_KEY}`,
      ),
    ).toEqual({
      kind: "message",
      messageId: MESSAGE_ID,
      agentId: AGENT_ID,
      serverId: SERVER_ID,
      threadKey: THREAD_KEY,
    });
  });

  it("round-trips every kind", () => {
    const links: ConversationDeepLink[] = [
      { kind: "chat", agentId: AGENT_ID, serverId: SERVER_ID, threadKey: THREAD_KEY },
      { kind: "thread", threadKey: THREAD_KEY, agentId: AGENT_ID, serverId: SERVER_ID },
      { kind: "channel", channelId: CHANNEL_ID, serverId: SERVER_ID },
      { kind: "agent", agentId: AGENT_ID, serverId: SERVER_ID },
      { kind: "message", messageId: MESSAGE_ID, agentId: AGENT_ID, serverId: SERVER_ID, threadKey: THREAD_KEY },
    ];
    for (const link of links) expect(parseConversationLink(conversationDeepLinkUrl(link))).toEqual(link);
  });

  it("ignores unknown search parameters", () => {
    expect(parseConversationLink(`openbot://agent/${AGENT_ID}?server=${SERVER_ID}&future=1`)).toEqual({
      kind: "agent",
      agentId: AGENT_ID,
      serverId: SERVER_ID,
    });
  });

  it("returns null instead of throwing on tolerant cases", () => {
    expect(parseConversationLink("https://example.com/chat/a")).toBeNull();
    expect(parseConversationLink("openbot://unknown/a")).toBeNull();
    expect(parseConversationLink("openbot://chat")).toBeNull();
    expect(parseConversationLink("openbot://chat/")).toBeNull();
    expect(parseConversationLink("openbot://chat/a/b")).toBeNull();
    expect(parseConversationLink("openbot://message/")).toBeNull();
    expect(parseConversationLink("not a url")).toBeNull();
    expect(parseConversationLink("")).toBeNull();
  });

  it("rejects malformed ids", () => {
    expect(parseConversationLink("openbot://agent/agent%20with%20space")).toBeNull();
    expect(parseConversationLink("openbot://thread/..%2Fescape")).toBeNull();
  });
});

describe("parseDeepLink integration", () => {
  it("routes the new hosts through the main-process router", () => {
    expect(parseDeepLink(`openbot://chat/${AGENT_ID}?server=${SERVER_ID}&thread=${THREAD_KEY}`)).toEqual({
      kind: "chat",
      agentId: AGENT_ID,
      serverId: SERVER_ID,
      threadKey: THREAD_KEY,
    });
    expect(parseDeepLink(`openbot://message/${MESSAGE_ID}?agent=${AGENT_ID}`)).toEqual({
      kind: "message",
      messageId: MESSAGE_ID,
      agentId: AGENT_ID,
    });
  });

  it("keeps the existing link kinds working", () => {
    expect(parseDeepLink("openbot://plugins/read-the-docs")).toEqual({ kind: "plugin", slug: "read-the-docs" });
    expect(parseDeepLink("openbot://mcp-auth?state=s&code=c")).toEqual({ kind: "mcp-auth", state: "s", code: "c" });
    expect(parseDeepLink(`openbot://agent/${AGENT_ID}`)).toEqual({ kind: "agent", agentId: AGENT_ID });
  });

  it("returns null for unrelated values", () => {
    expect(parseDeepLink("openbot://nope/x")).toBeNull();
    expect(parseDeepLink("https://example.com")).toBeNull();
  });
});
