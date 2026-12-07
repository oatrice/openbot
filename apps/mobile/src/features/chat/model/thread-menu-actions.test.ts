// Imports are relative on purpose: vitest has no `@/` alias resolver.
import { describe, expect, it } from "vitest";
import { buildThreadMenuActions } from "../model/thread-menu-actions";

const labels = { newThread: "New thread", allThreads: "All threads" };

function task(id: string, title: string) {
  return { id, title };
}

describe("buildThreadMenuActions", () => {
  it("returns no rows for no tasks", () => {
    expect(buildThreadMenuActions({ tasks: [], reads: {}, activeId: "main", labels })).toEqual([]);
  });

  it("keeps a short title and marks an unread inactive thread", () => {
    const rows = buildThreadMenuActions({
      tasks: [task("t1", "Fix login")],
      reads: { t1: { unreadCount: 2 } },
      activeId: "main",
      labels,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "t1", title: "Fix login", unread: 2, active: false });
  });

  it("keeps every row for 20+ threads and flags the active one", () => {
    const tasks = Array.from({ length: 24 }, (_, index) => task(`t${index}`, `Thread ${index}`));
    const reads = Object.fromEntries(tasks.map((entry, index) => [entry.id, { unreadCount: index % 3 }]));
    const rows = buildThreadMenuActions({ tasks, reads, activeId: "t4", labels });

    expect(rows).toHaveLength(24);
    expect(rows.map((row) => row.id)).toEqual(tasks.map((entry) => entry.id));
    expect(rows.find((row) => row.id === "t4")?.active).toBe(true);
    expect(rows.find((row) => row.id === "t5")?.unread).toBe(2);
  });

  it("truncates at 34 characters plus an ellipsis without cutting a word in half", () => {
    const long = "Review the release notes and the migration checklist before shipping";
    const rows = buildThreadMenuActions({
      tasks: [task("t1", long)],
      reads: {},
      activeId: "main",
      labels,
    });
    const title = rows[0]?.title ?? "";

    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(35);
    expect(title.slice(0, -1).trimEnd()).toBe(long.slice(0, title.length - 1).trimEnd());
  });
});
