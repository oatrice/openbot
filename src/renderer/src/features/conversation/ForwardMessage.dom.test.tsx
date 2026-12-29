// @ts-nocheck
import { ContextMenu } from "@openbot/ui";
import {
  ForwardMessageDialog,
  forwardedMessageText,
  forwardGroupsForServer,
} from "@openbot/ui/features/conversation/ForwardMessageDialog";
import { MessageMenuItems } from "@openbot/ui/features/conversation/MessageRendering";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const GROUPS = [
  {
    serverId: "local",
    serverName: "This computer",
    agents: [
      {
        agentId: "agent-a",
        name: "Alpha",
        threads: [{ threadId: "thread-1", title: "Research" }],
      },
    ],
  },
  {
    serverId: "srv-2",
    serverName: "Office server",
    agents: [{ agentId: "agent-b", name: "Bravo", threads: [] }],
  },
];

describe("forwardedMessageText", () => {
  it("prefixes the attribution line above the verbatim body", () => {
    expect(forwardedMessageText("hello", "Forwarded from Alpha · Main chat · Local")).toBe(
      "Forwarded from Alpha · Main chat · Local\n\nhello",
    );
  });
});

describe("forwardGroupsForServer", () => {
  it("lists threads only for the current agent", () => {
    const groups = forwardGroupsForServer(
      "local",
      "Local",
      [
        { id: "agent-a", name: "Alpha" },
        { id: "agent-b", name: "Bravo" },
      ],
      "agent-a",
      [{ id: "thread-1", title: "Research" }],
    );
    expect(groups).toEqual([
      {
        serverId: "local",
        serverName: "Local",
        agents: [
          { agentId: "agent-a", name: "Alpha", threads: [{ threadId: "thread-1", title: "Research" }] },
          { agentId: "agent-b", name: "Bravo", threads: [] },
        ],
      },
    ]);
  });
});

describe("ForwardMessageDialog", () => {
  it("groups targets by server and picks a thread", async () => {
    const onPick = vi.fn();
    render(() => (
      <ForwardMessageDialog open hasAttachments={false} groups={GROUPS} onPick={onPick} onClose={vi.fn()} />
    ));

    expect(await screen.findByText("This computer")).toBeTruthy();
    expect(screen.getByText("Office server")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Research/u }));
    expect(onPick).toHaveBeenCalledWith({ serverId: "local", agentId: "agent-a", threadId: "thread-1" });
  });

  it("picks an agent main chat without a thread id", async () => {
    const onPick = vi.fn();
    render(() => <ForwardMessageDialog open hasAttachments groups={GROUPS} onPick={onPick} onClose={vi.fn()} />);

    expect(await screen.findByText("Attachments are not forwarded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Bravo/u }));
    expect(onPick).toHaveBeenCalledWith({ serverId: "srv-2", agentId: "agent-b" });
  });
});

describe("MessageMenuItems forward action", () => {
  it("offers Forward message when the host provides onForward", async () => {
    const onForward = vi.fn();
    render(() => (
      <ContextMenu.Root>
        <ContextMenu.Trigger>
          <button type="button">Message actions</button>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content>
            <MessageMenuItems
              message={{ id: "m1", author: "agent", body: "Hello", time: "12:00" }}
              onReact={vi.fn()}
              onCopy={vi.fn()}
              onForward={onForward}
            />
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    ));

    fireEvent.contextMenu(screen.getByRole("button", { name: "Message actions" }));
    const item = await screen.findByRole("menuitem", { name: "Forward message" });
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);
    expect(onForward).toHaveBeenCalledTimes(1);
  });
});
