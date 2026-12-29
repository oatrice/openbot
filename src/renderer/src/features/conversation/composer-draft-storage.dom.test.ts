// @ts-nocheck
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearStoredComposerDrafts,
  composerDraftWriterId,
  readStoredComposerDrafts,
  writeStoredComposerDrafts,
} from "./composer-draft-storage";

const LEGACY_KEY = "openbot:composer-drafts";
const V2_KEY = "openbot:composer-drafts:v2";

function draft(text: string) {
  return { text, attachments: [], replyToMessageId: null };
}

describe("composer draft storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("reads the legacy payload when there is no v2 payload", () => {
    window.localStorage.setItem(
      LEGACY_KEY,
      JSON.stringify({
        agents: { "s1:a1": { text: "legacy agent" } },
        channels: {},
        threads: { "s1:a1\u0000t1": "legacy thread" },
      }),
    );
    const stored = readStoredComposerDrafts();
    expect(stored.agents["s1:a1"]?.text).toBe("legacy agent");
    expect(stored.threads["s1:a1\u0000t1"]?.text).toBe("legacy thread");
  });

  it("writes v2 and keeps the legacy payload readable by an older renderer", () => {
    writeStoredComposerDrafts({
      agents: { "s1:a1": { text: "hello", attachments: [], replyToMessageId: null } },
      channels: {},
      threads: { "s1:a1\u0000t1": { text: "thread text", attachments: [], replyToMessageId: null } },
    });
    const v2 = JSON.parse(window.localStorage.getItem(V2_KEY) ?? "null");
    expect(v2.version).toBe(2);
    expect(v2.agents["s1:a1"].text).toBe("hello");
    const legacy = JSON.parse(window.localStorage.getItem(LEGACY_KEY) ?? "null");
    expect(legacy.agents["s1:a1"].text).toBe("hello");
    expect(legacy.threads["s1:a1\u0000t1"]).toBe("thread text");
    expect(readStoredComposerDrafts().agents["s1:a1"]?.text).toBe("hello");
  });

  it("keeps the timestamp when the text does not change", () => {
    writeStoredComposerDrafts({ agents: { "s1:a1": draft("same") }, channels: {}, threads: {} }, 1_000);
    writeStoredComposerDrafts({ agents: { "s1:a1": draft("same") }, channels: {}, threads: {} }, 2_000);
    const v2 = JSON.parse(window.localStorage.getItem(V2_KEY) ?? "null");
    expect(v2.agents["s1:a1"].updatedAt).toBe(1_000);
  });

  it("bumps the timestamp when the text changes", () => {
    writeStoredComposerDrafts({ agents: { "s1:a1": draft("one") }, channels: {}, threads: {} }, 1_000);
    writeStoredComposerDrafts({ agents: { "s1:a1": draft("two") }, channels: {}, threads: {} }, 2_000);
    const v2 = JSON.parse(window.localStorage.getItem(V2_KEY) ?? "null");
    expect(v2.agents["s1:a1"].updatedAt).toBe(2_000);
    expect(v2.agents["s1:a1"].writerId).toBe(composerDraftWriterId());
  });

  it("clears both keys", () => {
    writeStoredComposerDrafts({ agents: { "s1:a1": draft("x") }, channels: {}, threads: {} });
    clearStoredComposerDrafts();
    expect(window.localStorage.getItem(V2_KEY)).toBeNull();
    expect(window.localStorage.getItem(LEGACY_KEY)).toBeNull();
  });
});
