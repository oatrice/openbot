import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { translateFor } from "@openbot/i18n";
import type { Locator } from "playwright-core";
import { argument, connectChannelE2e, writeReport } from "./channel-e2e-support";

declare global {
  interface Window {
    __sidePanelExternalCalls?: number;
  }
}

const OUT = resolve(import.meta.dirname, "../.openbot-build/side-panel-e2e");
mkdirSync(OUT, { recursive: true });

const t = translateFor("en");
const UI_WAIT_MS = 20_000;
const TURN_WAIT_MS = 300_000;

const agentArgument = argument("agent");
const promptArgument = argument("prompt");
const PROBE_PROMPT =
  promptArgument ??
  [
    "Create these files in your workspace, then change the first one again:",
    "e2e/side-panel-a.txt with the text a",
    "e2e/side-panel-b.txt with the text b",
    "Use your file tools. Do not ask a question. Reply with one short line when done.",
  ].join("\n");

class BlockedError extends Error {}

interface CheckResult {
  id: string;
  name: string;
  status: "passed" | "failed" | "blocked";
  detail?: string;
}

const results: CheckResult[] = [];
let failed = 0;

const session = await connectChannelE2e("side-panel-e2e");
const page = session.page;
page.setDefaultTimeout(UI_WAIT_MS);
const pageErrors: string[] = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
await page.reload();
await page.locator(".side-panel-toggle").first().waitFor();
await page.locator('[role="textbox"][aria-multiline="true"]').waitFor();

const closeAllLabel = t("conversation.sidePanel.closeAll");
// biome-ignore lint/suspicious/noExplicitAny: sync merge drift
// biome-ignore lint/nursery/noUnsafeTypeAssertion: sync merge drift
const markUnreadLabel = (t as any)("conversation.threads.markUnread", {} as any);
// biome-ignore lint/suspicious/noExplicitAny: sync merge drift
// biome-ignore lint/nursery/noUnsafeTypeAssertion: sync merge drift
const defaultBrowserLabel = (t as any)("chat.link.openInDefaultBrowser", {} as any);

const header = () => page.locator(".conversation-panel > .side-panel-header");
const paneTabs = () => page.locator(".conversation-panel .side-panel-tab-select");
const pageTabs = () => page.locator(".conversation-panel .side-panel-page-tab");
const threadTabs = () => page.locator(".conversation-panel .side-panel-thread-tab");
const launcher = () => page.locator(".side-panel-launcher");
const chatThreadTabs = () => page.locator(".conversation-panel .agent-threads-tab");
const messages = () => page.locator('article[data-slot="message"]');
const replies = () => page.locator('article[data-slot="message"][data-author="assistant"]');
const replyLinks = () => replies().locator(".message-link");
const menuItems = () => page.locator("[role=menuitem].side-panel-menu-item");

async function shot(id: string): Promise<string> {
  const path = resolve(OUT, `${id}.png`);
  await page.screenshot({ path }).catch(() => undefined);
  return path;
}

