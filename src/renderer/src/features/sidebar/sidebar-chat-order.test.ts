import { orderChatsByWorking } from "@openbot/ui/features/sidebar/sidebar-agent-order";
import { sidebarChatOrderFrom } from "@openbot/ui/features/sidebar/sidebar-types";
import { describe, expect, it } from "vitest";

const chats = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("working-first chat order", () => {
  it("keeps the manual order when no agent works", () => {
    expect(orderChatsByWorking(chats, new Set()).map((chat) => chat.id)).toEqual(["a", "b", "c"]);
  });

  it("moves a working agent to the top without reordering the rest", () => {
    expect(orderChatsByWorking(chats, new Set(["c"])).map((chat) => chat.id)).toEqual(["c", "a", "b"]);
  });

  it("keeps several working agents in their existing order", () => {
    expect(orderChatsByWorking(chats, new Set(["a", "c"])).map((chat) => chat.id)).toEqual(["a", "c", "b"]);
  });

  it("returns an agent to its old place once it stops working", () => {
    expect(orderChatsByWorking(chats, new Set(["b"])).map((chat) => chat.id)).toEqual(["b", "a", "c"]);
    expect(orderChatsByWorking(chats, new Set()).map((chat) => chat.id)).toEqual(["a", "b", "c"]);
  });
});

describe("stored chat order", () => {
  it("accepts the new value", () => {
    expect(sidebarChatOrderFrom("working-first")).toBe("working-first");
  });

  it("keeps the existing values", () => {
    expect(sidebarChatOrderFrom("unread-group")).toBe("unread-group");
    expect(sidebarChatOrderFrom("manual")).toBe("manual");
  });

  it("ignores a value this build does not know", () => {
    expect(sidebarChatOrderFrom("oldest-first")).toBeUndefined();
    expect(sidebarChatOrderFrom(null)).toBeUndefined();
  });
});
