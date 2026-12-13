import type { AgentTask, QueueDelivery, QueueSnapshot } from "@openbot/contracts/ipc";
import type { AgentMessage, AgentProfile } from "@openbot/ui/data";
import { describe, expect, it } from "vitest";
import { threadAwaitingRepliesWithConversation } from "./awaiting-replies";

// biome-ignore lint/nursery/noUnsafeTypeAssertion: fixtures provide only the fields the derivation reads.
const agents = [{ id: "agent-b", name: "Bee" }] as unknown as AgentProfile[];
// biome-ignore lint/nursery/noUnsafeTypeAssertion: fixtures provide only the fields the derivation reads.
const self = { id: "agent-a", name: "Ay" } as unknown as AgentProfile;

function exchangeMessage(messageId: string, status: QueueDelivery["status"], deliveryId = "d1"): AgentMessage {
  return {
    id: messageId,
    author: "agent",
    body: "",
    time: "",
    exchange: {
      direction: "outgoing",
      messageId,
      senderAgentId: "agent-a",
      recipientAgentIds: ["agent-b"],
      replyToMessageId: null,
      deliveries: [{ id: deliveryId, recipientAgentId: "agent-b", status, position: null, error: null }],
    },
  };
}

function taskWith(awaited: AgentTask["awaitedReplies"]): AgentTask {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the derivation reads only awaitedReplies.
  return { awaitedReplies: awaited } as unknown as AgentTask;
}

describe("threadAwaitingRepliesWithConversation (issue #127 merge truth table)", () => {
  it("shows the exchange row when the snapshot awaited list is still empty", () => {
    const rows = threadAwaitingRepliesWithConversation(taskWith([]), {
      messages: [exchangeMessage("m1", "queued")],
      agents,
      self,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("m1:agent-b");
    expect(rows[0]?.state).toBe("asked");
  });

  it("shows the exchange row when there is no snapshot task yet", () => {
    const rows = threadAwaitingRepliesWithConversation(undefined, {
      messages: [exchangeMessage("m1", "running")],
      agents,
      self,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe("working");
  });

  it("keeps one row from the snapshot when both sources have the delivery active", () => {
    const rows = threadAwaitingRepliesWithConversation(
      taskWith([{ messageId: "m1", recipientAgentId: "agent-b", status: "queued" }]),
      { messages: [exchangeMessage("m1", "running")], agents, self },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("m1:agent-b");
    expect(rows[0]?.state).toBe("asked");
  });

  it("lets an ended exchange win over a stale snapshot row", () => {
    const rows = threadAwaitingRepliesWithConversation(
      taskWith([{ messageId: "m1", recipientAgentId: "agent-b", status: "queued" }]),
      { messages: [exchangeMessage("m1", "failed")], agents, self },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe("failed");
  });

  it("preserves a snapshot-only row when the exchange is not in the loaded messages", () => {
    const rows = threadAwaitingRepliesWithConversation(
      taskWith([{ messageId: "m9", recipientAgentId: "agent-b", status: "running" }]),
      { messages: [], agents, self },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("m9:agent-b");
    expect(rows[0]?.state).toBe("working");
  });

  it("shows the replied row from the queue reply instead of duplicating the snapshot row", () => {
    const reply: QueueDelivery = {
      id: "reply-1",
      messageId: "reply-msg",
      sender: { kind: "agent", agentId: "agent-b" },
      recipientAgentId: "agent-a",
      replyToMessageId: "m1",
      text: "DONE-SLEPT",
      attachments: [],
      status: "queued",
      position: null,
      turnId: null,
      error: null,
      createdAt: "2026-12-12T00:00:00.000Z",
      expectsReply: false,
    };
    const rows = threadAwaitingRepliesWithConversation(
      taskWith([{ messageId: "m1", recipientAgentId: "agent-b", status: "running" }]),
      {
        messages: [exchangeMessage("m1", "completed")],
        queue: { agentId: "agent-a", deliveries: [reply] } satisfies QueueSnapshot,
        agents,
        self,
      },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("m1:agent-b");
    expect(rows[0]?.state).toBe("replied");
  });

  it("does not resurrect a superseded failed exchange from a stale snapshot row", () => {
    const rows = threadAwaitingRepliesWithConversation(
      taskWith([
        { messageId: "m1", recipientAgentId: "agent-b", status: "queued" },
        { messageId: "m2", recipientAgentId: "agent-b", status: "queued" },
      ]),
      {
        messages: [exchangeMessage("m1", "failed", "d1"), exchangeMessage("m2", "queued", "d2")],
        agents,
        self,
      },
    );
    expect(rows.map((row) => row.id)).toEqual(["m2:agent-b"]);
  });
});
