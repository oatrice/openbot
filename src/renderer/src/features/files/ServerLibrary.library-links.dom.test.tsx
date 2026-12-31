import type { LibraryFolder, StorageUsage, StoredFileRow } from "@openbot/contracts/ipc";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionToast } from "../../action-toast";
import { PlatformProvider } from "../../platform";
import type { FilesPort } from "./files-port";
import { ServerLibrary } from "./ServerLibrary";
import { clearStorageUsageCache } from "./storage-usage";

vi.mock("../../action-toast", () => ({
  actionToast: {
    warning: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

const appInfo = { name: "OpenBot", version: "test", platform: "darwin" as const, variant: "production" as const };
const NOW = "2026-12-18T00:00:00.000Z";

function file(id: string, name: string, agentId = "agent-a"): StoredFileRow {
  return {
    id,
    name,
    size: 100,
    kind: "file",
    mimeType: "text/markdown",
    previewKind: "text",
    previewUrl: `https://example.test/${id}.md`,
    source: "attachment",
    agentId,
    conversation: null,
    messageId: null,
    createdAt: NOW,
    status: "available",
    deletable: true,
  };
}

function usage(files: StoredFileRow[]): StorageUsage {
  return {
    scope: "host",
    agentId: null,
    conversationId: null,
    scannedAt: NOW,
    freeBytes: null,
    breakdown: [],
    agents: [],
    conversations: [],
    files,
    truncated: false,
  };
}

let openFileSpy = vi.fn(async () => undefined);
function calls(files: StoredFileRow[], folders: LibraryFolder[] = []): FilesPort {
  openFileSpy = vi.fn(async () => undefined);
  return {
    agent: { listAgents: async () => [] },
    storage: {
      getUsage: async () => usage(files),
      openFile: openFileSpy,
      deleteFile: async () => undefined,
      clear: async () => undefined,
      getLibraryFolders: async () => (folders.length ? { revision: 1, folders, placement: {} } : null),
    },
    onLibraryFoldersChanged: () => () => undefined,
    onFileTransfer: () => () => undefined,
  };
}

function renderLibrary(port: FilesPort) {
  render(() => (
    <PlatformProvider appInfo={appInfo}>
      <ServerLibrary
        serverId="local"
        server={undefined}
        calls={() => port}
        levels={{
          readLevels: async () => ({ revision: 1, mine: {} }),
          onLevelsChanged: () => () => undefined,
        }}
        onShowInChat={vi.fn()}
        onOpenUrl={vi.fn()}
      />
    </PlatformProvider>
  ));
}

beforeEach(() => {
  clearStorageUsageCache();
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.includes("report")
        ? "See [Plan](plan.md) and [Missing](gone.md)."
        : "Back to [Report](report.md).";
      return {
        ok: true,
        status: 200,
        body: null,
        arrayBuffer: async () => new TextEncoder().encode(body).buffer,
      };
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openCard(name: string): Promise<void> {
  await screen.findByRole("button", { name });
  await new Promise((resolve) => setTimeout(resolve, 20));
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("ServerLibrary Markdown link navigation", () => {
  it("opens a linked Library file in the same viewer and returns with Back", async () => {
    renderLibrary(calls([file("report-id", "report.md"), file("plan-id", "plan.md")]));

    await openCard("report.md");
    const planLink = await screen.findByRole("button", { name: "Open Library file plan.md" });
    fireEvent.click(planLink);

    await waitFor(() => expect(screen.getByRole("heading", { name: "plan.md" })).toBeTruthy());
    expect(screen.queryByRole("heading", { name: "report.md" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "report.md" })).toBeTruthy());
  });

  it("shows a notice for a missing Library link instead of a silent no-op", async () => {
    renderLibrary(calls([file("report-id", "report.md")]));

    await openCard("report.md");
    fireEvent.click(await screen.findByRole("button", { name: "Open Library file gone.md" }));

    await waitFor(() => expect(actionToast.warning).toHaveBeenCalledWith("No Library file is named “gone.md”."));
    expect(screen.getByRole("heading", { name: "report.md" })).toBeTruthy();
  });
});
