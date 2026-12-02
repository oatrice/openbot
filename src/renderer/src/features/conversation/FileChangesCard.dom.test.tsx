import { FileChangesCard } from "@openbot/ui/features/conversation/FileChangesCard";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

const changes = {
  total: 3,
  files: [
    { path: "src/a.ts", kind: "update" as const, additions: 12, deletions: 3 },
    { path: "src/new.ts", kind: "add" as const, additions: 4, deletions: 0, outside: true as const },
    { path: "src/old.ts", kind: "delete" as const },
  ],
};

describe("FileChangesCard", () => {
  it("starts collapsed and expands from the header", async () => {
    render(() => <FileChangesCard changes={changes} />);
    const header = screen.getByRole("button", { name: "Changed files: 3" });

    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("src/a.ts")).toBeNull();

    header.click();

    await waitFor(() => expect(header.getAttribute("aria-expanded")).toBe("true"));
    expect(screen.getByText("src/a.ts")).toBeTruthy();
    expect(screen.getByText("src/new.ts")).toBeTruthy();
    expect(screen.getByText("src/old.ts")).toBeTruthy();
    expect(screen.getByText("Outside workspace")).toBeTruthy();
  });

  it("opens a changed file and leaves a deleted file inactive", async () => {
    const onOpenFile = vi.fn();
    render(() => <FileChangesCard changes={changes} onOpenFile={onOpenFile} />);
    screen.getByRole("button", { name: "Changed files: 3" }).click();
    await screen.findByRole("button", { name: "Open src/a.ts" });

    screen.getByRole("button", { name: "Open src/a.ts" }).click();

    expect(onOpenFile).toHaveBeenCalledWith("src/a.ts");
    expect(screen.queryByRole("button", { name: "Open src/old.ts" })).toBeNull();
  });

  it("states how many paths the short list leaves out", async () => {
    render(() => <FileChangesCard changes={{ total: 60, files: changes.files }} />);
    screen.getByRole("button", { name: "Changed files: 60" }).click();

    await waitFor(() => expect(screen.getByText("+57 more")).toBeTruthy());
  });
});
