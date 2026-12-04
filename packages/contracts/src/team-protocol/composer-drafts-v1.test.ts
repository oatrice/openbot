import { describe, expect, it } from "vitest";
import {
  COMPOSER_DRAFTS_CODECS,
  COMPOSER_DRAFTS_LIMITS,
  COMPOSER_DRAFTS_ROUTES,
  type ComposerDraftRecord,
  composerDraftTextBytes,
  draftKeyOf,
  draftWins,
  isComposerDraftId,
  isComposerDraftRecord,
  targetFromDraftKey,
  targetFromLegacy,
} from "./composer-drafts-v1";
import { COMPOSER_DRAFTS_SYNC_COLLECTION } from "./sync-collections";
import { parseSyncName } from "./sync-v1";

const base: ComposerDraftRecord = {
  id: "draft-1",
  kind: "agent",
  serverId: "s1",
  targetId: "a1",
  threadId: null,
  text: "hello",
  attachments: [],
  replyToMessageId: null,
  updatedAt: 1_000,
  writerId: "dev-a",
  deleted: false,
};

describe("composer draft contract", () => {
  it("accepts the collection name", () => {
    expect(parseSyncName("composer-drafts.v1")).not.toBeNull();
    expect(COMPOSER_DRAFTS_SYNC_COLLECTION.name).toBe("composer-drafts.v1");
  });

  it("builds stable local keys", () => {
    expect(draftKeyOf({ kind: "agent", serverId: "s1", targetId: "a1", threadId: null })).toBe("agent:s1:a1");
    expect(draftKeyOf({ kind: "channel", serverId: "s:1", targetId: "c:1", threadId: null })).toBe(
      "channel:s%3A1:c%3A1",
    );
    expect(draftKeyOf({ kind: "agent", serverId: "local", targetId: "a1", threadId: "t1" })).toBe(
      "agent:local:a1:thread:t1",
    );
  });

  it("maps a local key back to its target", () => {
    const target = { kind: "channel" as const, serverId: "s:1", targetId: "c:1", threadId: "t:1" };
    expect(targetFromDraftKey(draftKeyOf(target))).toEqual(target);
    expect(targetFromDraftKey("broken")).toBeNull();
  });

  it("maps legacy keys to targets", () => {
    expect(targetFromLegacy("agents", "s1:a1")).toEqual({
      kind: "agent",
      serverId: "s1",
      targetId: "a1",
      threadId: null,
    });
    expect(targetFromLegacy("agents", "a1")).toEqual({
      kind: "agent",
      serverId: "local",
      targetId: "a1",
      threadId: null,
    });
    expect(targetFromLegacy("channels", "s1:c1")).toEqual({
      kind: "channel",
      serverId: "s1",
      targetId: "c1",
      threadId: null,
    });
    expect(targetFromLegacy("threads", "s1:a1\u0000t1")).toEqual({
      kind: "agent",
      serverId: "s1",
      targetId: "a1",
      threadId: "t1",
    });
  });

  it("resolves conflicts by timestamp then writer", () => {
    expect(draftWins({ ...base, updatedAt: 2_000 }, base)).toBe(true);
    expect(draftWins({ ...base, updatedAt: 1_000, writerId: "dev-b" }, base)).toBe(true);
    expect(draftWins({ ...base, updatedAt: 500 }, base)).toBe(false);
    expect(draftWins({ ...base, writerId: "dev-a" }, base)).toBe(false);
  });

  it("rejects unsafe ids", () => {
    expect(isComposerDraftId("draft-1")).toBe(true);
    for (const id of ["../other/x", "a/b", "a\\b", "", "x".repeat(COMPOSER_DRAFTS_LIMITS.id + 1)])
      expect(isComposerDraftId(id)).toBe(false);
  });

  it("rejects records outside limits", () => {
    expect(isComposerDraftRecord(base)).toBe(true);
    expect(isComposerDraftRecord({ ...base, text: "x".repeat(COMPOSER_DRAFTS_LIMITS.textBytes + 1) })).toBe(false);
    expect(isComposerDraftRecord({ ...base, updatedAt: Number.NaN })).toBe(false);
    expect(isComposerDraftRecord({ ...base, deleted: "no" })).toBe(false);
    expect(composerDraftTextBytes("ก")).toBe(3);
  });

  it("decodes tombstones", () => {
    const response = COMPOSER_DRAFTS_CODECS.get(COMPOSER_DRAFTS_ROUTES.read);
    expect(response).toBeDefined();
    const decoded = response?.response(200, { drafts: [{ ...base, deleted: true, text: "" }] });
    expect(decoded).toEqual({ drafts: [{ ...base, deleted: true, text: "" }] });
  });

  it("leaves the text size limit to the route so it can answer 413", () => {
    const set = COMPOSER_DRAFTS_CODECS.get(COMPOSER_DRAFTS_ROUTES.set);
    const large = { ...base, text: "x".repeat(COMPOSER_DRAFTS_LIMITS.textBytes + 1) };
    expect(() => set?.request({ draft: large })).not.toThrow();
    expect(isComposerDraftRecord(large)).toBe(false);
  });
});
