import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { translateFor } from "@openbot/i18n";
import { createOpenBotLogger } from "@openbot/logging";
import type { Locator, Page } from "playwright-core";
import { argument, WAIT_MS, writeReport } from "./channel-e2e-support";
import { writeFakeCodex } from "./dev-automation/bench-fake-codex";
import { assertMutationAllowed, connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";

const NAME = "sidebar-working-first-e2e";
const OUT = resolve(import.meta.dirname, "../.openbot-build/sidebar-working-first-e2e");
const FAKE_CODEX_DIRECTORY = resolve(OUT, "fake-codex");
const CODEX_MODEL = "gpt-5.5";
const STORAGE_KEY = "openbot:sidebar-chat-order";
const DELTAS = 240;
const DELTA_MS = 120;
const POLL_MS = 250;

const t = translateFor("en");
const logger = createOpenBotLogger(NAME);
const prepare = process.argv.includes("--prepare");
const agentName = argument("agent");
const prompt = argument("prompt") ?? "Write 300 short numbered facts about rivers, one per line. Do not use tools.";

interface Check {
  id: string;
  name: string;
  status: "passed" | "failed" | "blocked";
  detail?: string;
}

const checks: Check[] = [];

async function writePrepared(): Promise<void> {
  const codex = await writeFakeCodex(FAKE_CODEX_DIRECTORY, {
    deltaMs: DELTA_MS,
    deltas: DELTAS,
    corpus: "words",
  });
  const assignments = Object.entries(codex.environment)
    .map(([key, value]) => `${key}="${value}"`)
    .join(" ");
  logger.info(
    [
      `The fake Codex is in ${FAKE_CODEX_DIRECTORY}.`,
      "Stop this worktree's dev app (bun run dev:stop), then start it with the fake Codex:",
      `  env ${assignments} bun run dev`,
      "Then run:",
      "  bun run test:sidebar-working-first --allow-mutations --agent=<codex agent name>",
    ].join("\n"),
  );
}

function instance() {
  const records = readDevInstanceRecords().filter(
    (record) => record.service === "app" && resolve(record.projectRoot) === resolve(process.cwd()),
  );
  assert.equal(records.length, 1, "Start one dev app for this worktree with bun run dev.");
  const [record] = records;
  if (!record) throw new Error("Start one dev app for this worktree with bun run dev.");
  return record;
}

const nav = (page: Page) => page.getByRole("navigation", { name: t("sidebar.nav.label"), exact: true });
const rows = (page: Page) => nav(page).locator("button.agent-row");
const sections = (page: Page) => nav(page).locator("section.sidebar-chat-group.sidebar-section[data-section-id]");
const pinnedNames = (page: Page) => nav(page).locator(".sidebar-pinned-name");

async function rowName(row: Locator): Promise<string> {
  const label = await row.getAttribute("aria-label");
  return (label ?? "").split(",")[0] ?? "";
}

async function rowIndex(page: Page, name: string): Promise<{ section: string | null; index: number }> {
  return page.evaluate(
    ({ wanted, navLabel }) => {
      const list = document.querySelector(`nav[aria-label="${navLabel}"]`);
      if (!list) return { section: null, index: -1 };
      for (const section of list.querySelectorAll<HTMLElement>(
        "section.sidebar-chat-group.sidebar-section[data-section-id]",
      )) {
        const buttons = [...section.querySelectorAll<HTMLButtonElement>("button.agent-row")];
        const index = buttons.findIndex((button) => (button.getAttribute("aria-label") ?? "").split(",")[0] === wanted);
        if (index >= 0) return { section: section.dataset.sectionId ?? null, index };
      }
      return { section: null, index: -1 };
    },
    { wanted: name, navLabel: t("sidebar.nav.label") },
  );
}

async function sectionOrder(page: Page): Promise<string[]> {
  return sections(page).evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-section-id") ?? "").filter((id) => id !== ""),
  );
}

async function storedOrder(page: Page): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
}

async function checkedOrder(page: Page): Promise<"working-first" | "unread-group" | "other"> {
  await page.getByRole("button", { name: t("sidebar.filter.button"), exact: true }).click();
  await page.getByRole("menuitem", { name: t("sidebar.order.title"), exact: true }).hover();
  const item = page.getByRole("menuitemradio", { name: t("sidebar.order.workingFirst"), exact: true });
  const unread = page.getByRole("menuitemradio", { name: t("sidebar.order.unreadGroup"), exact: true });
  await item.waitFor();
  const working = (await item.getAttribute("aria-checked")) === "true";
  const unreadGroup = (await unread.getAttribute("aria-checked")) === "true";
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  if (working) return "working-first";
  if (unreadGroup) return "unread-group";
  return "other";
}

