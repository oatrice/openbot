// @vitest-environment node

import type { ConversationMessage } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { agentMessagesEqual, toAgentMessage, toAgentMessages } from "./app-message-projection";

const fileChanges = {
  total: 2,
  files: [
    { path: "src/a.ts", kind: "update" as const, additions: 3, deletions: 1 },
    { path: "src/b.ts", kind: "delete" as const },
  ],
};

function message(overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    id: "m-1",
    turnId: "turn-1",
    author: "assistant",
    text: "Updated files",
    createdAt: "2026-01-01T10:00:00.000Z",
    status: "completed",
    itemType: "agentMessage",
    ...overrides,
  };
}

describe("app message projection — file changes", () => {
  it("preserves fileChanges on an assistant message", () => {
    const projected = toAgentMessage(message({ fileChanges }));
    expect(projected.fileChanges).toEqual(fileChanges);
    expect(toAgentMessages([message({ fileChanges })])[0]?.fileChanges).toEqual(fileChanges);
  });

  it("carries fileChanges onto a merged thinking message", () => {
    const first = message({ id: "m-1", itemType: "commentary", text: "one" });
    const second = message({ id: "m-2", itemType: "commentary", text: "two", fileChanges });
    const projected = toAgentMessages([first, second]);
    expect(projected).toHaveLength(1);
    expect(projected[0]?.fileChanges).toEqual(fileChanges);
  });

  it("does not drop a fileChanges change during message equality checks", () => {
    const without = toAgentMessage(message());
    const withChanges = toAgentMessage(message({ fileChanges }));
    expect(agentMessagesEqual(without, withChanges)).toBe(false);
  });
});
