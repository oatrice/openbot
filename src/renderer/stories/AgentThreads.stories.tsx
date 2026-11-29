import type { AgentTask, ConversationMessage, ConversationSnapshot } from "@openbot/contracts/ipc";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { onCleanup, onSettled } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import type { MockOpenBotOptions } from "../src/preview/mock-openbot";
import { AGENT_ID, TABS_KEY, THREAD_OPTIONS, THREAD_QUEUE_OPTIONS, UNREAD_OPTIONS } from "./agent-threads-fixtures";
import { createAppDom, openChat, PrototypeApp } from "./prototype-support";
import "./agent-threads-story.css";

function AgentThreadsApp(props: { open: string[]; active: string | null; options?: MockOpenBotOptions }) {
  const options = props.options ?? THREAD_OPTIONS;
  localStorage.setItem(
    TABS_KEY,
    JSON.stringify({ [LOCAL_SERVER_ID]: { [AGENT_ID]: { open: props.open, active: props.active } } }),
  );
  const app = createAppDom();
  onSettled(() => {
    const root = app.dom.root;
    if (!root) return;
    const observer = new MutationObserver(() => {
      if (openChat(root, AGENT_ID)) observer.disconnect();
    });
    observer.observe(root, { subtree: true, childList: true });
    return () => observer.disconnect();
  });
  return (
    <div class="agent-threads-story" ref={app.attach}>
      <PrototypeApp options={options} />
    </div>
  );
}

const meta = {
  title: "Conversation/Agent threads",
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Tabs: Story = {
  render: () => <AgentThreadsApp open={["pricing", "competitors", "release", "links"]} active={null} />,
};

export const UnreadThreads: Story = {
  render: () => (
    <AgentThreadsApp open={["pricing", "competitors", "release", "links"]} active={null} options={UNREAD_OPTIONS} />
  ),
};

export const SideThread: Story = {
  render: () => <AgentThreadsApp open={["pricing", "competitors"]} active="pricing" />,
};

export const ThreadWithQueue: Story = {
  render: () => <AgentThreadsApp open={["competitors"]} active="competitors" options={THREAD_QUEUE_OPTIONS} />,
};

export const QueuedThread: Story = {
  render: () => <AgentThreadsApp open={["links"]} active="links" />,
};

export const Branch: Story = {
  render: () => <AgentThreadsApp open={["pricing", "pricing-short"]} active="pricing-short" />,
};

export const BranchOfDeletedThread: Story = {
  render: () => <AgentThreadsApp open={["pricing-orphan"]} active="pricing-orphan" />,
};

export const NoTabs: Story = { render: () => <AgentThreadsApp open={[]} active={null} /> };

const LONG_THREAD_ID = "long-thread";
const longThread: AgentTask = {
  id: LONG_THREAD_ID,
  agentId: AGENT_ID,
  threadId: `thread-${LONG_THREAD_ID}`,
  origin: "user",
  title: "Long conversation",
  state: "idle",
  outcome: "completed",
  hold: null,
  activeTurnId: null,
  progress: null,
  error: null,
  queuedMessages: [],
  createdAt: "2026-08-19T09:00:00.000Z",
  updatedAt: "2026-08-19T10:00:00.000Z",
  closedAt: null,
};
const longMessages: ConversationMessage[] = Array.from({ length: 40 }, (_, index) => ({
  id: `long-${index}`,
  author: index % 2 === 0 ? "user" : "assistant",
  source: index % 2 === 0 ? "user" : "assistant",
  text: `Message ${index + 1}. ${"A long line of conversation text to make the thread scroll. ".repeat(6)}`,
  createdAt: new Date(Date.parse("2026-08-19T09:00:00.000Z") + index * 60_000).toISOString(),
  status: "completed",
}));
const longSnapshot: ConversationSnapshot = {
  agentId: AGENT_ID,
  threadId: longThread.threadId,
  activeTurnId: null,
  revision: 1,
  messages: longMessages,
};
const longThreadOptions: MockOpenBotOptions = {
  ...THREAD_OPTIONS,
  tasks: { [AGENT_ID]: [longThread] },
  taskConversations: { [LONG_THREAD_ID]: longSnapshot },
};

/** Runtime fixture for scroll-to-bottom on a long thread with the flag on. */
export const ThreadScrollNavigation: Story = {
  render: () => {
    localStorage.setItem("openbot:chat-scroll-navigation", "on");
    onCleanup(() => localStorage.removeItem("openbot:chat-scroll-navigation"));
    return <AgentThreadsApp open={[LONG_THREAD_ID]} active={LONG_THREAD_ID} options={longThreadOptions} />;
  },
};
