import { describe, expect, it } from "vitest";
import { type AgentTask, isAgentTasksSnapshot } from "../ipc-agent-tasks";
import { AGENT_TASKS_CODECS, AGENT_TASKS_ROUTES, agentTasksEvent } from "./agent-tasks-v1";

const baseTask: AgentTask = {
  id: "task-1",
  agentId: "agent-1",
  threadId: "thread-1",
  origin: "user",
  title: "Task",
  state: "running",
  outcome: null,
  hold: null,
  activeTurnId: "turn-1",
  progress: null,
  error: null,
  queuedMessages: [],
  createdAt: "2026-12-12T00:00:00.000Z",
  updatedAt: "2026-12-12T00:00:00.000Z",
  closedAt: null,
};

const awaitedReply = { messageId: "msg-1", recipientAgentId: "agent-2", status: "queued" as const };

const queueDelivery = {
  id: "delivery-1",
  messageId: "msg-1",
  recipientAgentId: "agent-2",
  sender: { kind: "agent" as const, agentId: "agent-1" },
  text: "please check",
  attachments: [],
  replyToMessageId: null,
  status: "queued" as const,
  position: 1,
  turnId: null,
  error: null,
  createdAt: "2026-12-12T00:00:00.000Z",
};

const changedEvent = (task: AgentTask) => ({
  type: "agent-tasks-changed",
  snapshot: { agentId: "agent-1", tasks: [task], limit: 3 },
});

describe("agent-tasks wire codec (issue #124)", () => {
  it("preserves awaitedReplies and queue on agent-tasks-changed events", () => {
    const task: AgentTask = { ...baseTask, awaitedReplies: [awaitedReply], queue: [queueDelivery] };
    const event = agentTasksEvent(changedEvent(task));
    expect(event?.type).toBe("agent-tasks-changed");
    if (event?.type !== "agent-tasks-changed") throw new Error("expected agent-tasks-changed");
    expect(event.snapshot.tasks[0]?.awaitedReplies).toEqual([awaitedReply]);
    expect(event.snapshot.tasks[0]?.queue).toEqual([queueDelivery]);
  });

  it("decodes snapshots without the new fields (older senders)", () => {
    const event = agentTasksEvent(changedEvent(baseTask));
    if (event?.type !== "agent-tasks-changed") throw new Error("expected agent-tasks-changed");
    expect(event.snapshot.tasks[0]?.awaitedReplies).toBeUndefined();
    expect(event.snapshot.tasks[0]?.queue).toBeUndefined();
    expect(event.snapshot.tasks[0]?.state).toBe("running");
  });

  it("preserves the fields on the list route response", () => {
    const codec = AGENT_TASKS_CODECS.get(AGENT_TASKS_ROUTES.list);
    const decode = codec?.response;
    if (!decode) throw new Error("missing list codec");
    const decoded = decode(200, {
      agentId: "agent-1",
      tasks: [{ ...baseTask, awaitedReplies: [awaitedReply], queue: [queueDelivery] }],
      limit: 3,
    });
    if (!isAgentTasksSnapshot(decoded)) throw new Error("expected agent tasks snapshot");
    expect(decoded.tasks[0]?.awaitedReplies).toEqual([awaitedReply]);
    expect(decoded.tasks[0]?.queue).toEqual([queueDelivery]);
  });

  it("rejects malformed awaited replies instead of guessing", () => {
    const malformed = {
      type: "agent-tasks-changed",
      snapshot: {
        agentId: "agent-1",
        tasks: [{ ...baseTask, awaitedReplies: [{ messageId: "m", recipientAgentId: "a", status: "bogus" }] }],
        limit: 3,
      },
    };
    expect(() => agentTasksEvent(malformed)).toThrow();
  });
});
