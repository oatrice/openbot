// @ts-nocheck
import type { AgentTask, AgentTasksSnapshot, ConversationSnapshot } from "@openbot/contracts/ipc";
import { createRoot, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import type { AgentTasksPort } from "../agent-tasks/agent-tasks-port";
import { createAgentTasks } from "../agent-tasks/agent-tasks-state";
import type { AgentThreadTabsState } from "./agent-thread-tabs";
import { conversationThreads } from "./conversation-threads";

const AGENT = "agent-1";
const OPEN = "task-1";
const SIDE = "task-2";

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

function tabs(): AgentThreadTabsState {
  const value = {
    hidden: () => new Set<string>(),
    openIds: () => [OPEN],
    sideIds: () => [SIDE],
    activeId: () => OPEN,
    hasDraft: () => false,
    messageFocus: () => null,
    send: async () => true,
    sendDraft: async () => true,
  };
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: conversationThreads reads only the listed tab methods.
  return value as unknown as AgentThreadTabsState;
}

function setup() {
  const snapshot: AgentTasksSnapshot = { agentId: AGENT, tasks: [task(OPEN), task(SIDE)], limit: 50 };
  const reads = [deferred<ConversationSnapshot>(), deferred<ConversationSnapshot>()];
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

function threadsFor(tasks: ReturnType<typeof setup>["tasks"]) {
  return conversationThreads({
    agent: { id: AGENT, updatedAt: "2026-12-02T09:10:00.000Z" },
    canChat: true,
    tasks,
    tabs: tabs(),
    approvals: [],
    prompts: [],
    takeovers: [],
    newThreadTitle: "New thread",
    onRespondApproval: async () => false,
  });
}

describe("conversation thread initial load state", () => {
  it("exposes the full thread read", async () => {
    const { tasks, readAt, dispose } = setup();
    try {
      await tasks.loadTasks(AGENT);
      tasks.openTask(AGENT, OPEN);
      flush();
      const threads = threadsFor(tasks);

      expect(threads.loadStatus(OPEN)).toEqual({ loading: true, error: null });
      readAt(0).resolve(conversation(OPEN));

      await vi.waitFor(() => {
        flush();
        expect(threadsFor(tasks).conversation?.messages.length).toBe(1);
      });
      expect(threadsFor(tasks).loadStatus(OPEN)).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it("exposes the side thread read and retries it", async () => {
    const { tasks, readTask, readAt, dispose } = setup();
    try {
      await tasks.loadTasks(AGENT);
      tasks.openTask(AGENT, SIDE);
      flush();
      const threads = threadsFor(tasks);

      expect(threads.side.thread(SIDE)?.loadStatus).toEqual({ loading: true, error: null });
      readAt(0).reject(new Error("read failed"));

      await vi.waitFor(() => {
        flush();
        expect(threads.side.thread(SIDE)?.loadStatus).toEqual({
          loading: false,
          error: "Could not load the messages of this thread.",
        });
      });

      threads.side.thread(SIDE)?.onRetryLoad();
      flush();

      expect(readTask).toHaveBeenCalledTimes(2);
      expect(threads.side.thread(SIDE)?.loadStatus).toEqual({ loading: true, error: null });
      readAt(1).resolve(conversation(SIDE));

      await vi.waitFor(() => {
        flush();
        expect(threads.side.thread(SIDE)?.conversation?.messages.length).toBe(1);
      });
      expect(threads.side.thread(SIDE)?.loadStatus).toBeUndefined();
    } finally {
      dispose();
    }
  });
});
