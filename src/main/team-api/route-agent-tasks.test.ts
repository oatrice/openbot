import { AGENT_THREAD_QUEUE_CAPABILITY } from "@openbot/contracts/team-protocol/agent-thread-queue-v1";
import { AGENT_THREAD_REQUESTS_CAPABILITY } from "@openbot/contracts/team-protocol/agent-thread-requests-v1";
import { QUEUE_HOLD_SIGN_IN_CAPABILITY } from "@openbot/contracts/team-protocol/queue-hold-v1";
import { describe, expect, it } from "vitest";
import { agentTaskWire } from "./route-agent-tasks";

const baseTask = {
  id: "task-1",
  agentId: "agent-1",
  threadId: "thread-1",
  origin: "user" as const,
  title: "Task",
  state: "running" as const,
  outcome: null,
  hold: null,
  activeTurnId: "turn-1",
  progress: null,
  error: null,
  queuedMessages: [],
  awaitedReplies: [{ messageId: "msg-1", recipientAgentId: "agent-2", status: "queued" as const }],
  queue: [],
  createdAt: "2026-12-12T00:00:00.000Z",
  updatedAt: "2026-12-12T00:00:00.000Z",
  closedAt: null,
};

describe("agentTaskWire capability gating (issue #124)", () => {
  it("strips awaitedReplies/queue for clients without the capabilities", () => {
    const wire = agentTaskWire(baseTask, new Set());
    expect(wire.awaitedReplies).toBeUndefined();
    expect(wire.queue).toBeUndefined();
  });

  it("keeps each field only with its own capability", () => {
    const withRequests = agentTaskWire(baseTask, new Set([AGENT_THREAD_REQUESTS_CAPABILITY]));
    expect(withRequests.awaitedReplies).toEqual(baseTask.awaitedReplies);
    expect(withRequests.queue).toBeUndefined();

    const withQueue = agentTaskWire(baseTask, new Set([AGENT_THREAD_QUEUE_CAPABILITY]));
    expect(withQueue.queue).toEqual(baseTask.queue);
    expect(withQueue.awaitedReplies).toBeUndefined();
  });

  it("keeps both fields when both capabilities are present", () => {
    const wire = agentTaskWire(baseTask, new Set([AGENT_THREAD_REQUESTS_CAPABILITY, AGENT_THREAD_QUEUE_CAPABILITY]));
    expect(wire.awaitedReplies).toEqual(baseTask.awaitedReplies);
    expect(wire.queue).toEqual(baseTask.queue);
  });

  it("does not mutate the input task", () => {
    const task = { ...baseTask, awaitedReplies: [...baseTask.awaitedReplies] };
    agentTaskWire(task, new Set());
    expect(task.awaitedReplies).toEqual(baseTask.awaitedReplies);
  });

  it("preserves the sign-in hold downgrade", () => {
    const held = { ...baseTask, hold: "sign-in" as const };
    expect(agentTaskWire(held, new Set()).hold).toBe("agent-busy");
    expect(agentTaskWire(held, new Set([QUEUE_HOLD_SIGN_IN_CAPABILITY])).hold).toBe("sign-in");
  });
});
