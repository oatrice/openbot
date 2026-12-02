import { describe, expect, it } from "vitest";
import type { ThreadItem } from "../protocol";
import { diffLineCounts, TurnFileChanges, workspaceChangePath } from "./file-changes";

const WORKSPACE = "/work/agent";

function observeChanges(changes: TurnFileChanges, item: ThreadItem, completed = true) {
  return changes.observe("turn-1", item, WORKSPACE, completed);
}

describe("TurnFileChanges", () => {
  it("keeps one row per path and sums the known line counts", () => {
    const changes = new TurnFileChanges();
    changes.begin("turn-1");
    const snapshot = observeChanges(changes, {
      type: "fileChange",
      status: "completed",
      changes: [
        { path: "src/a.ts", kind: { type: "update" }, diff: "@@ -1 +1,2 @@\n-old\n+new\n+more" },
        { path: "src/a.ts", kind: { type: "add" }, diff: "+\n+" },
        { path: "/tmp/out.txt", kind: { type: "delete" } },
      ],
    });

    expect(snapshot).toEqual({
      total: 2,
      files: [
        { path: "src/a.ts", kind: "add", additions: 4, deletions: 1 },
        { path: "/tmp/out.txt", kind: "delete", outside: true },
      ],
    });
  });

  it("ignores failed and incomplete tool calls", () => {
    const changes = new TurnFileChanges();
    changes.begin("turn-1");
    expect(
      observeChanges(changes, {
        type: "fileChange",
        status: "failed",
        changes: [{ path: "src/a.ts", kind: { type: "update" } }],
      }),
    ).toBeNull();
    expect(observeChanges(changes, { type: "fileChange", status: "completed", changes: [] }, false)).toBeNull();
  });

  it("takes the direct changes from a Claude or ACP tool call", () => {
    const changes = new TurnFileChanges();
    changes.begin("turn-1");
    const snapshot = changes.observe(
      "turn-1",
      {
        type: "toolCall",
        toolKind: "edit",
        status: "completed",
        fileChanges: [{ path: "src/b.ts", kind: "update", additions: 2, deletions: 1 }],
      },
      WORKSPACE,
      true,
    );

    expect(snapshot).toEqual({
      total: 1,
      files: [{ path: "src/b.ts", kind: "update", additions: 2, deletions: 1 }],
    });
  });

  it("caps the list and keeps the true total", () => {
    const changes = new TurnFileChanges();
    changes.begin("turn-1");
    const snapshot = observeChanges(changes, {
      type: "fileChange",
      status: "completed",
      changes: Array.from({ length: 60 }, (_, index) => ({ path: `src/file-${index}.ts`, kind: { type: "add" } })),
    });

    expect(snapshot?.total).toBe(60);
    expect(snapshot?.files).toHaveLength(50);
  });

  it("merges repeated observations and drops a finished turn", () => {
    const changes = new TurnFileChanges();
    changes.begin("turn-1");
    observeChanges(changes, {
      type: "fileChange",
      status: "completed",
      changes: [{ path: "src/a.ts", kind: { type: "update" } }],
    });
    observeChanges(changes, {
      type: "fileChange",
      status: "completed",
      changes: [{ path: "src/a.ts", kind: { type: "delete" } }],
    });

    expect(changes.take("turn-1")).toEqual({ total: 1, files: [{ path: "src/a.ts", kind: "delete" }] });
    expect(changes.snapshot("turn-1")).toBeNull();
  });
});

describe("workspaceChangePath", () => {
  it("makes an inside path relative and marks an outside path", () => {
    expect(workspaceChangePath(WORKSPACE, "src/a.ts")).toEqual({ path: "src/a.ts" });
    expect(workspaceChangePath(WORKSPACE, `${WORKSPACE}/src/a.ts`)).toEqual({ path: "src/a.ts" });
    expect(workspaceChangePath(WORKSPACE, "/tmp/out.txt")).toEqual({ path: "/tmp/out.txt", outside: true });
  });
});

describe("diffLineCounts", () => {
  it("counts added and removed lines without the file headers", () => {
    expect(diffLineCounts("--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n-old\n+new\n+more")).toEqual({
      additions: 2,
      deletions: 1,
    });
    expect(diffLineCounts("no diff here")).toEqual({});
  });
});
