import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import {
  COMPOSER_DRAFTS_LIMITS,
  type ComposerDraftRecord,
  type ComposerDraftTarget,
  composerDraftTextBytes,
  draftWins,
  isComposerDraftRecord,
} from "@openbot/contracts/team-protocol/composer-drafts-v1";
import { Effect, Schema, Semaphore } from "effect";
import { setAsideDamagedFile, writeJsonFileAtomically } from "../backend/atomic-json-file";

export class ComposerDraftStoreFailure extends Schema.TaggedError<ComposerDraftStoreFailure>()(
  "ComposerDraftStoreFailure",
  {
    reason: Schema.Literals(["unavailable", "capacity"]),
    cause: Schema.Defect(),
  },
) {}

class ComposerDraftCapacityError extends Error {}

type DraftMap = Map<string, ComposerDraftRecord>;

function sameTarget(left: ComposerDraftTarget, right: ComposerDraftTarget): boolean {
  return (
    left.kind === right.kind &&
    left.serverId === right.serverId &&
    left.targetId === right.targetId &&
    left.threadId === right.threadId
  );
}

function decodeFile(value: unknown): ComposerDraftRecord | null {
  if (!isDynamicRecord(value) || value.version !== 1) return null;
  return isComposerDraftRecord(value.draft) ? value.draft : null;
}

function tombstone(draft: ComposerDraftRecord): ComposerDraftRecord {
  return {
    ...draft,
    text: "",
    attachments: [],
    replyToMessageId: null,
    updatedAt: Math.max(Date.now(), draft.updatedAt + 1),
    writerId: "host",
    deleted: true,
  };
}

export class ComposerDraftStore {
  readonly #root: string;
  readonly #members = new Map<string, DraftMap>();
  readonly #writes = Semaphore.makeUnsafe(1);
  readonly #listeners = new Set<(id: string) => void>();

  constructor(root: string) {
    this.#root = root;
  }

  load(): Effect.Effect<void, ComposerDraftStoreFailure> {
    return this.#run(() => this.#loadAll());
  }

  records(memberKey: string): readonly ComposerDraftRecord[] {
    return [...(this.#members.get(this.#hash(memberKey))?.values() ?? [])];
  }

  live(memberKey: string): readonly ComposerDraftRecord[] {
    return this.records(memberKey).filter((draft) => !draft.deleted);
  }

  get(memberKey: string, id: string): ComposerDraftRecord | null {
    return this.#members.get(this.#hash(memberKey))?.get(id) ?? null;
  }

  subscribe(listener: (id: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  upsert(
    memberKey: string,
    record: ComposerDraftRecord,
  ): Effect.Effect<ComposerDraftRecord, ComposerDraftStoreFailure> {
    return this.#run(() => this.#upsert(memberKey, record));
  }

  remove(
    memberKey: string,
    selector: { id: string } | { target: ComposerDraftTarget },
  ): Effect.Effect<boolean, ComposerDraftStoreFailure> {
    return this.#run(() => this.#remove(memberKey, selector));
  }

  removeAll(memberKey: string): Effect.Effect<number, ComposerDraftStoreFailure> {
    return this.#run(() => this.#removeAll(memberKey));
  }

  removeMember(memberKey: string): Effect.Effect<void, ComposerDraftStoreFailure> {
    return this.#run(async () => {
      this.#members.delete(this.#hash(memberKey));
      await rm(this.#directory(memberKey), { recursive: true, force: true });
    });
  }

  #hash(memberKey: string): string {
    return createHash("sha256").update(memberKey).digest("hex").slice(0, 32);
  }

  #directory(memberKey: string): string {
    return join(this.#root, this.#hash(memberKey));
  }

  #path(memberKey: string, id: string): string {
    return join(this.#directory(memberKey), `${id}.json`);
  }

  #run<T>(operation: () => Promise<T>): Effect.Effect<T, ComposerDraftStoreFailure> {
    return this.#writes.withPermit(
      Effect.tryPromise({
        try: operation,
        catch: (cause) =>
          new ComposerDraftStoreFailure({
            reason: cause instanceof ComposerDraftCapacityError ? "capacity" : "unavailable",
            cause,
          }),
      }),
    );
  }

