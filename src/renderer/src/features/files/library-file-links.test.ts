import type { LibraryFolder, StoredFileRow } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { libraryLinkAction, resolveLibraryLink } from "./library-file-links";

const folders: LibraryFolder[] = [
  { id: "plans", agentId: "a1", name: "Plans" },
  { id: "plans-2026", agentId: "a1", name: "2026", parentId: "plans" },
  { id: "notes", agentId: "a1", name: "Notes" },
  { id: "plans-a2", agentId: "a2", name: "Plans" },
];

function row(id: string, name: string, agentId: string, _folderId?: string): StoredFileRow {
  return {
    id,
    name,
    size: 12,
    kind: "file",
    mimeType: "text/markdown",
    previewKind: "text",
    previewUrl: `/attachments/${id}`,
    source: "attachment",
    agentId,
    conversation: null,
    messageId: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    status: "available",
    deletable: true,
  };
}

const rows: StoredFileRow[] = [
  row("a1-report", "report.md", "a1", "plans"),
  row("a1-plan", "plan.md", "a1", "plans"),
  row("a1-roadmap", "roadmap.md", "a1", "plans-2026"),
  row("a1-status", "status.md", "a1", "plans"),
  row("a1-root", "root.md", "a1"),
  row("a1-glossary", "glossary.md", "a1", "notes"),
  row("a1-space", "my plan.md", "a1", "plans"),
  row("a1-pdf", "guide.pdf", "a1", "plans"),
  row("a1-dup-1", "dup.md", "a1", "plans"),
  row("a1-dup-2", "dup.md", "a1", "notes"),
  row("a1-same-1", "same.md", "a1", "plans"),
  row("a1-same-2", "same.md", "a1", "plans"),
  row("a2-plan", "plan.md", "a2", "plans-a2"),
  row("a2-remote-1", "remote.md", "a2"),
  row("a3-remote-2", "remote.md", "a3"),
  row("a2-unique", "unique-a2.md", "a2"),
  { ...row("a1-hidden-glossary", "glossary.md", "a1", "plans"), status: "missing" },
];

const folderByFile: Record<string, string> = {
  "a1-report": "plans",
  "a1-plan": "plans",
  "a1-roadmap": "plans-2026",
  "a1-status": "plans",
  "a1-glossary": "notes",
  "a1-space": "plans",
  "a1-pdf": "plans",
  "a1-dup-1": "plans",
  "a1-dup-2": "notes",
  "a1-same-1": "plans",
  "a1-same-2": "plans",
  "a2-plan": "plans-a2",
};

function resolve(
  link: string,
  fromFileId = "a1-report",
  extra: Partial<Parameters<typeof resolveLibraryLink>[0]> = {},
) {
  return resolveLibraryLink({
    link,
    fromFileId,
    files: rows,
    folders,
    placement: folderByFile,
    ...extra,
  });
}

function fileId(result: ReturnType<typeof resolve>): string | null {
  return result.kind === "file" ? result.file.id : null;
}