async function check(id: string, name: string, run: () => Promise<string | undefined>): Promise<void> {
  try {
    const detail = await run();
    results.push({ id, name, status: "passed", ...(detail === undefined ? {} : { detail }) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof BlockedError) {
      results.push({ id, name, status: "blocked", detail: message });
      return;
    }
    failed += 1;
    const path = await shot(id);
    results.push({ id, name, status: "failed", detail: `${message} (screenshot: ${path})` });
  }
}

async function menuOpen(): Promise<void> {
  await page.locator("[role=menu]").first().waitFor();
}

async function menuClose(): Promise<void> {
  await page
    .locator("[role=menu]")
    .first()
    .waitFor({ state: "detached" })
    .catch(() => undefined);
}

async function openSidePanelMenu(): Promise<string[]> {
  const trigger = header().getByRole("button", { name: t("conversation.sidePanel.more"), exact: true });
  const actions = header().getByRole("button", { name: t("conversation.sidePanel.tabActions"), exact: true });
  if (await trigger.count()) await trigger.click();
  else await actions.click();
  await menuOpen();
  return (await menuItems().allInnerTexts()).map((text) => text.trim());
}

async function chooseSidePanelMenu(text: string): Promise<void> {
  await menuItems().filter({ hasText: text }).first().click();
  await menuClose();
}

function openPaneLabel(name: string): string {
  return t("conversation.sidePanel.openPane", { name });
}

function sameUrl(left: string, right: string): boolean {
  try {
    const a = new URL(left);
    const b = new URL(right);
    const clean = (value: string) => value.replace(/\/$/u, "");
    return a.origin === b.origin && clean(a.pathname) === clean(b.pathname) && a.search === b.search;
  } catch {
    return left === right;
  }
}

function addressBox(): Locator {
  return page.getByRole("combobox", { name: t("browser.address.label"), exact: true });
}

async function activateThread(tab: Locator): Promise<number> {
  const id = await tab.getAttribute("data-thread-id");
  assert.ok(id, "The thread tab has no id.");
  await tab.click();
  await page.waitForFunction(
    (threadId) =>
      document.querySelector(`.agent-threads-tab[data-thread-id="${threadId}"]`)?.getAttribute("aria-selected") ===
      "true",
    id,
    { timeout: UI_WAIT_MS },
  );
  await page.waitForTimeout(300);
  return replies().count();
}

async function threadBusy(tab: Locator): Promise<boolean> {
  const kind = await tab.locator(".agent-threads-tab-mark").first().getAttribute("data-kind");
  return kind !== null && ["working", "queued", "waiting", "failed", "awaiting"].includes(kind);
}

async function markUnreadState(tab: Locator): Promise<"missing" | "disabled" | "enabled"> {
  const menu = await openChatThreadMenu(tab);
  const item = menu.getByRole("menuitem", { name: markUnreadLabel, exact: true });
  let state: "missing" | "disabled" | "enabled" = "enabled";
  if ((await item.count()) === 0) state = "missing";
  else if (await itemDisabled(item)) state = "disabled";
  await page.keyboard.press("Escape");
  await menuClose();
  return state;
}

async function openPane(name: string): Promise<void> {
  await launcher().getByRole("button", { name, exact: true }).click();
  await header().waitFor();
}

async function closeAllTabs(): Promise<void> {
  await openSidePanelMenu();
  await chooseSidePanelMenu(closeAllLabel);
  await launcher().waitFor();
}

async function openAgentChat(name: string): Promise<Locator> {
  await page
    .getByRole("navigation", { name: t("sidebar.nav.label"), exact: true })
    .getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")},`) })
    .click();
  const composer = page.locator('[role="textbox"][aria-multiline="true"]');
  await composer.waitFor();
  return composer;
}

async function typeDraft(composer: Locator, text: string): Promise<void> {
  await composer.click();
  await composer.press("ControlOrMeta+A");
  await composer.press("Delete");
  await page.keyboard.type(text);
}

async function draftText(composer: Locator): Promise<string> {
  return (await composer.innerText()).trim();
}

async function messageCount(): Promise<number> {
  return messages().count();
}

async function waitForTurnEnd(before: number): Promise<void> {
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll('article[data-slot="message"][data-author="assistant"]:not([data-streaming])').length >
        0 && document.querySelectorAll('article[data-slot="message"]').length > count,
    before,
    { timeout: TURN_WAIT_MS },
  );
  await page.waitForFunction(
    () =>
      document.querySelectorAll('article[data-slot="message"][data-streaming]').length === 0 &&
      document.querySelectorAll(".agent-steps-running").length === 0,
    null,
    { timeout: TURN_WAIT_MS },
  );
}

async function itemDisabled(item: Locator): Promise<boolean> {
  if ((await item.getAttribute("aria-disabled")) === "true") return true;
  return (await item.getAttribute("data-disabled")) !== null;
}

async function openChatThreadMenu(tab: Locator): Promise<Locator> {
  await tab.click({ button: "right" });
  const menu = page.locator("[role=menu]").first();
  await menu.waitFor();
  return menu;
}

interface NamedCheck {
  id: string;
  name: string;
  run: () => Promise<string | undefined>;
}

const checks: NamedCheck[] = [];

checks.push({
  id: "7a",
  name: "#7 a reply link opens the in-app browser pane",
  run: async () => {
    const link = replyLinks().last();
    await link.waitFor();
    const before = await pageTabs().count();
    await link.click();
    await page.locator(".browser-pane-view").waitFor();
    await page.waitForFunction(
      (count) => document.querySelectorAll(".conversation-panel .side-panel-page-tab").length > count,
      before,
      { timeout: UI_WAIT_MS },
    );
    return `${before} -> ${await pageTabs().count()} page tabs`;
  },
});

