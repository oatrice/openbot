import { describe, expect, it } from "vitest";
import {
  backLibraryViewer,
  closeLibraryViewer,
  EMPTY_LIBRARY_VIEWER_HISTORY,
  LIBRARY_VIEWER_HISTORY_LIMIT,
  openLibraryViewer,
  openLibraryViewerLinked,
} from "./library-viewer-history";

describe("library viewer history", () => {
  it("starts empty", () => {
    expect(EMPTY_LIBRARY_VIEWER_HISTORY).toEqual({ current: null, back: [] });
  });

  it("opens the first file without history", () => {
    expect(openLibraryViewer("report.md")).toEqual({ current: "report.md", back: [] });
  });

  it("pushes the current file when a linked file opens", () => {
    const first = openLibraryViewer("report.md");
    expect(openLibraryViewerLinked(first, "plan.md")).toEqual({
      current: "plan.md",
      back: ["report.md"],
    });
  });

  it("keeps the chain order for nested links", () => {
    const first = openLibraryViewer("report.md");
    const second = openLibraryViewerLinked(first, "plan.md");
    expect(openLibraryViewerLinked(second, "notes.md")).toEqual({
      current: "notes.md",
      back: ["report.md", "plan.md"],
    });
  });

  it("returns to the previous file and consumes one entry", () => {
    const first = openLibraryViewer("report.md");
    const second = openLibraryViewerLinked(first, "plan.md");
    expect(backLibraryViewer(second)).toEqual({ current: "report.md", back: [] });
  });

  it("does nothing when there is no back entry", () => {
    const first = openLibraryViewer("report.md");
    expect(backLibraryViewer(first)).toBe(first);
    expect(backLibraryViewer(EMPTY_LIBRARY_VIEWER_HISTORY)).toBe(EMPTY_LIBRARY_VIEWER_HISTORY);
  });

  it("links from an empty viewer as a first open", () => {
    expect(openLibraryViewerLinked(EMPTY_LIBRARY_VIEWER_HISTORY, "plan.md")).toEqual({
      current: "plan.md",
      back: [],
    });
  });

  it("caps the history", () => {
    let history = openLibraryViewer("0");
    for (let index = 1; index <= LIBRARY_VIEWER_HISTORY_LIMIT + 5; index += 1) {
      history = openLibraryViewerLinked(history, String(index));
    }
    expect(history.back).toHaveLength(LIBRARY_VIEWER_HISTORY_LIMIT);
    expect(history.back.at(-1)).toBe(String(LIBRARY_VIEWER_HISTORY_LIMIT + 4));
  });

  it("clears on close", () => {
    const history = openLibraryViewerLinked(openLibraryViewer("report.md"), "plan.md");
    expect(closeLibraryViewer()).toEqual({ current: null, back: [] });
    expect(history.current).toBe("plan.md");
  });
});
