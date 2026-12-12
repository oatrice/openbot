import type { FilePreview, LibraryFolder, StoredFileRow } from "@openbot/contracts/ipc";
import FilePreviewPanel from "@openbot/ui/features/conversation/FilePreviewPanel";
import { createSignal, For, Show } from "solid-js";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { resolveLibraryLink } from "../src/features/files/library-file-links";
import {
  backLibraryViewer,
  type LibraryViewerHistory,
  openLibraryViewer,
  openLibraryViewerLinked,
} from "../src/features/files/library-viewer-history";

const AGENT = "agent-advisor";

const folders: LibraryFolder[] = [
  { id: "plans", agentId: AGENT, name: "Plans" },
  { id: "plans-2026", agentId: AGENT, name: "2026", parentId: "plans" },
  { id: "notes", agentId: AGENT, name: "Notes" },
];

function row(id: string, name: string, _folderId?: string): StoredFileRow {
  return {
    id,
    name,
    size: 128,
    kind: "file",
    mimeType: name.endsWith(".md") ? "text/markdown" : "text/plain",
    previewKind: "text",
    previewUrl: `/attachments/${id}`,
    source: "attachment",
    agentId: AGENT,
    conversation: null,
    messageId: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    status: "available",
    deletable: true,
  };
}

const REPORT = row("report", "report.md", "plans");

const files: StoredFileRow[] = [
  REPORT,
  row("plan", "plan.md", "plans"),
  row("roadmap", "roadmap.md", "plans-2026"),
  row("notes", "notes.txt", "notes"),
];

const placement: Record<string, string> = {
  report: "plans",
  plan: "plans",
  roadmap: "plans-2026",
  notes: "notes",
};

const bodies: Record<string, string> = {
  "report.md": `# Release report

The Library keeps the documents that agents saved. Follow a link to read the target in this panel.

- [Plan](plan.md)
- [2026 roadmap](2026/roadmap.md)
- [Wrong path](2026/plan.md)
- [Deployment notes](notes.txt)
- [Missing file](archive.md)
- [OpenBot site](https://openbot.run)

## Status

All six checks pass. The Library list stays on the left; the reader never leaves it.`,
  "plan.md": `# Plan

## Milestones

1. Resolve a link in its Library folder.
2. Fall back to a unique name for the same agent.
3. Keep a Back step.

[Back to the report](report.md)`,
  "roadmap.md": `# 2026 roadmap

| Quarter | Theme |
| :--- | :--- |
| Q1 | Library links |
| Q2 | Folder search |

[Back to the report](../report.md)`,
  "notes.txt": `Deployment notes
================

- Revert one commit to roll back.
- No database migration.
- No wire contract change.`,
};

function previewFor(name: string): FilePreview {
  const body = bodies[name] ?? "";
  const bytes = new TextEncoder().encode(body);
  const markdown = name.endsWith(".md");
  return {
    name,
    size: bytes.length,
    mimeType: markdown ? "text/markdown" : "text/plain",
    previewKind: markdown ? "markdown" : "text",
    bytes,
  };
}

interface Viewing {
  file: StoredFileRow;
  preview: FilePreview;
}

const INITIAL_VIEWING: Viewing = { file: REPORT, preview: previewFor("report.md") };

