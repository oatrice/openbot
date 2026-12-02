import { translateFor } from "@openbot/i18n";
import { MarkdownMessageText } from "@openbot/ui/features/conversation/MarkdownMessageText";
import { render, screen } from "@solidjs/testing-library";
import { expect, it, vi } from "vitest";

const ENGLISH = translateFor("en");
const FILES = [
  { path: "/tmp/openbot-file-link-preview/preview.md", name: "preview.md" },
  { path: "/tmp/openbot-file-link-preview/notes.txt", name: "notes.txt" },
  { path: "/tmp/openbot-file-link-preview/guide.pdf", name: "guide.pdf" },
];

function workspaceFileButton(name: string): HTMLButtonElement {
  const label = ENGLISH("chat.file.openWorkspace", { name });
  const button = screen.getByRole("button", { name: label });
  if (!(button instanceof HTMLButtonElement)) throw new Error(`Expected a button for ${label}`);
  return button;
}

it("opens absolute local file references from a reply as workspace file previews", () => {
  for (const file of FILES) {
    const onOpenWorkspaceFile = vi.fn();
    const { unmount } = render(() => (
      <MarkdownMessageText
        body={`Here is the file: \`${file.path}\``}
        agents={[]}
        onSelectAgent={vi.fn()}
        onOpenLink={vi.fn()}
        onOpenWorkspaceFile={onOpenWorkspaceFile}
      />
    ));

    workspaceFileButton(file.name).click();
    expect(onOpenWorkspaceFile).toHaveBeenCalledWith(file.path, undefined);
    unmount();
  }
});

it("opens local file links wrapped in angle brackets as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body="[preview.md](</tmp/openbot-file-link-preview/preview.md>)"
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("preview.md").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("/tmp/openbot-file-link-preview/preview.md", undefined);
});

it("keeps ordinary web links as browser links rather than file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body="[docs](https://example.com/preview.md)"
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  expect(screen.queryByRole("button", { name: ENGLISH("chat.file.openWorkspace", { name: "preview.md" }) })).toBeNull();
  expect(onOpenWorkspaceFile).not.toHaveBeenCalled();
});
