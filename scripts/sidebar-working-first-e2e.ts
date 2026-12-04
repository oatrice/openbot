import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { UpdateAgentInput } from "@openbot/contracts/ipc";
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
const FAKE_LOG = resolve(FAKE_CODEX_DIRECTORY, "codex.jsonl");
const CODEX_MODEL = "gpt-5.5";
const STORAGE_KEY = "openbot:sidebar-chat-order";
const DELTAS = 240;
const DELTA_MS = 120;

const t = translateFor("en");
const logger = createOpenBotLogger(NAME);
const prepare = process.argv.includes("--prepare");
const agentArgument = argument("agent");
const prompt = argument("prompt") ?? "Write 300 short numbered facts about rivers, one per line. Do not use tools.";

class BlockedError extends Error {}

interface Check {
  id: string;
  name: string;
  status: "passed" | "failed" | "blocked";
  detail?: string;
}

const checks: Check[] = [];
let blockedReason: string | null = null;
const pageErrors: string[] = [];

function instance() {
  const records = readDevInstanceRecords().filter(
    (record) => record.service === "app" && resolve(record.projectRoot) === resolve(process.cwd()),
  );
  const [record] = records;
  if (!record || records.length !== 1) {
    throw new BlockedError("Start one dev app for this worktree with bun run dev.");
  }
  return record;
}

const nav = (page: Page) => page.getByRole("navigation", { name: t("sidebar.nav.label"), exact: true });
const rows = (page: Page) => nav(page).locator("button.agent-row");
const sections = (page: Page) => nav(page).locator("section.sidebar-chat-group.sidebar-section[data-section-id]");
const pinnedNames = (page: Page) => nav(page).locator(".sidebar-pinned-name");
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const rowByName = (page: Page, name: string) =>
  nav(page).getByRole("button", { name: new RegExp(`^${literal(name)}(,|$)`) });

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

async function waitForIndex(
  page: Page,
  name: string,
  expected: { section: string | null; index: number },
  label: string,
  timeoutMs = WAIT_MS,
): Promise<{ section: string | null; index: number }> {
  try {
    await page.waitForFunction(
      ({ wanted, navLabel, section, index }) => {
        const list = document.querySelector(`nav[aria-label="${navLabel}"]`);
        if (!list) return false;
        for (const candidate of list.querySelectorAll<HTMLElement>(
          "section.sidebar-chat-group.sidebar-section[data-section-id]",
        )) {
          const buttons = [...candidate.querySelectorAll<HTMLButtonElement>("button.agent-row")];
          const found = buttons.findIndex(
            (button) => (button.getAttribute("aria-label") ?? "").split(",")[0] === wanted,
          );
          if (found >= 0) return candidate.dataset.sectionId === section && found === index;
        }
        return false;
      },
      { wanted: name, navLabel: t("sidebar.nav.label"), section: expected.section, index: expected.index },
      { timeout: timeoutMs },
    );
  } catch {
    throw new Error(`Timed out: ${label}.`);
  }
  return rowIndex(page, name);
}

async function sectionOrder(page: Page): Promise<string[]> {
  return sections(page).evaluateAll((items) =>
    items.map((item) => item.getAttribute("data-section-id") ?? "").filter((id) => id !== ""),
  );
}

async function storedOrder(page: Page): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
}

async function filterButton(page: Page): Promise<Locator> {
  return page.getByRole("button", { name: new RegExp(`^${literal(t("sidebar.filter.button"))}(,|$)`) }).first();
}

async function checkedOrder(page: Page): Promise<"working-first" | "unread-group" | "other"> {
  await (await filterButton(page)).click();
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
  await (await filterButton(page)).click();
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
  await rowByName(page, name).click();
  const composer = page.locator('[role="textbox"][aria-multiline="true"]');
  await composer.waitFor();
  return composer;
}

interface AgentModelState {
  agentId: string;
  provider: "codex";
  model: string;
  reasoningEffort: NonNullable<UpdateAgentInput["reasoningEffort"]>;
}

