import type { AgentProviderId, ProviderRuntimeStatus } from "@openbot/contracts/ipc";
import { toast } from "@openbot/ui";
import type { ProviderUpdate } from "@openbot/ui/features/provider-updates/provider-update";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import type { JSX } from "@solidjs/web";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../../AppView", () => ({
  AppAccessGate: () => null,
}));

vi.mock("../../app-providers", () => ({
  AppProviders: (props: { children: JSX.Element }) => props.children,
}));

vi.mock("../../error-reports", () => ({
  configureWebReports: vi.fn(),
  reportNotification: vi.fn(),
  setWebAccountPending: vi.fn(),
  setWebReportsEnabled: vi.fn(),
  webAccountPending: () => false,
  webAnalyticsDefault: () => false,
  webKeepsOff: () => false,
  webReportsAgreed: () => false,
  webReportsEnabled: () => false,
}));

vi.mock("../../window-ambient-motion", () => ({
  WindowAmbientMotion: (props: { children: JSX.Element }) => props.children,
}));

import { App } from "../../App";
import { WebApp } from "../web-client/WebApp";
import { hideProviderUpdateToast, providerUpdateToastCount, showProviderUpdateToast } from "./provider-update-toast";

const PROVIDERS = ["codex", "claude"] as const satisfies readonly AgentProviderId[];

function runtime(overrides: Partial<ProviderRuntimeStatus> = {}): ProviderRuntimeStatus {
  return { phase: "ready", progress: null, message: null, version: "1.0.0", ...overrides };
}

function update(provider: AgentProviderId): ProviderUpdate {
  return {
    provider,
    name: provider === "codex" ? "ChatGPT" : "Claude",
    runtime: runtime(),
    availableVersion: "1.1.0",
  };
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 8; tick++) await Promise.resolve();
}

async function settleRemoval(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  await flush();
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ authenticated: false }), { status: 401 })),
  );
  if (typeof window.matchMedia !== "function") {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      })),
    );
  }
  if (typeof globalThis.BroadcastChannel !== "function") {
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        onmessage: ((event: MessageEvent) => void) | null = null;
        postMessage(): void {}
        close(): void {}
      },
    );
  }
});

afterEach(async () => {
  for (const provider of PROVIDERS) hideProviderUpdateToast(provider);
  toast.dismiss();
  await settleRemoval();
  vi.unstubAllGlobals();
  expect(providerUpdateToastCount()).toBe(0);
});

it("mounts ProviderUpdateStackAction on desktop App Toaster", async () => {
  render(() => <App />);
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  const closeAll = screen.getByRole("button", { name: "Close all" });
  expect(closeAll.closest("ol[data-sonner-toaster]")).not.toBeNull();

  fireEvent.click(closeAll);
  await flush();
  expect(providerUpdateToastCount()).toBe(0);
});

it("mounts ProviderUpdateStackAction on WebApp Toaster", async () => {
  render(() => <WebApp />);
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  const closeAll = screen.getByRole("button", { name: "Close all" });
  expect(closeAll.closest("ol[data-sonner-toaster]")).not.toBeNull();

  fireEvent.click(closeAll);
  await flush();
  expect(providerUpdateToastCount()).toBe(0);
});
