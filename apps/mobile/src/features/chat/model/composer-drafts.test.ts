import type { ComposerDraftRecord } from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { draftKeyOf } from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { beforeEach, describe, expect, it } from "vitest";
import {
  deleteComposerDrafts,
  exportComposerDrafts,
  hydrateComposerDrafts,
  mergeComposerDrafts,
  reconcileComposerDrafts,
} from "./composer-drafts";

function record(overrides: Partial<ComposerDraftRecord> = {}): ComposerDraftRecord {
  return {
    id: "draft-1",
    kind: "agent",
    serverId: "s1",
    targetId: "a1",
    threadId: null,
    text: "remote text",
    attachments: [],
    replyToMessageId: null,
    updatedAt: 1_000,
    writerId: "device-b",
    deleted: false,
    ...overrides,
  };
}

describe("mobile composer drafts", () => {
  beforeEach(() => {
    deleteComposerDrafts();
  });

  it("hydrates a stored draft once", () => {
    hydrateComposerDrafts([{ key: "agent:s1:a1", serverId: "s1", text: "stored", updatedAt: 500 }]);
    hydrateComposerDrafts([{ key: "agent:s1:a1", serverId: "s1", text: "newer", updatedAt: 900 }]);
    expect(exportComposerDrafts()).toEqual([{ key: "agent:s1:a1", serverId: "s1", text: "stored", updatedAt: 500 }]);
  });

  it("merges a newer remote draft and keeps a newer local draft", () => {
    const key = draftKeyOf({ kind: "agent", serverId: "s1", targetId: "a1", threadId: null });
    hydrateComposerDrafts([{ key, serverId: "s1", text: "local", updatedAt: 2_000 }]);
    mergeComposerDrafts([record({ text: "older", updatedAt: 1_000 })]);
    expect(exportComposerDrafts()[0]?.text).toBe("local");
    mergeComposerDrafts([record({ text: "remote", updatedAt: 3_000 })]);
    expect(exportComposerDrafts()[0]?.text).toBe("remote");
    expect(exportComposerDrafts()[0]?.updatedAt).toBe(3_000);
  });

  it("removes a draft when the host sends a tombstone", () => {
    const key = draftKeyOf({ kind: "agent", serverId: "s1", targetId: "a1", threadId: null });
    hydrateComposerDrafts([{ key, serverId: "s1", text: "gone", updatedAt: 1_000 }]);
    mergeComposerDrafts([record({ deleted: true, text: "", updatedAt: 2_000 })]);
    expect(exportComposerDrafts()).toEqual([]);
  });

  it("drops a draft that the host no longer returns", () => {
    hydrateComposerDrafts([
      { key: "agent:s1:a1", serverId: "s1", text: "gone", updatedAt: 1_000, id: "draft-1" },
      { key: "agent:s1:a2", serverId: "s1", text: "local only", updatedAt: 1_000 },
    ]);
    reconcileComposerDrafts("s1", []);
    expect(exportComposerDrafts().map((entry) => entry.key)).toEqual(["agent:s1:a2"]);
  });

  it("does not add a tombstone for an unknown draft", () => {
    mergeComposerDrafts([record({ deleted: true, text: "", updatedAt: 2_000, targetId: "other" })]);
    expect(exportComposerDrafts()).toEqual([]);
  });
});
