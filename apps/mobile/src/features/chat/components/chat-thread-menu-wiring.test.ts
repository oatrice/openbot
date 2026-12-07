// Imports are relative on purpose: vitest has no `@/` alias resolver.
// @ts-expect-error The mobile tsconfig has no node types; the node vitest project runs this file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(file: string): string {
  return readFileSync(new URL(file, import.meta.url), "utf8");
}

describe("chat thread menu wiring", () => {
  it("uses the chat-scoped wrapper in the header", () => {
    const header = source("./chat-header.tsx");
    expect(header).toMatch(/from "\.\/chat-thread-menu-view"/);
    expect(header).toMatch(/<ChatThreadMenuView/);
    expect(header).toMatch(/premount/);
  });

  it("keeps the two other header menus on the shared MenuView", () => {
    const header = source("./chat-header.tsx");
    const uses = header.match(/<MenuView/g) ?? [];
    expect(uses.length).toBeGreaterThanOrEqual(2);
  });

  it("forwards premount and the open/close callbacks in the Android wrapper", () => {
    const wrapper = source("./chat-thread-menu-view.android.tsx");
    expect(wrapper).toMatch(/premount/);
    expect(wrapper).toMatch(/onOpenMenu/);
    expect(wrapper).toMatch(/onCloseMenu/);
  });

  it("drives the premount state from the Android menu view", () => {
    const view = source("../../../shared/components/menu-view.android.tsx");
    expect(view).toMatch(/premountState\.open\(/);
    expect(view).toMatch(/premountState\.close\(/);
    expect(view).toMatch(/premountState\.settled\(/);
  });
});