async function chooseWorkingFirst(page: Page): Promise<void> {
  await page.getByRole("button", { name: t("sidebar.filter.button"), exact: true }).click();
  await page.getByRole("menuitem", { name: t("sidebar.order.title"), exact: true }).hover();
  await page.getByRole("menuitemradio", { name: t("sidebar.order.workingFirst"), exact: true }).click();
  await page.waitForFunction((key) => window.localStorage.getItem(key) === "working-first", STORAGE_KEY);
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await nav(page).waitFor();
  await rows(page).first().waitFor();
}

async function openAgent(page: Page, name: string): Promise<Locator> {
  await nav(page)
    .getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(,|$)`) })
    .click();
  const composer = page.locator('[role="textbox"][aria-multiline="true"]');
  await composer.waitFor();
  return composer;
}

async function useFakeCodex(page: Page, name: string): Promise<void> {
  const model = await page.evaluate(async (wanted) => {
    const models = await window.openbot.agent.listModels();
    const chosen = models.find((entry) => entry.provider === "codex" && entry.id === "gpt-5.5");
    if (!chosen) return null;
    const agents = await window.openbot.agent.listAgents();
    const agent = agents.find((entry) => entry.name === wanted);
    if (!agent) return null;
    const efforts = chosen.supportedReasoningEfforts ?? [];
    await window.openbot.agent.updateAgent({
      agentId: agent.id,
      provider: "codex",
      model: chosen.id,
      reasoningEffort: efforts.includes("low") ? "low" : (chosen.defaultReasoningEffort ?? "low"),
    });
    return agent.id;
  }, name);
  assert.ok(model, `The agent "${name}" is not a Codex agent, or the Codex model ${CODEX_MODEL} is missing.`);
}

async function pinAgent(page: Page, name: string): Promise<void> {
  const row = nav(page).getByRole("button", {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(,|$)`),
  });
  await row.click({ button: "right" });
  const menu = page.locator("[role=menu]").first();
  await menu.waitFor();
  await menu.getByRole("menuitem", { name: t("sidebar.pin"), exact: true }).click();
  await page.waitForFunction(
    ({ wanted, label }) => {
      const list = document.querySelector(`nav[aria-label="${label}"]`);
      return [...(list?.querySelectorAll(".sidebar-pinned-name") ?? [])].some(
        (element) => element.textContent?.trim() === wanted,
      );
    },
    { wanted: name, label: t("sidebar.nav.label") },
    { timeout: WAIT_MS },
  );
}

