import type { AgentProviderId, ProviderRuntimeStatus } from "@openbot/contracts/ipc";
import { Toaster, toast } from "@openbot/ui";
import type { ProviderUpdate } from "@openbot/ui/features/provider-updates/provider-update";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vitest";
import {
  closeAllProviderUpdateToasts,
  hideProviderUpdateToast,
  ProviderUpdateStackAction,
  providerUpdateOfferClosed,
  providerUpdateToastCount,
  showProviderUpdateToast,
} from "./provider-update-toast";

const PROVIDERS = [
  "codex",
  "claude",
  "grok",
  "opencode",
  "antigravity",
  "cursor",
  "cline",
  "kimi",
  "pi",
  "muse",
  "devin",
  "copilot",
  "mistral",
] as const satisfies readonly AgentProviderId[];

const NAMES: Partial<Record<AgentProviderId, string>> = { codex: "ChatGPT", claude: "Claude" };
const CLOSE_ALL = "Close all";

function runtime(overrides: Partial<ProviderRuntimeStatus> = {}): ProviderRuntimeStatus {
  return { phase: "ready", progress: null, message: null, version: "1.0.0", ...overrides };
}

function update(provider: AgentProviderId, overrides: Partial<ProviderUpdate> = {}): ProviderUpdate {
  return {
    provider,
    name: NAMES[provider] ?? provider,
    runtime: runtime(),
    availableVersion: "1.1.0",
    ...overrides,
  };
}

function renderToaster(): void {
  render(() => <Toaster stackAction={() => <ProviderUpdateStackAction />} />);
}

// sonner pushes to its store in a microtask and the Toaster observes the DOM in a
// MutationObserver microtask, so several ticks are needed before assertions.
async function flush(): Promise<void> {
  for (let tick = 0; tick < 6; tick++) await Promise.resolve();
}

function control(): HTMLElement | null {
  return screen.queryByRole("button", { name: CLOSE_ALL });
}

function controlButton(): HTMLElement {
  return screen.getByRole("button", { name: CLOSE_ALL });
}

function providerToasts(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("li[data-sonner-toast].provider-update-toast")];
}

function required<T extends Element>(element: T | null): T {
  if (!element) throw new Error("expected element is missing");
  return element;
}

async function settleRemoval(): Promise<void> {
  // sonner removes a dismissed toast with window.setTimeout(TIME_BEFORE_UNMOUNT = 200 ms)
  // after a requestAnimationFrame hop, and Vitest fake timers do not patch window.setTimeout.
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  await flush();
}

afterEach(async () => {
  for (const provider of PROVIDERS) hideProviderUpdateToast(provider);
  toast.dismiss();
  await settleRemoval();
  expect(providerUpdateToastCount()).toBe(0);
});

it("D-01/D-02: one update shows no bulk control and its own close button removes it", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  await flush();

  expect(providerToasts()).toHaveLength(1);
  expect(providerUpdateToastCount()).toBe(1);
  expect(control()).toBeNull();

  const close = document.querySelector<HTMLElement>("li[data-sonner-toast] [data-close-button]");
  expect(close).not.toBeNull();
  fireEvent.click(required(close));
  await settleRemoval();

  expect(providerToasts()).toHaveLength(0);
  expect(providerUpdateToastCount()).toBe(0);
});

it("D-03: two updates show one focusable control in the sonner list", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  const button = controlButton();
  expect(button.closest("ol[data-sonner-toaster]")).not.toBeNull();
  button.focus();
  expect(button).toHaveFocus();
});

it("D-04: pointer activation removes every provider toast", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  fireEvent.click(controlButton());
  await flush();

  expect(providerUpdateToastCount()).toBe(0);
  expect(control()).toBeNull();
  await settleRemoval();
  expect(providerToasts()).toHaveLength(0);
});

it("D-05: Enter from keyboard focus removes every provider toast", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  const button = controlButton();
  button.focus();
  // jsdom runs no default action for a key press, so the click a browser performs is dispatched too.
  fireEvent.keyDown(button, { key: "Enter" });
  fireEvent.click(button);
  await flush();

  expect(providerUpdateToastCount()).toBe(0);
  await settleRemoval();
  expect(providerToasts()).toHaveLength(0);
});

it("D-06: Space from keyboard focus removes every provider toast", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  const button = controlButton();
  button.focus();
  fireEvent.keyDown(button, { key: " " });
  fireEvent.click(button);
  await flush();

  expect(providerUpdateToastCount()).toBe(0);
  await settleRemoval();
  expect(providerToasts()).toHaveLength(0);
});

