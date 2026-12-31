// @vitest-environment node
import { describe, expect, it } from "vitest";
import { canOpenWorkspaceFilePath } from "./workspace-file-open-policy";

describe("canOpenWorkspaceFilePath", () => {
  it("allows any path inside workspace", () => {
    expect(canOpenWorkspaceFilePath("/workspace/bin/tool", true)).toBe(true);
  });

  it("allows safe file extensions outside workspace", () => {
    expect(canOpenWorkspaceFilePath("/outside/index.html", false)).toBe(true);
    expect(canOpenWorkspaceFilePath("/outside/notes.md", false)).toBe(true);
    expect(canOpenWorkspaceFilePath("/outside/photo.png", false)).toBe(true);
    expect(canOpenWorkspaceFilePath("/outside/report.pdf", false)).toBe(true);
  });

  it("blocks executable or unknown files outside workspace", () => {
    expect(canOpenWorkspaceFilePath("/outside/run.sh", false)).toBe(false);
    expect(canOpenWorkspaceFilePath("/outside/tool.exe", false)).toBe(false);
    expect(canOpenWorkspaceFilePath("/outside/tool", false)).toBe(false);
    expect(canOpenWorkspaceFilePath("/outside/App.command", false)).toBe(false);
  });
});
