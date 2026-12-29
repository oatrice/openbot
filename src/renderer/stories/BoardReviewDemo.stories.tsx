// @ts-nocheck
import type { AgentMessage } from "@openbot/ui/data";
import { BrowserPageCover } from "@openbot/ui/features/browser/browser-page-cover";
import { ChatMessageRow } from "@openbot/ui/features/conversation/ChatMessageRow";
import { MarkdownMessageText } from "@openbot/ui/features/conversation/MarkdownMessageText";
import { SidePanelHeader } from "@openbot/ui/features/conversation/SidePanel";
import type { ThreadItem } from "@openbot/ui/features/conversation/threads/thread-types";
import type { JSX } from "@solidjs/web";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { ThreadTabs } from "../../../packages/ui/src/features/conversation/threads/ThreadTabs";
import { STORY_AGENTS } from "./fixtures";

const message: AgentMessage = {
  id: "board-review",
  author: "agent",
  body: "I finished the billing refactor and added the migration guard. The preview is ready for your review.",
  time: "10:42",
  kind: "text",
  fileChanges: {
    total: 3,
    files: [
      { path: "src/backend/billing/plan.ts", kind: "update", additions: 18, deletions: 4 },
      { path: "src/backend/billing/plan.test.ts", kind: "add", additions: 42, deletions: 0 },
      { path: "docs/plans/legacy-billing.md", kind: "delete" },
    ],
  },
};

const thread: ThreadItem = {
  id: "thread-review",
  kind: "side",
  title: "Billing review",
  updatedAt: "2026-12-02T10:42:00.000Z",
  status: { kind: "idle" },
};

function Frame(props: { children: JSX.Element }) {
  return (
    <div
      style={{
        display: "grid",
        gap: "24px",
        padding: "32px",
        "min-height": "100vh",
        background: "var(--openbot-bg-canvas)",
        color: "var(--openbot-text-primary)",
      }}
    >
      {props.children}
    </div>
  );
}

const meta = {
  title: "Board review/Issue demos",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ChangedFiles: Story = {
  render: () => (
    <Frame>
      <div style={{ "max-width": "860px" }}>
        <ChatMessageRow
          message={message}
          author={{ kind: "agent", name: "Build" }}
          showAuthor
          showTime
          agents={STORY_AGENTS}
          onSelectAgent={() => undefined}
          onOpenLink={() => undefined}
          onPreview={() => undefined}
          onAttachmentAction={() => undefined}
          onOpenWorkspaceFile={() => undefined}
        />
      </div>
    </Frame>
  ),
};

export const CloseAllTabs: Story = {
  render: () => (
    <Frame>
      <div style={{ "max-width": "860px" }}>
        <BrowserPageCover value={() => () => undefined}>
          <SidePanelHeader
            panes={["browser", "files", "threads"]}
            selected="browser"
            available={["browser", "files", "threads", "settings"]}
            maximized={false}
            moves={[]}
            onSelect={() => undefined}
            onClose={() => undefined}
            onToggleMaximized={() => undefined}
            onCollapse={() => undefined}
            files={{
              items: [{ key: "brief.pdf", name: "brief.pdf", folder: false }],
              selectedKey: null,
              onSelect: () => undefined,
              onClose: () => undefined,
              onMove: () => undefined,
            }}
          />
        </BrowserPageCover>
      </div>
    </Frame>
  ),
};

export const MarkAsUnread: Story = {
  render: () => (
    <Frame>
      <div style={{ "max-width": "860px" }}>
        <ThreadTabs
          threads={[thread]}
          tabs={[thread]}
          archived={[]}
          activeId={thread.id}
          canStartNew
          onOpen={() => undefined}
          onNew={() => undefined}
          onClose={() => undefined}
          onCloseOthers={() => undefined}
          onCloseToTheLeft={() => undefined}
          onCloseToTheRight={() => undefined}
          onMove={() => undefined}
          onRestore={() => undefined}
          onMarkUnread={() => undefined}
          canMarkUnread={() => true}
        />
      </div>
    </Frame>
  ),
};

export const OpenInDefaultBrowser: Story = {
  render: () => (
    <Frame>
      <div style={{ "max-width": "680px", "font-size": "15px" }}>
        <MarkdownMessageText
          body="The release guide is at [OpenBot docs](https://openbot.run/docs). Right-click the link for the one-click default-browser action."
          agents={[]}
          onSelectAgent={() => undefined}
          onOpenLink={() => undefined}
          onOpenLinkExternally={() => undefined}
        />
      </div>
    </Frame>
  ),
};
