// @ts-nocheck
import type { AgentTask, AgentTasksSnapshot, ConversationSnapshot } from "@openbot/contracts/ipc";
import { createRoot } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import type { AgentTasksPort } from "./agent-tasks-port";
import { createAgentTasks } from "./agent-tasks-state";

const AGENT = "agent-1";
const TASK = "task-1";
const THREAD = "thread-1";

function fakePort<T>(value: object): T {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: a partial test double defines only the methods the action reads.
  return value as unknown as T;
}

function task(): AgentTask {
  return {
    id: TASK,
    agentId: AGENT,
    threadId: THREAD,
    origin: "user",
    title: "Quiet thread",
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

function conversation(authors: readonly ("user" | "assistant")[]): ConversationSnapshot {
  return {
    agentId: AGENT,
    threadId: THREAD,
    activeTurnId: null,
    revision: 1,
    messages: authors.map((author, index) => ({
      id: `${author}-${index}`,
      author,
      text: `${author} ${index}`,
      createdAt: `2026-12-02T09:0${index}:00.000Z`,
      status: "completed" as const,
    })),
  };
}

function setup(read: ConversationSnapshot) {
  const snapshot: AgentTasksSnapshot = { agentId: AGENT, tasks: [task()], limit: 50 };
  const markTaskUnread = vi.fn(async (input: { fromMessageId: string | null }) => ({
    taskId: TASK,
    unreadCount: input.fromMessageId ? 1 : 0,
    firstUnreadMessageId: input.fromMessageId,
    throughMessageId: null,
  }));
  const markTaskRead = vi.fn(async () => ({
    taskId: TASK,
    unreadCount: 0,
    firstUnreadMessageId: null,
    throughMessageId: null,
  }));
  const port = fakePort<AgentTasksPort>({
    listTasks: async () => snapshot,
    listTaskReads: async () => [{ taskId: TASK, unreadCount: 0, firstUnreadMessageId: null, throughMessageId: null }],
    readTask: async () => read,
    markTaskUnread,
    markTaskRead,
  });
  const { tasks, dispose } = createRoot((dispose) => {
    const tasks = createAgentTasks({
      port: () => port,
      activeAgentId: () => AGENT,
      routineCards: () => false,
      queuedMessageMovable: () => false,
      available: () => false,
      editable: () => false,
      readable: () => true,
      unreadable: () => true,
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
  return { tasks, markTaskUnread, markTaskRead, dispose };
}

describe("mark a thread unread", () => {
  it("loads an unopened thread and reports that it has nothing to mark", async () => {
    const { tasks, markTaskUnread, dispose } = setup(conversation(["user"]));
    try {
      await tasks.loadTasks(AGENT);
      expect(tasks.canMarkUnread(TASK)).toBe(true);
      expect(tasks.markUnreadDisabledReason(TASK)).toBeUndefined();

      await expect(tasks.markTaskUnread(AGENT, TASK)).resolves.toBe(false);
      expect(markTaskUnread).not.toHaveBeenCalled();
      expect(tasks.unreadCount(task())).toBe(0);
    } finally {
      dispose();
    }
  });

  it("marks an unopened thread from its last agent message", async () => {
    const { tasks, markTaskUnread, dispose } = setup(conversation(["user", "assistant", "user", "assistant"]));
    try {
      await tasks.loadTasks(AGENT);

      await expect(tasks.markTaskUnread(AGENT, TASK)).resolves.toBe(true);
      expect(markTaskUnread).toHaveBeenCalledWith({ agentId: AGENT, taskId: TASK, fromMessageId: "assistant-3" });
      expect(tasks.unreadCount(task())).toBe(1);
    } finally {
      dispose();
    }
  });

  it("lets a reopened thread clear the dot", async () => {
    const { tasks, markTaskRead, dispose } = setup(conversation(["assistant"]));
    try {
      await tasks.loadTasks(AGENT);
      tasks.taskReadHandler(AGENT, TASK)?.("assistant-0");
      await vi.waitFor(() => expect(markTaskRead).toHaveBeenCalledTimes(1));

      await expect(tasks.markTaskUnread(AGENT, TASK)).resolves.toBe(true);
      expect(tasks.unreadCount(task())).toBe(1);

      tasks.releaseUnreadHold(TASK);
      tasks.taskReadHandler(AGENT, TASK)?.("assistant-0");

      await vi.waitFor(() => expect(markTaskRead).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(tasks.unreadCount(task())).toBe(0));
    } finally {
      dispose();
    }
  });

  it("disables the action for a loaded thread that has only user messages", async () => {
    const { tasks, markTaskUnread, dispose } = setup(conversation(["user"]));
    try {
      await tasks.loadTasks(AGENT);
      tasks.openTask(AGENT, TASK);
      await vi.waitFor(() => expect(tasks.conversation(TASK)?.messages.length).toBe(1));

      expect(tasks.canMarkUnread(TASK)).toBe(false);
      expect(tasks.markUnreadDisabledReason(TASK)).toBe("noIncomingMessage");
      await expect(tasks.markTaskUnread(AGENT, TASK)).resolves.toBe(false);
      expect(markTaskUnread).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });
});