it("D-07: a bulk close leaves an unrelated toast in place", async () => {
  renderToaster();
  toast("Saved");
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();
  expect(document.querySelectorAll("li[data-sonner-toast]")).toHaveLength(3);

  fireEvent.click(controlButton());
  await flush();
  await settleRemoval();

  const remaining = [...document.querySelectorAll<HTMLElement>("li[data-sonner-toast]")];
  expect(remaining).toHaveLength(1);
  expect(remaining[0]?.textContent).toContain("Saved");
  expect(providerToasts()).toHaveLength(0);
});

it("D-08: a bulk close remembers both offered versions", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex", { availableVersion: "1.1.0" }), () => {});
  showProviderUpdateToast(update("claude", { availableVersion: "2.0.0" }), () => {});
  await flush();

  closeAllProviderUpdateToasts();
  await flush();

  expect(providerUpdateOfferClosed("codex", "1.1.0")).toBe(true);
  expect(providerUpdateOfferClosed("claude", "2.0.0")).toBe(true);
});

it("D-09: a downloading bubble counts, and a bulk close leaves its runtime status unchanged", async () => {
  const downloading = update("codex", {
    runtime: runtime({ phase: "downloading", progress: 42 }),
  });
  const snapshot = structuredClone(downloading.runtime);

  renderToaster();
  showProviderUpdateToast(downloading, () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  expect(providerUpdateToastCount()).toBe(2);
  expect(control()).not.toBeNull();

  closeAllProviderUpdateToasts();
  await flush();

  expect(providerUpdateToastCount()).toBe(0);
  expect(downloading.runtime).toEqual(snapshot);
});

it("D-10: closing when nothing is live does nothing", async () => {
  renderToaster();
  const before = document.querySelectorAll("li[data-sonner-toast]").length;

  expect(() => closeAllProviderUpdateToasts()).not.toThrow();

  expect(control()).toBeNull();
  expect(document.querySelectorAll("li[data-sonner-toast]")).toHaveLength(before);
});

it("D-11: the list drains, unmounts, and the control returns on a new list", async () => {
  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();
  const firstList = document.querySelector("ol[data-sonner-toaster]");
  expect(firstList).not.toBeNull();

  closeAllProviderUpdateToasts();
  await flush();
  expect(providerUpdateToastCount()).toBe(0);
  expect(control()).toBeNull();

  await settleRemoval();
  expect(document.querySelector("ol[data-sonner-toaster]")).toBeNull();

  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(update("claude"), () => {});
  await flush();

  const secondList = document.querySelector("ol[data-sonner-toaster]");
  expect(secondList).not.toBeNull();
  expect(secondList).not.toBe(firstList);
  expect(controlButton().closest("ol[data-sonner-toaster]")).toBe(secondList);
});

it("D-12: a bulk close never invokes the update action or a runtime API", async () => {
  const onUpdate = vi.fn();
  const api = { checkForUpdates: vi.fn(), download: vi.fn(), cancel: vi.fn() };

  renderToaster();
  showProviderUpdateToast(update("codex"), onUpdate);
  showProviderUpdateToast(update("claude"), onUpdate);
  await flush();

  fireEvent.click(controlButton());
  await flush();

  expect(onUpdate).not.toHaveBeenCalled();
  expect(api.checkForUpdates).not.toHaveBeenCalled();
  expect(api.download).not.toHaveBeenCalled();
  expect(api.cancel).not.toHaveBeenCalled();
  expect(providerUpdateToastCount()).toBe(0);
});

it("D-15: closing 13 live toasts twice is safe", async () => {
  renderToaster();
  for (const provider of PROVIDERS) showProviderUpdateToast(update(provider), () => {});
  await flush();
  expect(providerUpdateToastCount()).toBe(13);

  closeAllProviderUpdateToasts();
  expect(() => closeAllProviderUpdateToasts()).not.toThrow();
  await flush();

  expect(providerUpdateToastCount()).toBe(0);
  expect(control()).toBeNull();
});

it("D-17: an offer and a failed bubble both count, and the failure state is kept", async () => {
  const failed = update("claude", {
    runtime: runtime({ phase: "download-error", message: null, version: "2.0.0" }),
    availableVersion: "2.1.0",
  });
  const snapshot = structuredClone(failed.runtime);

  renderToaster();
  showProviderUpdateToast(update("codex"), () => {});
  showProviderUpdateToast(failed, () => {});
  await flush();

  expect(providerUpdateToastCount()).toBe(2);
  expect(control()).not.toBeNull();

  closeAllProviderUpdateToasts();
  await flush();

  expect(providerUpdateToastCount()).toBe(0);
  expect(failed.runtime).toEqual(snapshot);
});