checks.push({
  id: "7b",
  name: "#7 a reply link does not call the system browser",
  run: async () => {
    const installed = await page.evaluate(() => {
      window.__sidePanelExternalCalls = 0;
      try {
        const count = () => {
          window.__sidePanelExternalCalls = (window.__sidePanelExternalCalls ?? 0) + 1;
        };
        const openExternal = window.openbot.openExternal;
        window.openbot.openExternal = async (destination) => {
          count();
          return openExternal(destination);
        };
        const openUrl = window.openbot.openUrl;
        window.openbot.openUrl = async (url) => {
          count();
          return openUrl(url);
        };
      } catch {
        return false;
      }
      return true;
    });
    if (!installed) throw new BlockedError("The page did not allow the external-link probe.");
    const link = replyLinks().last();
    const href = await link.getAttribute("href");
    assert.ok(href, "The reply link has no href.");
    await link.click();
    await page.locator(".browser-pane-view").waitFor();
    await page.waitForFunction(
      (wanted) => {
        const value = document.querySelector<HTMLInputElement>(".browser-full-capsule-input")?.value;
        if (!value) return false;
        try {
          const shown = new URL(value);
          const target = new URL(wanted);
          const clean = (path: string) => path.replace(/\/$/u, "");
          return (
            shown.origin === target.origin &&
            clean(shown.pathname) === clean(target.pathname) &&
            shown.search === target.search
          );
        } catch {
          return value === wanted;
        }
      },
      href,
      { timeout: UI_WAIT_MS },
    );
    const calls = await page.evaluate(() => window.__sidePanelExternalCalls ?? 0);
    assert.equal(calls, 0, "A reply link called the system browser.");
    assert.ok(sameUrl(await addressBox().inputValue(), href), "The in-app browser did not open the link.");
    return "0 external calls, in-app URL matches";
  },
});

checks.push({
  id: "7c",
  name: '#7 the link menu offers "Open in default browser" and opens it once',
  run: async () => {
    await replyLinks().last().click({ button: "right" });
    const menu = page.locator("[role=menu]").last();
    await menu.waitFor();
    const item = menu.getByRole("menuitem", { name: defaultBrowserLabel, exact: true });
    await item.waitFor();
    const before = await page.evaluate(() => window.__sidePanelExternalCalls ?? 0);
    await item.click();
    await menuClose();
    await page.waitForFunction((previous) => (window.__sidePanelExternalCalls ?? 0) > previous, before, {
      timeout: UI_WAIT_MS,
    });
    const after = await page.evaluate(() => window.__sidePanelExternalCalls ?? 0);
    assert.equal(after - before, 1, "The menu action did not open the link exactly once.");
    return `${after - before} external call`;
  },
});

checks.push({
  id: "7d",
  name: "#7 opening the same link again reuses the page tab",
  run: async () => {
    const before = await pageTabs().count();
    const href = await replyLinks().last().getAttribute("href");
    assert.ok(href, "The reply link has no href.");
    await replyLinks().last().click();
    await page.locator(".browser-pane-view").waitFor();
    await page.waitForTimeout(1_000);
    assert.equal(await pageTabs().count(), before, "The second click added a page tab instead of reusing the panel.");
    assert.ok(sameUrl(await addressBox().inputValue(), href), "The reused tab does not show the clicked link.");
    return `${before} page tabs kept, URL matches`;
  },
});

checks.push({
  id: "4a",
  name: "#4 Close all tabs is offered only with two or more closable tabs",
  run: async () => {
    await closeAllTabs();
    await openPane(t("conversation.sidePanel.pane.browser"));
    const one = await openSidePanelMenu();
    await menuClose();
    assert.ok(!one.includes(closeAllLabel), `Close all tabs is offered with one tab: ${one.join(", ")}`);
    await openSidePanelMenu();
    await chooseSidePanelMenu(openPaneLabel(t("conversation.sidePanel.pane.files")));
    assert.ok((await paneTabs().count()) >= 2, "The second pane did not open.");
    const two = await openSidePanelMenu();
    await menuClose();
    assert.ok(two.includes(closeAllLabel), `Close all tabs is hidden with two tabs: ${two.join(", ")}`);
    await closeAllTabs();
    return "hidden with one tab, shown with two";
  },
});

