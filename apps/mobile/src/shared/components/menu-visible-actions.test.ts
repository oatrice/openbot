// Imports are relative on purpose: vitest has no `@/` alias resolver.
import { describe, expect, it } from "vitest";
import { visibleActions } from "./menu-visible-actions";

const snapshot = [{ id: "frozen" }];
const live = [{ id: "live" }];

describe("visibleActions", () => {
  it("renders the live list before the menu opens", () => {
    expect(visibleActions("closed-premounted", undefined, live)).toBe(live);
    expect(visibleActions("opening", undefined, live)).toBe(live);
  });

  it("renders the snapshot while open even when the live list changed", () => {
    expect(visibleActions("open", snapshot, live)).toBe(snapshot);
    expect(visibleActions("open", snapshot, live)).not.toBe(live);
  });

  it("renders the live list again after close", () => {
    expect(visibleActions("closing", undefined, live)).toBe(live);
    expect(visibleActions("closed-premounted", undefined, live)).toBe(live);
  });

  it("falls back to the live list when no snapshot exists", () => {
    expect(visibleActions("open", undefined, live)).toBe(live);
  });
});