  async #loadAll(): Promise<void> {
    await mkdir(this.#root, { recursive: true, mode: 0o700 });
    for (const directory of await readdir(this.#root, { withFileTypes: true })) {
      if (!directory.isDirectory()) continue;
      const directoryPath = join(this.#root, directory.name);
      const drafts: DraftMap = new Map();
      for (const file of await readdir(directoryPath)) {
        if (!file.endsWith(".json")) continue;
        const path = join(directoryPath, file);
        let decoded: ComposerDraftRecord | null = null;
        try {
          decoded = decodeFile(JSON.parse(await readFile(path, "utf8")));
        } catch {
          decoded = null;
        }
        if (!decoded) {
          await Effect.runPromise(setAsideDamagedFile(path));
          continue;
        }
        drafts.set(decoded.id, decoded);
      }
      if (drafts.size) this.#members.set(directory.name, drafts);
    }
  }

  #member(memberKey: string): DraftMap {
    const hash = this.#hash(memberKey);
    const existing = this.#members.get(hash);
    if (existing) return existing;
    const created: DraftMap = new Map();
    this.#members.set(hash, created);
    return created;
  }

  #changed(id: string): void {
    for (const listener of this.#listeners) listener(id);
  }

  async #save(memberKey: string, record: ComposerDraftRecord): Promise<void> {
    await Effect.runPromise(
      writeJsonFileAtomically(
        this.#path(memberKey, record.id),
        { version: 1, draft: record },
        {
          createDirectory: true,
        },
      ),
    );
  }

  #liveBytes(drafts: DraftMap): number {
    return [...drafts.values()].reduce(
      (total, draft) => (draft.deleted ? total : total + composerDraftTextBytes(draft.text)),
      0,
    );
  }

  async #upsert(memberKey: string, incoming: ComposerDraftRecord): Promise<ComposerDraftRecord> {
    const drafts = this.#member(memberKey);
    const byId = drafts.get(incoming.id);
    const byTarget = [...drafts.values()].find((draft) => sameTarget(draft, incoming) && draft.id !== incoming.id);
    let candidate = incoming;
    if (byTarget) {
      if (!draftWins(incoming, byTarget)) return byTarget;
      candidate = { ...incoming, id: byTarget.id };
      drafts.delete(byTarget.id);
      await rm(this.#path(memberKey, byTarget.id), { force: true });
    } else if (byId && !sameTarget(byId, incoming)) {
      candidate = { ...incoming, id: randomUUID() };
    } else if (byId && !draftWins(incoming, byId)) {
      return byId;
    }
    const live = [...drafts.values()].filter((draft) => !draft.deleted && draft.id !== candidate.id);
    if (!candidate.deleted && live.length >= COMPOSER_DRAFTS_LIMITS.drafts)
      throw new ComposerDraftCapacityError("Too many composer drafts.");
    if (this.#liveBytes(drafts) + composerDraftTextBytes(candidate.text) > COMPOSER_DRAFTS_LIMITS.memberBytes)
      throw new ComposerDraftCapacityError("Composer drafts are too large.");
    await this.#save(memberKey, candidate);
    drafts.set(candidate.id, candidate);
    this.#changed(candidate.id);
    return candidate;
  }

  #find(drafts: DraftMap, selector: { id: string } | { target: ComposerDraftTarget }): ComposerDraftRecord | null {
    if ("id" in selector) return drafts.get(selector.id) ?? null;
    return [...drafts.values()].find((draft) => !draft.deleted && sameTarget(draft, selector.target)) ?? null;
  }

  async #remove(memberKey: string, selector: { id: string } | { target: ComposerDraftTarget }): Promise<boolean> {
    const drafts = this.#member(memberKey);
    const found = this.#find(drafts, selector);
    if (!found || found.deleted) return false;
    const removed = tombstone(found);
    await this.#save(memberKey, removed);
    drafts.set(removed.id, removed);
    await this.#pruneTombstones(memberKey, drafts);
    this.#changed(removed.id);
    return true;
  }

  async #removeAll(memberKey: string): Promise<number> {
    const drafts = this.#member(memberKey);
    const live = [...drafts.values()].filter((draft) => !draft.deleted);
    for (const draft of live) {
      const removed = tombstone(draft);
      await this.#save(memberKey, removed);
      drafts.set(removed.id, removed);
      this.#changed(removed.id);
    }
    await this.#pruneTombstones(memberKey, drafts);
    return live.length;
  }

  async #pruneTombstones(memberKey: string, drafts: DraftMap): Promise<void> {
    const tombstones = [...drafts.values()]
      .filter((draft) => draft.deleted)
      .sort((left, right) => left.updatedAt - right.updatedAt);
    const excess = tombstones.slice(0, Math.max(0, tombstones.length - COMPOSER_DRAFTS_LIMITS.tombstones));
    for (const draft of excess) {
      drafts.delete(draft.id);
      await rm(this.#path(memberKey, draft.id), { force: true });
      this.#changed(draft.id);
    }
  }
}
