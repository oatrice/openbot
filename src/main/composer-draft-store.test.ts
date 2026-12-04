import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComposerDraftRecord } from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ComposerDraftStore, ComposerDraftStoreFailure } from "./composer-draft-store";

const MEMBER = "member-1";

function record(overrides: Partial<ComposerDraftRecord> = {}): ComposerDraftRecord {
  return {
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
    ...overrides,
  };
}

describe("composer draft store", () => {
  let root: string;
  let store: ComposerDraftStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "composer-drafts-"));
    store = new ComposerDraftStore(root);
    await Effect.runPromise(store.load());
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("writes and reads a draft", async () => {
    const saved = await Effect.runPromise(store.upsert(MEMBER, record()));
    expect(saved.text).toBe("hello");
    expect(store.records(MEMBER)).toHaveLength(1);
    expect(store.live(MEMBER)).toHaveLength(1);
    const reloaded = new ComposerDraftStore(root);
    await Effect.runPromise(reloaded.load());
    expect(reloaded.records(MEMBER)[0]?.text).toBe("hello");
  });

  it("keeps the newer record", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    const stale = await Effect.runPromise(store.upsert(MEMBER, record({ text: "old", updatedAt: 500 })));
    expect(stale.text).toBe("hello");
    const fresh = await Effect.runPromise(store.upsert(MEMBER, record({ text: "new", updatedAt: 2_000 })));
    expect(fresh.text).toBe("new");
  });

  it("collapses two ids with the same target", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    const winner = await Effect.runPromise(
      store.upsert(MEMBER, record({ id: "draft-2", text: "other device", updatedAt: 2_000, writerId: "dev-b" })),
    );
    expect(winner.id).toBe("draft-1");
    expect(store.records(MEMBER)).toHaveLength(1);
    expect(store.records(MEMBER)[0]?.text).toBe("other device");
  });

  it("writes a tombstone on delete", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    expect(await Effect.runPromise(store.remove(MEMBER, { target: record() }))).toBe(true);
    const [tombstone] = store.records(MEMBER);
    expect(tombstone?.deleted).toBe(true);
    expect(tombstone?.text).toBe("");
    expect(store.live(MEMBER)).toHaveLength(0);
    expect(await Effect.runPromise(store.remove(MEMBER, { id: "missing" }))).toBe(false);
  });

  it("blocks a stale push after delete", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    await Effect.runPromise(store.remove(MEMBER, { id: "draft-1" }));
    const tombstoned = store.records(MEMBER)[0];
    const stale = await Effect.runPromise(store.upsert(MEMBER, record({ updatedAt: 500, text: "resurrect" })));
    expect(stale.deleted).toBe(true);
    expect(stale.updatedAt).toBe(tombstoned?.updatedAt);
    expect(store.live(MEMBER)).toHaveLength(0);
  });

  it("deletes all drafts of one member only", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    await Effect.runPromise(store.upsert(MEMBER, record({ id: "draft-2", targetId: "a2" })));
    await Effect.runPromise(store.upsert("member-2", record({ id: "draft-9", targetId: "a9" })));
    expect(await Effect.runPromise(store.removeAll(MEMBER))).toBe(2);
    expect(store.live(MEMBER)).toHaveLength(0);
    expect(store.live("member-2")).toHaveLength(1);
  });

  it("refuses more than the draft limit", async () => {
    for (let index = 0; index < 500; index += 1)
      await Effect.runPromise(store.upsert(MEMBER, record({ id: `draft-${index}`, targetId: `a${index}`, text: "" })));
    await expect(
      Effect.runPromise(store.upsert(MEMBER, record({ id: "overflow", targetId: "overflow" }))),
    ).rejects.toBeInstanceOf(ComposerDraftStoreFailure);
  }, 180_000);

  it("sets aside a damaged draft file and keeps the rest", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    await Effect.runPromise(store.upsert(MEMBER, record({ id: "draft-2", targetId: "a2", text: "second" })));
    const [directory] = await readdir(root);
    await mkdir(join(root, String(directory)), { recursive: true });
    await writeFile(join(root, String(directory), "draft-2.json"), "{not json", "utf8");
    const reloaded = new ComposerDraftStore(root);
    await Effect.runPromise(reloaded.load());
    expect(reloaded.records(MEMBER)).toHaveLength(1);
    expect(reloaded.live(MEMBER)[0]?.id).toBe("draft-1");
    const files = await readdir(join(root, String(directory)));
    expect(files.some((file) => file.includes(".corrupt-"))).toBe(true);
  });

  it("writes the record file under the member directory", async () => {
    await Effect.runPromise(store.upsert(MEMBER, record()));
    const [directory] = await readdir(root);
    const file = await readFile(join(root, String(directory), "draft-1.json"), "utf8");
    expect(JSON.parse(file)).toEqual({ version: 1, draft: record() });
  });
});
