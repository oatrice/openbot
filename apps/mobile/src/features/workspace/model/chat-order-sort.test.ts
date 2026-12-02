import { describe, expect, it } from "vitest";
import { chatOrderFrom, orderChatsByWorking } from "./chat-order-sort";

const chats = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("mobile working-first chat order", () => {
  it("keeps the manual order when no agent works", () => {
    expect(orderChatsByWorking(chats, new Set()).map((chat) => chat.id)).toEqual(["a", "b", "c"]);
  });

  it("moves a working agent to the top and keeps the rest in place", () => {
    expect(orderChatsByWorking(chats, new Set(["b"])).map((chat) => chat.id)).toEqual(["b", "a", "c"]);
  });
});

describe("mobile stored chat order", () => {
  it("accepts working-first and rejects unknown values", () => {
    expect(chatOrderFrom(["manual", "working-first"] as const, "working-first")).toBe("working-first");
    expect(chatOrderFrom(["manual", "working-first"] as const, "oldest-first")).toBeUndefined();
  });
});
