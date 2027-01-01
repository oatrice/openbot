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

it("opens absolute local file links with spaces as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"[index.html](/Users/oatrice/Software Project/video-studio/03-vertical/dashboard/index.html)"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("index.html").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith(
    "/Users/oatrice/Software Project/video-studio/03-vertical/dashboard/index.html",
    undefined,
  );
});

it("passes percent-encoded local file links through for backend decode", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"[index.html](/Users/oatrice/Software%20Project/video-studio/03-vertical/dashboard/index.html)"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("index.html").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith(
    "/Users/oatrice/Software%20Project/video-studio/03-vertical/dashboard/index.html",
    undefined,
  );
});

it("keeps %2520 encoded (no frontend double-decode)", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"[index.html](/Users/oatrice/Software%2520Project/index.html)"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("index.html").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("/Users/oatrice/Software%2520Project/index.html", undefined);
});

it("opens relative file links as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"[index.html](03-vertical/dashboard/index.html)"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("index.html").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("03-vertical/dashboard/index.html", undefined);
});

it("opens ./ relative file links with spaces as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"[index.html](./03 vertical/dashboard/index.html)"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("index.html").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("./03 vertical/dashboard/index.html", undefined);
});

it("opens ../ relative file links with spaces as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"[index.html](../03 vertical/dashboard/index.html)"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("index.html").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("../03 vertical/dashboard/index.html", undefined);
});

it("does not rewrite file-like links inside inline code spans", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"Use `[index.html](/Users/oatrice/Software Project/video-studio/index.html)` as example"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  expect(screen.queryByRole("button", { name: ENGLISH("chat.file.openWorkspace", { name: "index.html" }) })).toBeNull();
  expect(onOpenWorkspaceFile).not.toHaveBeenCalled();
});

it("does not rewrite file-like links inside multi-backtick code spans", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"Use ``[index.html](/Users/oatrice/Software Project/video-studio/index.html)`` as example"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  expect(screen.queryByRole("button", { name: ENGLISH("chat.file.openWorkspace", { name: "index.html" }) })).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(onOpenWorkspaceFile).not.toHaveBeenCalled();
});

it("does not rewrite file-like links inside multiline code spans", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body={"Use `[index.html](/Users/oatrice/Software Project/video-studio/index.html)\ncontinued` as example"}
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  expect(screen.queryByRole("button", { name: ENGLISH("chat.file.openWorkspace", { name: "index.html" }) })).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(onOpenWorkspaceFile).not.toHaveBeenCalled();
});

it("opens local file links with spaces as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body="[my file](/tmp/openbot-file-link-preview/my file.md)"
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("my file.md").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("/tmp/openbot-file-link-preview/my file.md", undefined);
});

it("opens encoded local file links once without double-decoding", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body="[my file](</tmp/openbot-file-link-preview/my%20file.md>)"
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("my file.md").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("/tmp/openbot-file-link-preview/my%20file.md", undefined);
});

it("opens relative local file links with spaces as workspace file previews", () => {
  const onOpenWorkspaceFile = vi.fn();
  render(() => (
    <MarkdownMessageText
      body="[notes](./my notes/report.md)"
      agents={[]}
      onSelectAgent={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenWorkspaceFile={onOpenWorkspaceFile}
    />
  ));

  workspaceFileButton("report.md").click();
  expect(onOpenWorkspaceFile).toHaveBeenCalledWith("./my notes/report.md", undefined);
});
