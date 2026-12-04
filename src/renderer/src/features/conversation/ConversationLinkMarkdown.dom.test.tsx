import { MarkdownMessageText } from "@openbot/ui/features/conversation/MarkdownMessageText";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { expect, it, vi } from "vitest";

const AGENT_ID = "agent-0ac3754a-3959-4685-b5d0-7a2f9a090b8f";
const MESSAGE_ID = "0f8a1f9e-7c1b-4b74-9a51-2b8f1f0f9a11";
const LINK = `openbot://message/${MESSAGE_ID}?agent=${AGENT_ID}`;

it("renders a pasted conversation link as a clickable in-app link", async () => {
  const onOpenLink = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={`See ${LINK} for the context.`}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={onOpenLink}
    />
  ));

  fireEvent.click(await screen.findByText(LINK));
  expect(onOpenLink).toHaveBeenCalledWith(LINK);
});

it("leaves a conversation link that does not parse as plain text", async () => {
  const onOpenLink = vi.fn();
  const broken = "openbot://message/";
  render(() => (
    <MarkdownMessageText body={`See ${broken}`} agents={[]} onSelectAgent={vi.fn()} onOpenLink={onOpenLink} />
  ));

  expect(screen.queryByText(broken)).toBeNull();
  expect(onOpenLink).not.toHaveBeenCalled();
});

it("keeps a Markdown-style conversation link clickable in the app", async () => {
  const onOpenLink = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={`[the earlier message](${LINK})`}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={onOpenLink}
    />
  ));

  fireEvent.click(await screen.findByRole("link", { name: /the earlier message/u }));
  expect(onOpenLink).toHaveBeenCalledWith(LINK);
});