async function useFakeCodex(page: Page, name: string): Promise<AgentModelState> {
  const state = await page.evaluate(
    async ({ wanted, modelId }) => {
      const models = await window.openbot.agent.listModels();
      const chosen = models.find((entry) => entry.provider === "codex" && entry.id === modelId);
      if (!chosen) return null;
      const agents = await window.openbot.agent.listAgents();
      const agent = agents.find((entry) => entry.name === wanted);
      if (agent?.provider !== "codex") return null;
      const original = {
        agentId: agent.id,
        provider: "codex" as const,
        model: agent.model,
        reasoningEffort: agent.reasoningEffort,
      };
      const efforts = chosen.supportedReasoningEfforts ?? [];
      await window.openbot.agent.updateAgent({
        agentId: agent.id,
        provider: "codex",
        model: chosen.id,
        reasoningEffort: efforts.includes("low") ? "low" : (chosen.defaultReasoningEffort ?? "low"),
      });
      return original;
    },
    { wanted: name, modelId: CODEX_MODEL },
  );
  if (!state) throw new BlockedError(`Seed: "${name}" is not a Codex agent, or the Codex model is missing.`);
  return state;
}

async function restoreAgent(page: Page, state: AgentModelState): Promise<void> {
  await page.evaluate(async (original) => {
    await window.openbot.agent.updateAgent({
      agentId: original.agentId,
      provider: original.provider,
      model: original.model,
      reasoningEffort: original.reasoningEffort,
    });
  }, state);
}

