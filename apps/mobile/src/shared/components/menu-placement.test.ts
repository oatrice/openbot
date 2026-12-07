// Imports are relative on purpose: vitest has no `@/` alias resolver.
import { describe, expect, it } from "vitest";
import { createPlacementStore, menuRoom } from "./menu-placement";

const base = {
  windowHeight: 800,
  safeAreaTop: 40,
  safeAreaBottom: 20,
  anchorY: 300,
  anchorHeight: 36,
};

describe("menuRoom", () => {
  it("opens below when there is more room below the anchor", () => {
    expect(menuRoom(base).placement).toBe("bottom");
  });

  it("opens above when the anchor is near the bottom", () => {
    expect(menuRoom({ ...base, anchorY: 700 }).placement).toBe("top");
  });

  it("never returns a height taller than the screen", () => {
    const room = menuRoom(base);
    expect(room.maxHeight).toBeGreaterThan(0);
    expect(room.maxHeight).toBeLessThanOrEqual(base.windowHeight);
  });
});

describe("createPlacementStore", () => {
  it("resolves the placement measured for the same inputs", () => {
    const store = createPlacementStore();
    store.measure(base);
    expect(store.resolve(base)).toEqual(menuRoom(base));
  });

  it("returns the documented default when nothing was measured", () => {
    const store = createPlacementStore();
    const room = store.resolve(base);
    expect(room.placement).toBe("bottom");
    expect(room.maxHeight).toBeGreaterThanOrEqual(0);
    expect(room.maxHeight).toBeLessThanOrEqual(base.windowHeight);
  });

  it("never returns a stale placement after the inputs change", () => {
    const store = createPlacementStore();
    store.measure(base);
    const rotated = { ...base, windowHeight: 480, safeAreaBottom: 34 };

    expect(store.resolve(rotated)).toEqual(menuRoom(rotated));
    expect(store.resolve(rotated)).not.toEqual(menuRoom(base));
    expect(store.invalidationReason()).toBe("inputs-changed");
  });

  it("computes from the new inputs again after an explicit invalidation", () => {
    const store = createPlacementStore();
    store.measure(base);
    store.invalidate("rotation");

    expect(store.resolve(base)).toEqual(menuRoom(base));
    expect(store.invalidationReason()).toBe("rotation");
  });

  it("returns the same placement twice for the same inputs", () => {
    const store = createPlacementStore();
    store.measure(base);
    expect(store.resolve(base)).toEqual(store.resolve(base));
  });
});
