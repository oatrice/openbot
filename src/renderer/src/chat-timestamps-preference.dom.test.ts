import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "openbot:chat-timestamps";

beforeEach(() => {
  window.localStorage.clear();
  vi.resetModules();
});

afterEach(() => {
  window.localStorage.clear();
});

describe("chat timestamps preference", () => {
  it("shows timestamps by default when nothing is stored", async () => {
    const preference = await import("./chat-timestamps-preference");

    expect(preference.readChatTimestamps()).toBe(true);
    expect(preference.useChatTimestamps()()).toBe(true);
  });

  it("hides timestamps when the stored value is false", async () => {
    window.localStorage.setItem(STORAGE_KEY, "false");
    const preference = await import("./chat-timestamps-preference");

    expect(preference.readChatTimestamps()).toBe(false);
  });

  it("falls back to shown for an unknown stored value", async () => {
    window.localStorage.setItem(STORAGE_KEY, "unexpected");
    const preference = await import("./chat-timestamps-preference");

    expect(preference.readChatTimestamps()).toBe(true);
  });

  it("writes the choice and updates the signal", async () => {
    const preference = await import("./chat-timestamps-preference");

    preference.setChatTimestamps(false);
    flush();

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("false");
    expect(preference.useChatTimestamps()()).toBe(false);

    preference.setChatTimestamps(true);
    flush();

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("true");
    expect(preference.useChatTimestamps()()).toBe(true);
  });
});