async function pinAgent(page: Page, name: string): Promise<void> {
  await rowByName(page, name).click({ button: "right" });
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

async function unpinAgent(page: Page, name: string): Promise<void> {
  const pinned = nav(page).locator(".sidebar-pinned-row").filter({ hasText: name }).first();
  if ((await pinned.count()) === 0) return;
  await pinned.click({ button: "right" });
  const menu = page.locator("[role=menu]").first();
  await menu.waitFor();
  await menu.getByRole("menuitem", { name: t("sidebar.unpin"), exact: true }).click();
}

function logSize(): number {
  return existsSync(FAKE_LOG) ? statSync(FAKE_LOG).size : 0;
}

async function waitForFakeTurn(before: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (logSize() > before) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new BlockedError("The dev app did not use the fake Codex. Start it with the env from --prepare.");
}

async function waitForWorkingMark(page: Page, name: string): Promise<void> {
  await page.waitForFunction(
    ({ wanted, navLabel }) => {
      const list = document.querySelector(`nav[aria-label="${navLabel}"]`);
      if (!list) return false;
      return [...list.querySelectorAll("button.agent-row")].some(
        (row) =>
          (row.getAttribute("aria-label") ?? "").split(",")[0] === wanted &&
          row.querySelector(".agent-row-agent-status-working") !== null,
      );
    },
    { wanted: name, navLabel: t("sidebar.nav.label") },
    { timeout: WAIT_MS },
  );
}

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

async function runChecks(page: Page, agent: string): Promise<void> {
  let baseline: { section: string | null; index: number } = { section: null, index: -1 };
  let sectionsBefore: string[] = [];
  let pinnedBefore: string[] = [];
  let originalOrder: string | null = null;
  let pinned: string | null = null;
  let originalModel: AgentModelState | null = null;

  async function check(id: string, name: string, run: () => Promise<string | undefined>): Promise<void> {
    try {
      const detail = await run();
      checks.push({ id, name, status: "passed", ...(detail === undefined ? {} : { detail }) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof BlockedError) {
        checks.push({ id, name, status: "blocked", detail: message });
        return;
      }
      await page.screenshot({ path: resolve(OUT, `${id}.png`) }).catch(() => undefined);
      checks.push({ id, name, status: "failed", detail: message });
    }
  }

  try {
    await reload(page);
    originalOrder = await storedOrder(page);

    await check("w1", "the default order is unread-group", async () => {
      if (originalOrder !== null) {
        throw new BlockedError("Seed: clear openbot:sidebar-chat-order, or use a fresh dev profile.");
      }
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

    await check("w3", "a working agent moves to the top of its section", async () => {
      baseline = await rowIndex(page, agent);
      if (baseline.section === null) throw new BlockedError(`Seed: no sidebar section holds "${agent}".`);
      const rowsInSection = await page
        .locator(`section[data-section-id="${baseline.section}"] button.agent-row`)
        .count();
      if (rowsInSection < 2) throw new BlockedError("Seed: the agent's section needs two or more rows.");
      if (baseline.index === 0) throw new BlockedError("Seed: put another agent above the test agent.");

      const pinRow = nav(page)
        .locator(
          `section.sidebar-chat-group.sidebar-section[data-section-id]:not([data-section-id="${baseline.section}"]) button.agent-row`,
        )
        .first();
      if ((await pinRow.count()) === 0) throw new BlockedError("Seed: a second section with an agent to pin.");
      pinned = await rowName(pinRow);
      await pinAgent(page, pinned);
      pinnedBefore = (await pinnedNames(page).allInnerTexts()).map((name) => name.trim());
      sectionsBefore = await sectionOrder(page);

      originalModel = await useFakeCodex(page, agent);
      const composer = await openAgent(page, agent);
      await composer.click();
      await composer.press("ControlOrMeta+A");
      await composer.press("Delete");
      await page.keyboard.type(prompt);
      const before = logSize();
      await composer.press("Enter");
      await waitForFakeTurn(before, WAIT_MS);
      await waitForWorkingMark(page, agent);
      const moved = await waitForIndex(
        page,
        agent,
        { section: baseline.section, index: 0 },
        "the agent reaches the top",
      );
      assert.equal(moved.section, baseline.section, "The agent left its section.");
      return `index ${baseline.index} -> 0`;
    });

    await check("w4", "the idle agent returns to its layout place when the reply ends", async () => {
      if (baseline.index < 0) throw new BlockedError("w3 did not run, so the layout index is unknown.");
      await page.waitForFunction(
        () => document.querySelectorAll('article[data-slot="message"][data-streaming]').length === 0,
        null,
        { timeout: WAIT_MS * 4 },
      );
      const back = await waitForIndex(page, agent, baseline, "the agent returns to its layout place", WAIT_MS * 2);
      return `back to index ${back.index}`;
    });

    await check("w5", "a pinned agent stays in the pinned group while another works", async () => {
      if (pinnedBefore.length === 0) throw new BlockedError("w3 did not pin an agent.");
      const names = (await pinnedNames(page).allInnerTexts()).map((name) => name.trim());
      assert.deepEqual(names, pinnedBefore, "The pinned group changed.");
      return names.join(", ");
    });

    await check("w6", "folders keep their order while an agent works", async () => {
      if (sectionsBefore.length === 0) throw new BlockedError("w3 did not record the section order.");
      assert.deepEqual(await sectionOrder(page), sectionsBefore, "The section order changed.");
      return `${sectionsBefore.length} sections kept`;
    });
  } finally {
    if (pinned) await unpinAgent(page, pinned).catch(() => undefined);
    if (originalModel) await restoreAgent(page, originalModel);
    await page.evaluate(
      ({ key, original }) => {
        if (original === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, original);
      },
      { key: STORAGE_KEY, original: originalOrder },
    );
    await reload(page).catch(() => undefined);
  }
}

async function run(): Promise<void> {
  let session: Awaited<ReturnType<typeof connectToDevApp>> | null = null;
  try {
    if (!agentArgument) throw new BlockedError("Pass --agent=<name> of a Codex agent that can take a turn.");
    if (!existsSync(FAKE_LOG)) throw new BlockedError("Run this script with --prepare first to write the fake Codex.");
    const record = instance();
    assertMutationAllowed({
      command: NAME,
      allowMutations: process.argv.includes("--allow-mutations"),
      instanceNamed: true,
      target: record.instanceId,
    });
    session = await connectToDevApp(record.remoteDebuggingPort, logger, {
      expectedRendererPort: record.rendererPort,
      ownerPid: record.pid,
    });
    const page = session.page;
    page.setDefaultTimeout(WAIT_MS);
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await runChecks(page, agentArgument);
    if (pageErrors.length > 0) blockedReason = `${pageErrors.length} renderer page errors.`;
  } catch (error) {
    blockedReason = error instanceof Error ? error.message : String(error);
    if (checks.length === 0) {
      checks.push({ id: "preflight", name: "preflight", status: "blocked", detail: blockedReason });
    }
  } finally {
    if (session) await session.close();
    const passed = checks.filter((entry) => entry.status === "passed").length;
    const blocked = checks.filter((entry) => entry.status === "blocked").length;
    const ok = blockedReason === null && passed === checks.length && checks.length > 0 && pageErrors.length === 0;
    const path = writeReport(NAME, {
      passed: ok,
      agent: agentArgument ?? null,
      blockedReason,
      checks,
      pageErrors,
    });
    process.stdout.write(
      `${passed}/${checks.length} checks passed, ${blocked} blocked. ${blockedReason ?? ""} Report: ${path}\n`,
    );
    if (!ok) process.exitCode = 1;
  }
}

if (prepare) await writePrepared();
else await run();
