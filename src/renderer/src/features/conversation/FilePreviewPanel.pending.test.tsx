import type { FilePreview } from "@openbot/contracts/ipc";
import FilePreviewPanel from "@openbot/ui/features/conversation/FilePreviewPanel";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { describe, expect, it, vi } from "vitest";

const BODY = "alpha\nbeta alpha\ngamma";

function textPreview(name = "report.csv"): FilePreview {
  const bytes = new TextEncoder().encode(BODY);
  return { name, size: bytes.length, mimeType: "text/plain", previewKind: "text", bytes };
}

function renderPanel() {
  const [pendingName, setPendingName] = createSignal<string | undefined>("report.csv");
  const [preview, setPreview] = createSignal<FilePreview | null>(null);
  render(() => (
    <FilePreviewPanel
      readWidth={() => 480}
      onResizeEnd={vi.fn()}
      onResetWidth={vi.fn()}
      readWrapLines={() => false}
      onWrapLinesChange={vi.fn()}
      preview={preview()}
      pendingName={pendingName()}
      directory={null}
      agents={[]}
      maxWidth={() => 800}
      onWidthChange={vi.fn()}
      onOpenLink={vi.fn()}
      onOpenSharedFile={vi.fn()}
      onOpenExternally={vi.fn()}
      onClose={vi.fn()}
    />
  ));
  return { setPendingName, setPreview };
}

describe("file preview loading placeholder", () => {
  it("names the pending file, marks it busy, and exposes a status", () => {
    renderPanel();

    expect(screen.getByRole("heading", { name: "report.csv" })).toBeTruthy();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Loading report.csv…");
    expect(status.getAttribute("aria-busy")).toBe("true");
  });

  it("replaces the placeholder with the preview when the read succeeds", async () => {
    const { setPendingName, setPreview } = renderPanel();

    setPreview(textPreview());
    setPendingName(undefined);

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByText(/beta alpha/)).toBeTruthy();
  });

  it("clears the placeholder when an error leaves no preview", async () => {
    const { setPendingName } = renderPanel();

    setPendingName(undefined);

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.queryByText(/Loading report.csv/)).toBeNull();
  });
});