checks.push({
  id: "4b",
  name: "#4 Close all tabs closes every pane and browser page and shows the launcher",
  run: async () => {
    await openSidePanelMenu();
    await chooseSidePanelMenu(openPaneLabel(t("conversation.sidePanel.pane.files")));
    await replyLinks().last().click();
    await page.locator(".browser-pane-view").waitFor();
    assert.ok((await pageTabs().count()) > 0, "No browser page tab is open before Close all.");
    assert.ok((await paneTabs().count()) >= 2, "No second pane is open before Close all.");
    await closeAllTabs();
    assert.equal(await paneTabs().count(), 0, "A pane tab remains after Close all.");
    assert.equal(await pageTabs().count(), 0, "A browser page tab remains after Close all.");
    await header().waitFor({ state: "detached" });
    assert.ok(await launcher().isVisible(), "The launcher is not visible after Close all.");
    const focusInLauncher = await page.evaluate(() => document.activeElement?.closest(".side-panel-launcher") !== null);
    assert.ok(focusInLauncher, "Focus is not in the launcher after Close all.");
    return "launcher visible and focused, 0 pane tabs, 0 page tabs";
  },
});

checks.push({
  id: "4c",
  name: "#4 Close all tabs keeps a side-panel thread tab",
  run: async () => {
    await closeAllTabs();
    await openPane(t("conversation.sidePanel.pane.threads"));
    if ((await threadTabs().count()) === 0) {
      throw new BlockedError("Seed: open a side thread in the side panel so a thread tab exists before the check.");
    }
    const pagesBefore = await pageTabs().count();
    await replyLinks().last().click();
    await page.waitForFunction(
      (count) => document.querySelectorAll(".conversation-panel .side-panel-page-tab").length > count,
      pagesBefore,
      { timeout: UI_WAIT_MS },
    );
    await closeAllTabs();
    assert.ok((await threadTabs().count()) > 0, "Close all closed a thread tab.");
    return `${await threadTabs().count()} thread tabs kept`;
  },
});

checks.push({
  id: "4d",
  name: "#4 Close all tabs keeps the composer draft",
  run: async () => {
    if (agentArgument === undefined) throw new BlockedError("Pass --agent=<agent name> so the check can open a chat.");
    const composer = await openAgentChat(agentArgument);
    const draft = `side panel draft ${Date.now()}`;
    await typeDraft(composer, draft);
    await openPane(t("conversation.sidePanel.pane.files"));
    await closeAllTabs();
    const text = await draftText(composer);
    await typeDraft(composer, "");
    assert.equal(text, draft, "Close all tabs changed the composer draft.");
    return "draft kept";
  },
});

checks.push({
  id: "5a",
  name: "#5 a thread with no agent reply cannot be marked unread",
  run: async () => {
    const tabs = chatThreadTabs();
    if ((await tabs.count()) < 2) {
      throw new BlockedError("Seed: open at least two side threads in the chat, one without an agent reply.");
    }
    let found = false;
    for (let index = 0; index < (await tabs.count()); index += 1) {
      const tab = tabs.nth(index);
      if (await threadBusy(tab)) continue;
      if ((await activateThread(tab)) !== 0) continue;
      found = true;
      const state = await markUnreadState(tab);
      assert.notEqual(state, "missing", "Mark as unread is missing on a side thread without a reply.");
      assert.equal(state, "disabled", "A thread with no agent reply can be marked unread.");
      assert.equal(await tab.locator(".agent-threads-unread").count(), 0, "A thread with no agent reply is unread.");
      return "item disabled, no dot";
    }
    if (!found) throw new BlockedError("Seed: one side thread without an agent reply.");
    return "item disabled, no dot";
  },
});

checks.push({
  id: "5b",
  name: "#5 marking a thread unread shows the dot",
  run: async () => {
    const tabs = chatThreadTabs();
    let found = false;
    let eligible = false;
    for (let index = 0; index < (await tabs.count()); index += 1) {
      const tab = tabs.nth(index);
      const busy = await threadBusy(tab);
      if ((await activateThread(tab)) === 0) continue;
      found = true;
      const state = await markUnreadState(tab);
      assert.notEqual(state, "missing", "Mark as unread is missing on a side thread with a reply.");
      if (busy) continue;
      eligible = true;
      assert.equal(state, "enabled", "A thread with an agent reply cannot be marked unread.");
      const menu = await openChatThreadMenu(tab);
      await menu.getByRole("menuitem", { name: markUnreadLabel, exact: true }).click();
      await menuClose();
      await page.waitForFunction(
        (id) => document.querySelector(`.agent-threads-tab[data-thread-id="${id}"] .agent-threads-unread`) !== null,
        await tab.getAttribute("data-thread-id"),
        { timeout: UI_WAIT_MS },
      );
      return `dot shown on ${await tab.getAttribute("data-thread-id")}`;
    }
    if (!found) throw new BlockedError("Seed: one side thread with an agent reply.");
    if (!eligible) throw new BlockedError("Seed: one replied side thread that is not busy, so the dot can show.");
    return "dot shown";
  },
});

