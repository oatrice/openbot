// @ts-nocheck
import type { AgentMessage, AgentProfile } from "@openbot/ui/data";
import { AgentThreadView } from "@openbot/ui/features/conversation/threads/AgentThreadView";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";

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

const messages: AgentMessage[] = [
  { id: "m1", author: "agent", body: "First day", time: "10:00", createdAt: "2020-01-01T10:00:00.000Z" },
  { id: "m2", author: "agent", body: "Second day", time: "11:30", createdAt: "2020-01-02T11:30:00.000Z" },
];

function renderThread(chatTimestamps?: boolean, compactMessageActions?: boolean) {
  return render(() => (
    <AgentThreadView
      task={null}
      limit={1}
      agent={agent}
      agents={[agent]}
      messages={messages}
      chatTimestamps={chatTimestamps}
      compactMessageActions={compactMessageActions}
      draft=""
      onDraftChange={() => undefined}
      onSend={() => Promise.resolve(true)}
      onStop={() => undefined}
      onOpenLink={() => undefined}
      onPreview={() => undefined}
      onAttachmentAction={() => undefined}
      onRespondApproval={() => Promise.resolve(true)}
    />
  ));
}

describe("AgentThreadView timestamps", () => {
  it("shows a day divider and the time of every row in compact mode", () => {
    renderThread(true, true);

    const markers = screen.getAllByText(/2020/);
    expect(markers).toHaveLength(2);

    screen.getByText("First day");
    screen.getByText("Second day");
    screen.getByText(/10:00/);
    screen.getByText(/11:30/);
  });

  it("hides the dividers and the times when the setting is off", () => {
    renderThread(false, false);

    expect(screen.queryByText(/2020/)).toBeNull();
    expect(screen.queryByText(/10:00/)).toBeNull();
    expect(screen.queryByText(/11:30/)).toBeNull();
  });
});
