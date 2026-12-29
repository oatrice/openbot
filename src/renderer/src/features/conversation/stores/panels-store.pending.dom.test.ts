// @ts-nocheck
import type { FilePreview } from "@openbot/contracts/ipc";
import { createRoot, createSignal, createStore } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { actionToast } from "../../../action-toast";
import type { ConversationProps, RightPanelMode, SidebarFilePreview } from "../conversation-types";
import { createPanelsStore, type PanelsStoreDeps, type SidePanelsState } from "./panels-store";

const PREVIEW: FilePreview = {
  name: "report.csv",
  size: 12,
  mimeType: "text/csv",
  previewKind: "text",
  bytes: new TextEncoder().encode("a,b\n1,2\n"),
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

interface FakeAgent {
  previewWorkspaceFile: ReturnType<typeof vi.fn>;
  previewSharedFile: ReturnType<typeof vi.fn>;
  listWorkspaceDirectory: ReturnType<typeof vi.fn>;
  openSharedFile: ReturnType<typeof vi.fn>;
}

function fakeAgent(overrides: Partial<FakeAgent> = {}): FakeAgent {
  return {
    previewWorkspaceFile: vi.fn(() => Promise.reject(new Error("ENOENT: no such file"))),
    previewSharedFile: vi.fn(() => Promise.reject(new Error("ENOENT: no such file"))),
    listWorkspaceDirectory: vi.fn(() => Promise.reject(new Error("ENOENT: no such file"))),
    openSharedFile: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

function setup(agent: FakeAgent) {
  let store!: ReturnType<typeof createPanelsStore>;
  let sidebarFilePreview!: () => SidebarFilePreview | null;
  const setComposerError = vi.fn();
  createRoot((dispose) => {
    disposers.push(dispose);
    const [shownFile, setShownFile] = createSignal<SidebarFilePreview | null>(null);
    sidebarFilePreview = shownFile;
    const [rightPanels, setRightPanels] = createSignal<Record<string, RightPanelMode>>({});
    const [panels, setPanels] = createStore<SidePanelsState>({
      side: {},
      splits: {},
      subagents: {},
      threads: {},
    });
    let generation = 0;
    const deps: PanelsStoreDeps = {
      props: {
        agent: { id: "agent-1" },
        server: { id: "local", kind: "local" },
        runtime: { agent },
        // biome-ignore lint/nursery/noUnsafeTypeAssertion: a test double provides only the props this store reads.
      } as unknown as ConversationProps,
      rightPanels,
      setRightPanels,
      panels,
      setPanels,
      settingsProvider: () => "codex",
      settingsModel: () => "gpt-6-luna",
      settingsReasoning: () => "medium",
      setBrowserPipBounds: vi.fn(),
      browserWindowOpen: () => false,
      setBrowserWindowOpen: vi.fn(),
      setBrowserWindowBounds: vi.fn(),
      sidebarFilePreview: shownFile,
      setSidebarFilePreview: setShownFile,
      setComposerError,
      nextFilePreviewGeneration: () => ++generation,
      currentFilePreviewGeneration: () => generation,
      invalidateFilePreviewGeneration: () => {
        generation += 1;
      },
    };
    store = createPanelsStore(deps);
  });
  return { store, sidebarFilePreview, setComposerError };
}

describe("loaded file preview pending state", () => {
  it("shows a pending workspace file before the read resolves, then replaces it", async () => {
    const read = deferred<FilePreview>();
    const { store, sidebarFilePreview } = setup(fakeAgent({ previewWorkspaceFile: vi.fn(() => read.promise) }));

    store.openWorkspaceFile("board/2026-12-04-round7-baseline.csv", undefined, "agent-1");

    await vi.waitFor(() => expect(sidebarFilePreview()?.pending).toBe(true));
    expect(sidebarFilePreview()).toMatchObject({
      pending: true,
      name: "2026-12-04-round7-baseline.csv",
      preview: null,
      source: { kind: "workspace", agentId: "agent-1", path: "board/2026-12-04-round7-baseline.csv" },
    });
    expect(store.activeRightPanel()).toBe("file-preview");
    expect(store.sidePanel().files.at(-1)?.name).toBe("2026-12-04-round7-baseline.csv");

    read.resolve(PREVIEW);
    await read.promise;
    await Promise.resolve();

    expect(sidebarFilePreview()?.pending).toBeUndefined();
    expect(sidebarFilePreview()?.preview).toEqual(PREVIEW);
  });

  it("shows and resolves a pending shared file in the here placement", async () => {
    const read = deferred<FilePreview>();
    const { store, sidebarFilePreview } = setup(fakeAgent({ previewSharedFile: vi.fn(() => read.promise) }));

    store.openSharedFile("shared/report.csv", "here");

    await vi.waitFor(() => expect(sidebarFilePreview()?.pending).toBe(true));
    expect(sidebarFilePreview()).toMatchObject({
      pending: true,
      name: "report.csv",
      preview: null,
      source: { kind: "shared", path: "shared/report.csv" },
    });

    read.resolve(PREVIEW);
    await read.promise;
    await Promise.resolve();

    expect(sidebarFilePreview()?.pending).toBeUndefined();
    expect(sidebarFilePreview()?.preview).toEqual(PREVIEW);
  });

  it("clears the workspace pending state and shows the error as a top-right toast by default", async () => {
    const errorToast = vi.spyOn(actionToast, "error").mockImplementation(() => "toast");
    const read = deferred<FilePreview>();
    const listing = deferred<never>();
    const { store, sidebarFilePreview, setComposerError } = setup(
      fakeAgent({
        previewWorkspaceFile: vi.fn(() => read.promise),
        listWorkspaceDirectory: vi.fn(() => listing.promise),
      }),
    );

    store.openWorkspaceFile("missing.csv", undefined, "agent-1");
    await vi.waitFor(() => expect(sidebarFilePreview()?.pending).toBe(true));

    read.reject(new Error("ENOENT: no such file"));
    listing.reject(new Error("ENOENT: no such file"));

    await vi.waitFor(() => expect(sidebarFilePreview()).toBeNull());
    expect(errorToast).toHaveBeenLastCalledWith(
      expect.stringContaining("missing.csv"),
      expect.not.objectContaining({ position: expect.anything() }),
    );
    expect(setComposerError).toHaveBeenLastCalledWith(expect.stringContaining("missing.csv"), expect.anything());
  });

  it("clears the shared pending state and shows the error as a top-right toast by default", async () => {
    const errorToast = vi.spyOn(actionToast, "error").mockImplementation(() => "toast");
    const read = deferred<FilePreview>();
    const { store, sidebarFilePreview, setComposerError } = setup(
      fakeAgent({ previewSharedFile: vi.fn(() => read.promise) }),
    );

    store.openSharedFile("shared/missing.csv");
    await vi.waitFor(() => expect(sidebarFilePreview()?.pending).toBe(true));

    read.reject(new Error("ENOENT: no such file"));

    await vi.waitFor(() => expect(sidebarFilePreview()).toBeNull());
    expect(errorToast).toHaveBeenLastCalledWith(
      expect.stringContaining("missing.csv"),
      expect.not.objectContaining({ position: expect.anything() }),
    );
    expect(setComposerError).toHaveBeenLastCalledWith(null, expect.anything());
  });
});
