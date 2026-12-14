import { preferredMessageScrollBehavior } from "@openbot/ui/features/conversation/MessageNavigation";
import {
  badgeCountLabel,
  NEAR_ENTER_PX,
  NEAR_EXIT_PX,
  NEW_MESSAGE_BADGE_CAP,
  nextAtLatest,
  nextAtTop,
  readScrollNavigationFlag,
  SCROLL_NAVIGATION_FLAG_KEY,
  scrollEndpointsAvailable,
  scrollNavigationEnabled,
  setScrollNavigationEnabled,
  showsFloatingScrollButton,
} from "@openbot/ui/features/conversation/scroll-navigation";
import { afterEach, describe, expect, it, vi } from "vitest";

function storageWith(value: string | null) {
  return { getItem: () => value };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scroll navigation flag", () => {
  it("defaults off when the key is missing", () => {
    expect(SCROLL_NAVIGATION_FLAG_KEY).toBe("openbot:chat-scroll-navigation");
    expect(readScrollNavigationFlag(storageWith(null))).toBe(false);
  });

  it("turns on only for the exact value on", () => {
    expect(readScrollNavigationFlag(storageWith("on"))).toBe(true);
    for (const value of ["off", "true", "1", "", "ON", " on"]) {
      expect(readScrollNavigationFlag(storageWith(value))).toBe(false);
    }
  });

  it("falls back to off when storage throws", () => {
    const storage = {
      getItem: () => {
        throw new Error("access denied");
      },
    };
    expect(readScrollNavigationFlag(storage)).toBe(false);
  });

  it("falls back to off when no storage is available", () => {
    expect(readScrollNavigationFlag(null)).toBe(false);
  });

  it("applies a written switch without a reload", () => {
    window.localStorage.clear();
    expect(scrollNavigationEnabled()).toBe(false);

    setScrollNavigationEnabled(true);
    expect(scrollNavigationEnabled()).toBe(true);
    expect(window.localStorage.getItem(SCROLL_NAVIGATION_FLAG_KEY)).toBe("on");

    setScrollNavigationEnabled(false);
    expect(scrollNavigationEnabled()).toBe(false);
    expect(window.localStorage.getItem(SCROLL_NAVIGATION_FLAG_KEY)).toBeNull();
  });
});

describe("near-bottom hysteresis", () => {
  it("enters at 80px and only leaves above 120px", () => {
    expect(NEAR_ENTER_PX).toBe(80);
    expect(NEAR_EXIT_PX).toBe(120);
    expect(nextAtLatest(false, 80)).toBe(true);
    expect(nextAtLatest(false, 81)).toBe(false);
    expect(nextAtLatest(true, 120)).toBe(true);
    expect(nextAtLatest(true, 121)).toBe(false);
  });

  it("does not flip-flop across one pixel", () => {
    const readings = [81, 80, 81, 80, 121, 120, 80];
    let atLatest = false;
    const states = readings.map((remaining) => {
      atLatest = nextAtLatest(atLatest, remaining);
      return atLatest;
    });
    expect(states).toEqual([false, true, true, true, false, false, true]);
  });
});

describe("near-top hysteresis", () => {
  it("enters at 80px and only leaves above 120px, like the bottom", () => {
    expect(nextAtTop(false, 80)).toBe(true);
    expect(nextAtTop(false, 81)).toBe(false);
    expect(nextAtTop(true, 120)).toBe(true);
    expect(nextAtTop(true, 121)).toBe(false);
  });

  it("does not flip-flop across one pixel", () => {
    const readings = [81, 80, 81, 80, 121, 120, 80];
    let atTop = false;
    const states = readings.map((top) => {
      atTop = nextAtTop(atTop, top);
      return atTop;
    });
    expect(states).toEqual([false, true, true, true, false, false, true]);
  });
});

describe("endpoint availability", () => {
  it("depends on scrollable content, never on section count", () => {
    expect(scrollEndpointsAvailable(true, 0)).toBe(false);
    expect(scrollEndpointsAvailable(true, 1)).toBe(true);
    expect(scrollEndpointsAvailable(true, 2000)).toBe(true);
    expect(scrollEndpointsAvailable(false, 2000)).toBe(false);
  });
});

describe("floating scroll button", () => {
  it("keeps the current rule when the flag is off", () => {
    expect(showsFloatingScrollButton({ flagEnabled: false, showScrollToLatest: true, discontinuous: false })).toBe(
      true,
    );
    expect(showsFloatingScrollButton({ flagEnabled: false, showScrollToLatest: false, discontinuous: false })).toBe(
      false,
    );
    expect(showsFloatingScrollButton({ flagEnabled: false, showScrollToLatest: false, discontinuous: true })).toBe(
      true,
    );
  });

  it("is replaced by the rail badge when the flag is on", () => {
    expect(showsFloatingScrollButton({ flagEnabled: true, showScrollToLatest: true, discontinuous: false })).toBe(
      false,
    );
  });

  it("stays available for discontinuous history", () => {
    expect(showsFloatingScrollButton({ flagEnabled: true, showScrollToLatest: false, discontinuous: true })).toBe(true);
  });
});

describe("badge count", () => {
  it("caps the visible count at 99 plus", () => {
    expect(NEW_MESSAGE_BADGE_CAP).toBe(99);
    expect(badgeCountLabel(0)).toBe("");
    expect(badgeCountLabel(1)).toBe("1");
    expect(badgeCountLabel(99)).toBe("99");
    expect(badgeCountLabel(100)).toBe("99+");
  });
});

describe("reduced motion", () => {
  it("resolves the jump to instant", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({ matches: true }),
    });
    expect(preferredMessageScrollBehavior()).toBe("auto");
  });
});
