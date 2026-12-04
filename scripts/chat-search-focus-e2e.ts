import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { chromium, type Page } from "playwright-core";
import { assertMutationAllowed, connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";

declare global {
  interface Window {
    __longTasks?: number[];
  }
}

const OUT = resolve(import.meta.dirname, "../.openbot-build/chat-search-focus-e2e");
const SEARCH = ".chat-search-input";
const COMPOSER = ".composer [contenteditable='true']";
const ITERATIONS = 20;
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const storybook = option("storybook");
const storyId = option("story") ?? "conversation-conversation--long-history";
const allowMutations = process.argv.includes("--allow-mutations");

function option(name: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
}

interface CaseResult {
  id: string;
  kind: "red" | "guard";
  passed: boolean;
  detail: string;
}

const results: CaseResult[] = [];

async function record(id: string, kind: CaseResult["kind"], body: () => Promise<string>): Promise<void> {
  try {
    const detail = await body();
    results.push({ id, kind, passed: true, detail });
  } catch (error) {
    results.push({ id, kind, passed: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

async function openSearch(page: Page): Promise<void> {
  await page.locator(COMPOSER).click();
  await page.keyboard.press(`${MOD}+f`);
  await page.locator(SEARCH).waitFor({ state: "visible" });
  await page.waitForFunction((selector) => document.activeElement?.matches(selector), SEARCH, { timeout: 2_000 });
}

async function searchFocused(page: Page): Promise<boolean> {
  return page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, SEARCH);
}

async function composerText(page: Page): Promise<string> {
  return page.locator(COMPOSER).innerText();
}

async function writeReport(target: string, error?: unknown): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const report = {
    target,
    platform: process.platform,
    iterations: ITERATIONS,
    passed: results.every((item) => item.passed) && error === undefined,
    error: error instanceof Error ? error.message : error === undefined ? null : String(error),
    cases: results,
  };
  writeFileSync(resolve(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

async function runCases(page: Page): Promise<void> {
  page.setDefaultTimeout(15_000);

  await record("1", "red", async () => {
    let focused = 0;
    for (let index = 0; index < ITERATIONS; index += 1) {
      await openSearch(page);
      if (await searchFocused(page)) focused += 1;
      await page.keyboard.type("release");
      assert.equal(await page.locator(SEARCH).inputValue(), "release");
      await page.keyboard.press("Escape");
      await page.locator(SEARCH).waitFor({ state: "detached" });
    }
    assert.equal(focused, ITERATIONS, `${focused}/${ITERATIONS} opens focused the field`);
    return `${focused}/${ITERATIONS} opens focused the field and took the text`;
  });

  await record("2", "red", async () => {
    await openSearch(page);
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    await openSearch(page);
    assert.ok(await searchFocused(page), "the second open lost focus");
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    return "the second open focused the field";
  });

  await record("3", "red", async () => {
    await openSearch(page);
    await page.keyboard.type("abcdefghij");
    assert.equal(await page.locator(SEARCH).inputValue(), "abcdefghij");
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    return "ten characters landed in the field";
  });

  await record("4", "red", async () => {
    await openSearch(page);
    const before = await composerText(page);
    await page.locator(COMPOSER).click();
    await page.keyboard.type("x");
    await page.keyboard.press(`${MOD}+f`);
    await page.keyboard.press("Escape");
    const after = await composerText(page);
    assert.notEqual(after, before, "the composer did not take the text");
    assert.ok(!(await searchFocused(page)), "the search field kept the focus");
    return "a pointer down in the composer cancels the refocus";
  });

  await record("5", "guard", async () => {
    await openSearch(page);
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    await page.waitForFunction((selector) => document.activeElement?.matches(selector), COMPOSER, { timeout: 2_000 });
    return "Escape returned focus to the composer";
  });

  await record("6", "guard", async () => {
    await openSearch(page);
    await page.keyboard.type("rel");
    await page.evaluate((selector) => {
      const input = document.querySelector<HTMLInputElement>(selector);
      input?.setSelectionRange(1, 1);
    }, SEARCH);
    await page.keyboard.type("e");
    const state = await page.evaluate((selector) => {
      const input = document.querySelector<HTMLInputElement>(selector);
      return { focused: document.activeElement?.matches(selector) ?? false, value: input?.value };
    }, SEARCH);
    assert.ok(state.focused, "the field lost focus on a query change");
    assert.equal(state.value, "reel");
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    return "the field kept focus and took the mid-string character";
  });

  await record("7", "red", async () => {
    await openSearch(page);
    await page.evaluate(() => {
      window.__longTasks = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__longTasks?.push(entry.duration);
      }).observe({ entryTypes: ["longtask"] });
    });
    await page.keyboard.type("streaming");
    const long = await page.evaluate(() => window.__longTasks ?? []);
    const worst = long.reduce((max, value) => Math.max(max, value), 0);
    assert.ok(await searchFocused(page), "the field lost focus while the story streamed");
    assert.ok(worst <= 50, `a long task of ${Math.round(worst)} ms exceeded 50 ms`);
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    return `ten keystrokes, worst long task ${Math.round(worst)} ms`;
  });

  await record("8", "guard", async () => {
    await openSearch(page);
    await page.keyboard.type("abc");
    await page.keyboard.press(`${MOD}+f`);
    await page.waitForFunction(
      (selector) => {
        const input = document.querySelector<HTMLInputElement>(selector);
        return input?.value === "abc" && input.selectionStart === 0 && input.selectionEnd === 3;
      },
      SEARCH,
      { timeout: 2_000 },
    );
    await page.keyboard.press("Escape");
    await page.locator(SEARCH).waitFor({ state: "detached" });
    return "a second Cmd+F selected the typed text";
  });
}

async function main(): Promise<void> {
  if (storybook) {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    try {
      await page.goto(`${storybook}/iframe.html?id=${storyId}&viewMode=story`);
      await page.locator(COMPOSER).waitFor();
      await runCases(page);
    } finally {
      await browser.close();
    }
    await writeReport("storybook");
    process.exit(results.every((item) => item.passed) ? 0 : 1);
  }

  const instances = readDevInstanceRecords().filter(
    (record) => record.service === "app" && resolve(record.projectRoot) === resolve(process.cwd()),
  );
  assert.equal(instances.length, 1, "Start one dev app for this worktree first.");
  const instance = instances[0];
  assert.ok(instance);
  assertMutationAllowed({
    command: "chat-search-focus-e2e",
    allowMutations,
    instanceNamed: true,
    target: instance.instanceId,
  });
  const session = await connectToDevApp(instance.remoteDebuggingPort, createOpenBotLogger("chat-search-focus-e2e"), {
    expectedRendererPort: instance.rendererPort,
    ownerPid: instance.pid,
  });
  try {
    await runCases(session.page);
  } finally {
    await session.close?.();
  }
  await writeReport("app");
  process.exit(results.every((item) => item.passed) ? 0 : 1);
}

main().catch(async (error) => {
  await writeReport(storybook ? "storybook" : "app", error);
  process.exit(1);
});