function LibraryLinksDemo() {
  const [history, setHistory] = createSignal<LibraryViewerHistory<Viewing>>(openLibraryViewer(INITIAL_VIEWING));
  const [afterFix, setAfterFix] = createSignal(true);
  const [notice, setNotice] = createSignal("");
  const viewing = (): Viewing => history().current ?? INITIAL_VIEWING;

  const openFile = (file: StoredFileRow) => {
    setHistory(openLibraryViewer({ file, preview: previewFor(file.name) }));
    setNotice("");
  };

  const follow = (link: string) => {
    const result = resolveLibraryLink({
      link,
      fromFileId: viewing().file.id,
      files,
      folders,
      placement,
    });
    if (result.kind === "file") {
      setNotice("");
      setHistory(openLibraryViewerLinked(history(), { file: result.file, preview: previewFor(result.file.name) }));
      return;
    }
    if (result.kind === "ambiguous") setNotice(`${result.count} Library files are named “${result.name}”.`);
    else if (result.kind === "outside") setNotice(`“${result.name}” is outside the Library.`);
    else setNotice(`No Library file is named “${result.name}”.`);
  };

  const goBack = () => {
    setHistory(backLibraryViewer(history()));
    setNotice("");
  };

  const folderLabel = (folderId: string) => folders.find((folder) => folder.id === folderId)?.name ?? "Library";

  return (
    <div
      class="library-links-demo"
      style={{
        display: "flex",
        height: "100vh",
        overflow: "hidden",
        background: "var(--openbot-bg-canvas)",
        color: "var(--openbot-text-primary)",
        "font-family": "var(--openbot-font-sans)",
      }}
    >
      <aside
        style={{
          display: "flex",
          width: "340px",
          "min-width": "340px",
          "flex-direction": "column",
          gap: "18px",
          padding: "26px 22px",
          "border-right": "1px solid var(--openbot-border)",
          background: "var(--openbot-bg-surface)",
        }}
      >
        <header>
          <p
            style={{
              margin: "0 0 6px",
              "font-size": "11px",
              "letter-spacing": "0.12em",
              "text-transform": "uppercase",
              color: "var(--openbot-text-muted)",
            }}
          >
            Library · issue #40
          </p>
          <h1 style={{ margin: "0 0 6px", "font-size": "22px", "line-height": "1.2" }}>Markdown links</h1>
          <p style={{ margin: 0, color: "var(--openbot-text-secondary)", "font-size": "13px", "line-height": "1.5" }}>
            {afterFix()
              ? "Follow a link to open the target beside it, then step back."
              : "Before the fix: local links render as plain text."}
          </p>
        </header>

        <button
          type="button"
          onClick={() => {
            setAfterFix(!afterFix());
            setNotice("");
          }}
          style={{
            padding: "9px 14px",
            "border-radius": "999px",
            border: "1px solid var(--openbot-border)",
            background: "var(--openbot-bg-canvas)",
            color: "var(--openbot-text-primary)",
            "font-size": "13px",
            "font-weight": "600",
            cursor: "pointer",
          }}
        >
          {afterFix() ? "Show before fix" : "Show after fix"}
        </button>

        <nav aria-label="Library files" style={{ display: "flex", "flex-direction": "column", gap: "14px" }}>
          <For each={["plans", "plans-2026", "notes"]}>
            {(folderId) => (
              <section>
                <p
                  style={{
                    margin: "0 0 6px",
                    "font-size": "11px",
                    "text-transform": "uppercase",
                    "letter-spacing": "0.08em",
                    color: "var(--openbot-text-muted)",
                  }}
                >
                  {folderLabel(folderId)}
                </p>
                <For each={files.filter((file) => placement[file.id] === folderId)}>
                  {(file) => (
                    <button
                      type="button"
                      aria-label={`Open ${file.name}`}
                      onClick={() => openFile(file)}
                      style={{
                        display: "flex",
                        width: "100%",
                        "align-items": "center",
                        gap: "10px",
                        padding: "9px 10px",
                        "border-radius": "9px",
                        border:
                          viewing().file.id === file.id ? "1px solid var(--openbot-accent)" : "1px solid transparent",
                        background:
                          viewing().file.id === file.id
                            ? "color-mix(in oklab, var(--openbot-accent) 12%, transparent)"
                            : "transparent",
                        color: "var(--openbot-text-primary)",
                        "font-size": "14px",
                        cursor: "pointer",
                        "text-align": "left",
                      }}
                    >
                      <span aria-hidden="true" style={{ color: "var(--openbot-text-muted)" }}>
                        ▤
                      </span>
                      {file.name}
                    </button>
                  )}
                </For>
              </section>
            )}
          </For>
        </nav>

        <Show when={notice()}>
          <p
            role="status"
            style={{
              margin: "auto 0 0",
              padding: "10px 12px",
              "border-radius": "9px",
              border: "1px solid var(--openbot-border)",
              background: "var(--openbot-bg-canvas)",
              color: "var(--openbot-text-secondary)",
              "font-size": "12px",
              "line-height": "1.45",
            }}
          >
            {notice()}
          </p>
        </Show>
      </aside>

      <main
        style={{
          display: "flex",
          flex: "1",
          "min-width": "0",
          "justify-content": "flex-end",
          height: "100%",
          "--browser-panel-width": "760px",
        }}
      >
        <div style={{ width: "760px", "max-width": "100%", height: "100%" }}>
          <FilePreviewPanel
            readWidth={() => 760}
            onResizeEnd={() => undefined}
            onResetWidth={() => undefined}
            readWrapLines={() => false}
            onWrapLinesChange={() => undefined}
            preview={viewing().preview}
            agents={[]}
            maxWidth={() => 760}
            onWidthChange={() => undefined}
            onOpenLink={(url) => setNotice(`Opens in the browser: ${url}`)}
            onOpenSharedFile={() => undefined}
            onOpenLibraryFile={afterFix() ? follow : undefined}
            onOpenExternally={() => undefined}
            onDownload={() => undefined}
            onBack={history().back.length > 0 ? goBack : undefined}
            onClose={() => openFile(REPORT)}
          />
        </div>
      </main>
    </div>
  );
}

const meta = {
  title: "Files/Library Markdown links",
  parameters: { layout: "fullscreen", a11y: { test: "off" } },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Demo: Story = {
  render: () => <LibraryLinksDemo />,
};
