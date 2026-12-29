// @ts-nocheck
import type { AgentTask, AgentTasksSnapshot, ConversationSnapshot } from "@openbot/contracts/ipc";
import { createRoot, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import type { AgentTasksPort } from "./agent-tasks-port";
import { createAgentTasks } from "./agent-tasks-state";

const AGENT = "agent-1";
const TASK = "task-1";
const SIDE_TASK = "task-2";

function fakePort(value: unknown): AgentTasksPort {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: a partial test double defines only the methods the action reads.
  return value as AgentTasksPort;
}

function task(id: string): AgentTask {
  return {
    id,
    agentId: AGENT,
    threadId: `thread-${id}`,
    origin: "user",
    title: `Thread ${id}`,
    state: "idle",
    outcome: "completed",
    hold: null,
    activeTurnId: null,
    progress: null,
    error: null,
    queuedMessages: [],
    createdAt: "2026-12-02T09:00:00.000Z",
    updatedAt: "2026-12-02T09:10:00.000Z",
    closedAt: null,
  };
}

function conversation(id: string): ConversationSnapshot {
  return {
    agentId: AGENT,
    threadId: `thread-${id}`,
    activeTurnId: null,
    revision: 1,
    messages: [
      {
        id: `assistant-${id}`,
        author: "assistant",
        text: `reply ${id}`,
        createdAt: "2026-12-02T09:05:00.000Z",
        status: "completed",
      },
    ],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

type Read = ReturnType<typeof deferred<ConversationSnapshot>>;

function setup() {
  const snapshot: AgentTasksSnapshot = { agentId: AGENT, tasks: [task(TASK), task(SIDE_TASK)], limit: 50 };
  const reads = [deferred<ConversationSnapshot>(), deferred<ConversationSnapshot>(), deferred<ConversationSnapshot>()];
  let readIndex = 0;
  const readTask = vi.fn(() => {
    const read = reads[readIndex];
    readIndex += 1;
    if (!read) throw new Error("missing deferred read");
    return read.promise;
  });
  const readAt = (index: number): Read => {
    const read = reads[index];
    if (!read) throw new Error("missing deferred read");
    return read;
  };
  const port = fakePort({
    listTasks: async () => snapshot,
    readTask,
  });
  const { tasks, dispose } = createRoot((dispose) => {
    const tasks = createAgentTasks({
      port: () => port,
      activeAgentId: () => AGENT,
      routineCards: () => false,
      queuedMessageMovable: () => false,
      available: () => true,
      editable: () => false,
      readable: () => false,
      unreadable: () => false,
      branchable: () => false,
      filesAccepted: () => false,
      repliable: () => false,
      messageDeletable: () => false,
      pageable: () => false,
      aroundReadable: () => false,
      archivedPageable: () => false,
      queuesListed: () => false,
      reloadKey: () => 0,
    });
    return { tasks, dispose };
  });
  return { tasks, readTask, readAt, dispose };
}

describe("agent task initial reads", () => {
  it("shows a loading state until an uncached thread read applies", async () => {
    const { tasks, readAt, dispose } = setup();
    try {
      await tasks.loadTasks(AGENT);

      tasks.openTask(AGENT, TASK);
      flush();

      expect(tasks.loadState(TASK)).toEqual({ loading: true, error: null });
      readAt(0).resolve(conversation(TASK));

      await vi.waitFor(() => {
        flush();
        expect(tasks.conversation(TASK)?.messages.length).toBe(1);
      });
      expect(tasks.loadState(TASK)).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it("keeps a cached thread visible without a loading state", async () => {
    const { tasks, readTask, dispose } = setup();
    try {
      await tasks.loadTasks(AGENT);
      tasks.applyEvent({ type: "agent-task-conversation", taskId: TASK, snapshot: conversation(TASK) });
      flush();

      expect(tasks.loadState(TASK)).toBeUndefined();
      expect(tasks.conversation(TASK)?.messages.length).toBe(1);
      expect(readTask).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it("stores a read failure and retries when asked", async () => {
    const { tasks, readTask, readAt, dispose } = setup();
    try {
      await tasks.loadTasks(AGENT);

      tasks.openTask(AGENT, TASK);
      readAt(0).reject(new Error("read failed"));

      await vi.waitFor(() => {
        flush();
        expect(tasks.loadState(TASK)).toEqual({
          loading: false,
          error: "Could not load the messages of this thread.",
        });
      });

      tasks.retryRead(AGENT, TASK);
      flush();

      expect(readTask).toHaveBeenCalledTimes(2);
      expect(tasks.loadState(TASK)).toEqual({ loading: true, error: null });
      readAt(1).resolve(conversation(TASK));

      await vi.waitFor(() => {
        flush();
        expect(tasks.conversation(TASK)?.messages.length).toBe(1);
      });
      expect(tasks.loadState(TASK)).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it("tracks side thread reads independently", async () => {
    const { tasks, readAt, dispose } = setup();
    try {
      await tasks.loadTasks(AGENT);

      tasks.openTask(AGENT, SIDE_TASK);
      flush();

      expect(tasks.loadState(SIDE_TASK)).toEqual({ loading: true, error: null });
      expect(tasks.loadState(TASK)).toBeUndefined();
      readAt(0).resolve(conversation(SIDE_TASK));

      await vi.waitFor(() => {
        flush();
        expect(tasks.conversation(SIDE_TASK)?.messages.length).toBe(1);
      });
      expect(tasks.loadState(SIDE_TASK)).toBeUndefined();
    } finally {
      dispose();
    }
  });
});
