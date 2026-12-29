// @ts-nocheck
import { ContextMenu } from "@openbot/ui";
import { MessageMenuItems } from "@openbot/ui/features/conversation/MessageRendering";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { expect, it, vi } from "vitest";

const message = {
  id: "0f8a1f9e-7c1b-4b74-9a51-2b8f1f0f9a11",
  author: "agent" as const,
  body: "Hello",
  time: "12:00",
};

function renderMenu(onCopyLink: (() => void) | undefined) {
  const result = render(() => (
    <ContextMenu.Root>
      <ContextMenu.Trigger>
        <button type="button">Message actions</button>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content>
          <MessageMenuItems message={message} onReact={vi.fn()} onCopy={vi.fn()} onCopyLink={onCopyLink} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  ));
  fireEvent.contextMenu(screen.getByRole("button", { name: "Message actions" }));
  return result;
}

it("offers Copy link when a link can be built", async () => {
  renderMenu(vi.fn());
  expect(await screen.findByText("Copy link")).toBeInTheDocument();
});

it("hides Copy link when the message has no usable context", async () => {
  renderMenu(undefined);
  expect(await screen.findByText("Copy message")).toBeInTheDocument();
  expect(screen.queryByText("Copy link")).toBeNull();
});