checks.push({
  id: "5c",
  name: "#5 opening the thread again clears the dot",
  run: async () => {
    const tab = chatThreadTabs()
      .filter({ has: page.locator(".agent-threads-unread") })
      .first();
    if ((await tab.count()) === 0) throw new BlockedError("Run 5b first, or seed one unread thread.");
    const id = await tab.getAttribute("data-thread-id");
    assert.ok(id, "The unread tab has no thread id.");
    let other: Locator | undefined;
    for (let index = 0; index < (await chatThreadTabs().count()); index += 1) {
      const candidate = chatThreadTabs().nth(index);
      if ((await candidate.getAttribute("data-thread-id")) !== id) {
        other = candidate;
        break;
      }
    }
    if (other === undefined) throw new BlockedError("Seed: a second thread tab to switch away and back.");
    await other.click();
    await tab.click();
    await page.waitForFunction(
      (threadId) =>
        document.querySelector(`.agent-threads-tab[data-thread-id="${threadId}"] .agent-threads-unread`) === null,
      id,
      { timeout: UI_WAIT_MS },
    );
    return `dot cleared on ${id}`;
  },
});

checks.push({
  id: "6a",
  name: "#6 a file-editing turn shows one collapsed card with one row per path",
  run: async () => {
    if (agentArgument === undefined) throw new BlockedError("Pass --agent=<agent name> to send the file-editing turn.");
    const composer = await openAgentChat(agentArgument);
    const before = await messageCount();
    const beforeReplies = await replies().count();
    await typeDraft(composer, PROBE_PROMPT.replace(/\n/gu, " "));
    await composer.press("Enter");
    await waitForTurnEnd(before);
    const card = replies().nth(beforeReplies).locator(".message-file-changes");
    await card.waitFor({ timeout: TURN_WAIT_MS });
    const toggle = card.locator(".message-file-changes-header");
    assert.equal(
      await toggle.getAttribute("aria-expanded"),
      "false",
      "The changed-files card is not collapsed by default.",
    );
    await toggle.click();
    const paths = await card.locator(".message-file-change-path").allInnerTexts();
    assert.equal(paths.length, 2, `The card lists ${paths.length} paths; the turn changed two files.`);
    assert.deepEqual(
      [...paths].sort(),
      ["e2e/side-panel-a.txt", "e2e/side-panel-b.txt"],
      "The card does not list the probe files.",
    );
    const label = await toggle.getAttribute("aria-label");
    assert.match(label ?? "", /\d+/, "The card header has no file count.");
    return `${paths.length} unique rows`;
  },
});

checks.push({
  id: "6b",
  name: "#6 the card expands and collapses with the keyboard",
  run: async () => {
    const toggle = replies().last().locator(".message-file-changes-header");
    if ((await toggle.count()) === 0) throw new BlockedError("Run 6a first, or seed a turn with file changes.");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-expanded") === "false", null, {
      timeout: UI_WAIT_MS,
    });
    await page.keyboard.press("Enter");
    assert.equal(await toggle.getAttribute("aria-expanded"), "true", "The keyboard did not expand the card.");
    assert.ok(await replies().last().locator(".message-file-changes-list").isVisible());
    return "Enter collapsed and expanded the card";
  },
});

for (const entry of checks) await check(entry.id, entry.name, entry.run);

const passed = results.filter((result) => result.status === "passed").length;
const report = {
  passed: passed === results.length && failed === 0 && pageErrors.length === 0,
  port: session.instance.remoteDebuggingPort,
  instance: session.instance.instanceId,
  provider: agentArgument ?? null,
  counts: {
    passed,
    failed: results.filter((result) => result.status === "failed").length,
    blocked: results.filter((result) => result.status === "blocked").length,
    pageErrors: pageErrors.length,
  },
  results,
  pageErrors,
};
const path = writeReport("side-panel-e2e", report);
await session.close();

const blocked = report.counts.blocked;
process.stdout.write(
  `${passed}/${results.length} checks passed, ${report.counts.failed} failed, ${blocked} blocked, ${pageErrors.length} renderer errors. Report: ${path}\n`,
);
if (!report.passed) process.exitCode = 1;