async function waitForIndex(
  page: Page,
  name: string,
  ready: (value: { section: string | null; index: number }) => boolean,
  label: string,
  timeoutMs = WAIT_MS,
): Promise<{ section: string | null; index: number }> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await rowIndex(page, name);
    if (ready(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}. Last: ${JSON.stringify(value)}`);
    await page.waitForTimeout(POLL_MS);
  }
}

async function run(): Promise<void> {
  assert.ok(agentName, "Pass --agent=<name> of a Codex agent that can take a turn.");
  const agent = agentName;
  assert.ok(existsSync(FAKE_CODEX_DIRECTORY), "The fake Codex is missing. Run this script with --prepare first.");
  const record = instance();
  assertMutationAllowed({
    command: NAME,
    allowMutations: process.argv.includes("--allow-mutations"),
    instanceNamed: true,
    target: record.instanceId,
  });
  const session = await connectToDevApp(record.remoteDebuggingPort, logger, {
    expectedRendererPort: record.rendererPort,
    ownerPid: record.pid,
  });
  const page = session.page;
  page.setDefaultTimeout(WAIT_MS);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  async function check(id: string, name: string, run: () => Promise<string | undefined>): Promise<void> {
    try {
      const detail = await run();
      checks.push({ id, name, status: "passed", ...(detail === undefined ? {} : { detail }) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await page.screenshot({ path: resolve(OUT, `${id}.png`) }).catch(() => undefined);
      checks.push({ id, name, status: "failed", detail: message });
    }
  }

  try {
    await reload(page);

    await check("w1", "the default order is unread-group", async () => {
      assert.equal(await storedOrder(page), null, "The dev profile already stores a chat order.");
      assert.equal(await checkedOrder(page), "unread-group");
      return "unread-group checked";
    });

    await check("w2", "an unknown stored value falls back to the default", async () => {
      await page.evaluate((key) => window.localStorage.setItem(key, "oldest-first"), STORAGE_KEY);
      await reload(page);
      assert.equal(await checkedOrder(page), "unread-group");
      await page.evaluate((key) => window.localStorage.removeItem(key), STORAGE_KEY);
      await reload(page);
      return "oldest-first -> unread-group";
    });

    await check("w7", "the working-first choice persists across a reload", async () => {
      await chooseWorkingFirst(page);
      await reload(page);
      assert.equal(await checkedOrder(page), "working-first");
      return "stored and shown";
    });

    let baseline: { section: string | null; index: number } = { section: null, index: -1 };
    let sectionsBefore: string[] = [];
    let pinnedBefore: string[] = [];

    await check("w3", "a working agent moves to the top of its section", async () => {
      baseline = await rowIndex(page, agent);
      assert.ok(baseline.section !== null, `No sidebar section holds "${agentName}".`);
      const before = await page.evaluate(
        ({ wanted, sectionId }) => {
          const rows = [
            ...document.querySelectorAll<HTMLButtonElement>(`section[data-section-id="${sectionId}"] button.agent-row`),
          ];
          return {
            index: rows.findIndex((row) => (row.getAttribute("aria-label") ?? "").split(",")[0] === wanted),
            count: rows.length,
          };
        },
        { wanted: agentName, sectionId: baseline.section },
      );
      assert.ok(before.count >= 2, "The section of the agent needs two or more rows.");
      assert.ok(before.index > 0, "The agent is already at the top; seed another agent above it.");

      const first = rows(page).first();
      const pinName = await rowName(first);
      assert.ok(pinName && pinName !== agentName, "Seed another agent above the working agent to pin.");
      await pinAgent(page, pinName);
      pinnedBefore = await pinnedNames(page).allInnerTexts();
      sectionsBefore = await sectionOrder(page);

      await useFakeCodex(page, agent);
      const composer = await openAgent(page, agent);
      await composer.click();
      await composer.press("ControlOrMeta+A");
      await composer.press("Delete");
      await page.keyboard.type(prompt);
      await composer.press("Enter");
      const moved = await waitForIndex(page, agent, (value) => value.index === 0, "the agent reaches the top");
      assert.equal(moved.section, baseline.section, "The agent left its section.");
      return `index ${before.index} -> 0`;
    });

    await check("w4", "the idle agent returns to its layout place when the reply ends", async () => {
      if (baseline.index < 0) throw new Error("w3 did not run.");
      await page.waitForFunction(
        () => document.querySelectorAll('article[data-slot="message"][data-streaming]').length === 0,
        null,
        { timeout: WAIT_MS * 4 },
      );
      const back = await waitForIndex(
        page,
        agent,
        (value) => value.index === baseline.index && value.section === baseline.section,
        "the agent returns to its layout place",
        WAIT_MS * 2,
      );
      return `back to index ${back.index}`;
    });

    await check("w5", "a pinned agent stays in the pinned group while another works", async () => {
      assert.ok(pinnedBefore.length > 0, "w3 did not pin an agent.");
      const names = (await pinnedNames(page).allInnerTexts()).map((name) => name.trim());
      assert.deepEqual(
        names,
        pinnedBefore.map((name) => name.trim()),
        "The pinned group changed.",
      );
      return names.join(", ");
    });

    await check("w6", "folders keep their order while an agent works", async () => {
      assert.deepEqual(await sectionOrder(page), sectionsBefore, "The section order changed.");
      return `${sectionsBefore.length} sections kept`;
    });

    assert.deepEqual(pageErrors, [], "The renderer reported an error.");
  } finally {
    const passed = checks.filter((entry) => entry.status === "passed").length;
    const path = writeReport(NAME, {
      passed: passed === checks.length && pageErrors.length === 0,
      agent,
      checks,
      pageErrors,
    });
    await session.close();
    process.stdout.write(`${passed}/${checks.length} checks passed. Report: ${path}\n`);
    if (passed !== checks.length || pageErrors.length > 0) process.exitCode = 1;
  }
}

if (prepare) await writePrepared();
else await run();