describe("resolveLibraryLink", () => {
  it("opens a file in the same folder", () => {
    expect(fileId(resolve("plan.md"))).toBe("a1-plan");
  });

  it("opens a file with a dot prefix", () => {
    expect(fileId(resolve("./plan.md"))).toBe("a1-plan");
  });

  it("walks a nested child folder", () => {
    expect(fileId(resolve("2026/roadmap.md"))).toBe("a1-roadmap");
  });

  it("walks a backslash path", () => {
    expect(fileId(resolve("2026\\roadmap.md"))).toBe("a1-roadmap");
  });

  it("matches a folder name without case", () => {
    expect(fileId(resolve("plans/plan.md", "a1-root"))).toBe("a1-plan");
  });

  it("moves to the parent folder", () => {
    expect(fileId(resolve("../status.md", "a1-roadmap"))).toBe("a1-status");
  });

  it("reports a link that climbs above the root as outside", () => {
    expect(resolve("../../../plan.md", "a1-roadmap").kind).toBe("outside");
    expect(resolve("../plan.md", "a1-root").kind).toBe("outside");
  });

  it("decodes one percent-encoded layer", () => {
    expect(fileId(resolve("my%20plan.md"))).toBe("a1-space");
  });

  it("falls back to a unique file of the same agent", () => {
    expect(fileId(resolve("glossary.md"))).toBe("a1-glossary");
  });

  it("ignores rows the Library hides", () => {
    expect(fileId(resolve("glossary.md"))).toBe("a1-glossary");
    expect(resolve("glossary.md")).not.toEqual(expect.objectContaining({ kind: "ambiguous" }));
  });

  it("falls back to a unique file across agents", () => {
    expect(fileId(resolve("unique-a2.md"))).toBe("a2-unique");
  });

  it("reports an ambiguous name in the same agent", () => {
    const result = resolve("dup.md", "a1-root");
    expect(result).toEqual({ kind: "ambiguous", name: "dup.md", count: 2 });
  });

  it("reports an ambiguous name across agents", () => {
    const result = resolve("remote.md");
    expect(result).toEqual({ kind: "ambiguous", name: "remote.md", count: 2 });
  });

  it("reports two files with one name in one folder as ambiguous", () => {
    expect(resolve("same.md")).toEqual({ kind: "ambiguous", name: "same.md", count: 2 });
  });

  it("reports a missing file", () => {
    expect(resolve("gone.md")).toEqual({ kind: "missing", name: "gone.md" });
  });

  it("reports a missing folder segment", () => {
    expect(resolve("nope/plan.md")).toEqual({ kind: "missing", name: "plan.md" });
  });

  it("rejects absolute, home and drive paths as outside", () => {
    for (const link of ["/tmp/x.md", "~/x.md", "C:\\x.md", "file:///tmp/x.md"]) {
      expect(resolve(link).kind).toBe("outside");
    }
  });

  it("rejects OpenBot workspace paths as outside", () => {
    expect(resolve("OpenBot/Shared/x.md").kind).toBe("outside");
    expect(resolve("OpenBot/Agents/a/x.md").kind).toBe("outside");
  });

  it("rejects a URL scheme as outside", () => {
    expect(resolve("https://example.com/x.md").kind).toBe("outside");
    expect(resolve("mailto:someone@example.com").kind).toBe("outside");
  });

  it("drops a fragment before matching", () => {
    expect(fileId(resolve("plan.md#milestones"))).toBe("a1-plan");
  });

  it("reports an anchor-only link as missing", () => {
    expect(resolve("#milestones").kind).toBe("missing");
  });

  it("reports an empty link as missing", () => {
    expect(resolve("   ").kind).toBe("missing");
  });

  it("reports a control character as missing", () => {
    expect(resolve("plan\u0000.md").kind).toBe("missing");
  });

  it("returns the current file for a self link", () => {
    expect(fileId(resolve("plan.md", "a1-plan"))).toBe("a1-plan");
  });

  it("opens a non-Markdown target", () => {
    expect(fileId(resolve("guide.pdf"))).toBe("a1-pdf");
  });

  it("keeps exact matches ahead of case-insensitive matches", () => {
    expect(fileId(resolve("PLAN.md"))).toBe("a1-plan");
  });

  it("does not fall back by name for an explicit path that fails in its folder", () => {
    expect(resolve("2026/plan.md")).toEqual({ kind: "missing", name: "plan.md" });
    expect(resolve("2026/unique-a2.md").kind).toBe("missing");
  });

  it("keeps a dot-prefixed path in its folder", () => {
    expect(fileId(resolve("./plan.md"))).toBe("a1-plan");
  });

  it("strips a query string", () => {
    expect(fileId(resolve("plan.md?raw=1"))).toBe("a1-plan");
  });

  it("reports an incomplete list instead of guessing a fallback name", () => {
    expect(resolve("glossary.md", "a1-report", { truncated: true }).kind).toBe("incomplete");
    expect(fileId(resolve("plan.md", "a1-report", { truncated: true }))).toBe("a1-plan");
  });

  it("blocks an explicit path when the folder list is not available", () => {
    expect(resolve("2026/roadmap.md", "a1-report", { foldersKnown: false }).kind).toBe("folders-unavailable");
  });

  it("still resolves a bare name when the folder list is not available", () => {
    expect(fileId(resolve("glossary.md", "a1-report", { foldersKnown: false }))).toBe("a1-glossary");
  });
});

describe("libraryLinkAction", () => {
  it("opens a different file", () => {
    const result = resolve("plan.md");
    expect(libraryLinkAction(result, "a1-report")).toEqual({
      kind: "open",
      file: expect.objectContaining({ id: "a1-plan" }),
    });
  });

  it("does nothing for the current file", () => {
    expect(libraryLinkAction(resolve("plan.md", "a1-plan"), "a1-plan")).toEqual({ kind: "noop" });
  });

  it("maps missing, ambiguous, outside and unavailable results to notices", () => {
    expect(libraryLinkAction(resolve("gone.md"), "a1-report")).toEqual({
      kind: "notice",
      reason: "missing",
      name: "gone.md",
    });
    expect(libraryLinkAction(resolve("remote.md"), "a1-report")).toEqual({
      kind: "notice",
      reason: "ambiguous",
      name: "remote.md",
      count: 2,
    });
    expect(libraryLinkAction(resolve("/tmp/x.md"), "a1-report")).toEqual({
      kind: "notice",
      reason: "outside",
      name: "x.md",
    });
    expect(libraryLinkAction(resolve("2026/roadmap.md", "a1-report", { foldersKnown: false }), "a1-report")).toEqual({
      kind: "notice",
      reason: "folders",
      name: "roadmap.md",
    });
    expect(libraryLinkAction(resolve("glossary.md", "a1-report", { truncated: true }), "a1-report")).toEqual({
      kind: "notice",
      reason: "incomplete",
      name: "glossary.md",
    });
  });
});
