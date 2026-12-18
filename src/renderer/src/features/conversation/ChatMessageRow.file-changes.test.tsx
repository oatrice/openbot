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
  body: "Updated files",
  time: "10:00",
  createdAt: "2020-01-01T10:00:00.000Z",
  fileChanges: {
    total: 1,
    files: [{ path: "src/a.ts", kind: "update", additions: 2, deletions: 1 }],
  },
};

describe("ChatMessageRow changed files", () => {
  it("renders the changed files card and opens a workspace file", async () => {
    const onOpenWorkspaceFile = vi.fn();
    render(() => (
      <ChatMessageRow
        message={message}
        author={{ kind: "agent", name: agent.name, agent }}
        agents={[agent]}
        onSelectAgent={vi.fn()}
        onOpenLink={vi.fn()}
        onPreview={vi.fn()}
        onAttachmentAction={vi.fn()}
        onOpenWorkspaceFile={onOpenWorkspaceFile}
      />
    ));

    const header = screen.getByRole("button", { name: "Changed files: 1" });
    header.click();
    (await screen.findByRole("button", { name: "Open src/a.ts" })).click();

    expect(screen.getByText("src/a.ts")).toBeTruthy();
    expect(onOpenWorkspaceFile).toHaveBeenCalledWith("src/a.ts");
  });

  it("does not render the agent card on the user's own message", () => {
    render(() => (
      <ChatMessageRow
        message={message}
        author={{ kind: "you", name: "You" }}
        agents={[agent]}
        onSelectAgent={vi.fn()}
        onOpenLink={vi.fn()}
        onPreview={vi.fn()}
        onAttachmentAction={vi.fn()}
      />
    ));

    expect(screen.queryByRole("button", { name: "Changed files: 1" })).toBeNull();
  });
});
