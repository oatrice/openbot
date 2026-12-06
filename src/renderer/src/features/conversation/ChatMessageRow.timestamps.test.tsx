import type { AgentMessage, AgentProfile } from "@openbot/ui/data";
import { ChatMessageRow } from "@openbot/ui/features/conversation/ChatMessageRow";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const agent = {
  id: "bot-a",
  name: "Bot A",
  title: "Assistant",
  description: "Test agent",
  notifications: false,
  provider: "opencode",
  model: "test-model",
  reasoningEffort: "medium",
  threadId: null,
  avatarSeed: "bot-a",
  avatarHue: null,
  avatarUrl: null,
  time: "now",
  preview: "",
} satisfies AgentProfile;

const message: AgentMessage = {
  id: "m1",
  author: "agent",
  body: "Hello",
  time: "10:00",
  createdAt: "2020-01-01T10:00:00.000Z",
};

function renderRow(
  props: { actionTime?: boolean; showAuthor?: boolean; showTime?: boolean; timeVisible?: boolean } = {},
) {
  return render(() => (
    <ChatMessageRow
      message={message}
      author={{ kind: "agent", name: agent.name, agent }}
      agents={[agent]}
      actionRow
      showAuthor={props.showAuthor}
      showTime={props.showTime}
      actionTime={props.actionTime ?? true}
      timeVisible={props.timeVisible}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onPreview={vi.fn()}
      onAttachmentAction={vi.fn()}
    />
  ));
}

describe("ChatMessageRow timestamp", () => {
  it("renders the time when the action row time is on", () => {
    renderRow({ actionTime: true });

    expect(screen.getByText(/10:00/)).toBeTruthy();
    expect(screen.queryByText(/2020/)).toBeNull();
  });

  it("renders no time when the action row time is off", () => {
    renderRow({ actionTime: false });

    expect(screen.queryByText(/10:00/)).toBeNull();
  });

  it("renders one time on an author row with the static time", () => {
    renderRow({ showAuthor: true, timeVisible: true });

    expect(screen.getAllByText(/10:00/)).toHaveLength(1);
  });

  it("does not add an action-row time when the header time is shown", () => {
    renderRow({ showAuthor: true, showTime: true, timeVisible: true });

    expect(screen.getAllByText(/10:00/)).toHaveLength(1);
  });
});
