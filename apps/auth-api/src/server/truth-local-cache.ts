import { Effect } from "effect";
import { sha256 } from "./crypto";

const CACHE_NAME = "truth-answers";
const CACHE_ORIGIN = "https://openbot.run";
const ENTRY_PATH = "/__openbot/truth-answer/v1/";
const DEFAULT_TTL_S = 30;
const MAX_TTL_S = 60;

export type TruthAnswerKey =
  | `session:${string}`
  | `user:${string}`
  | `host:${string}`
  | `credential:${string}`
  | `hostsession:${string}`
  | `ticketaccount:${string}`;

export interface TruthLocalCacheBindings {
  readonly TRUTH_LOCAL_CACHE?: string | undefined;
  readonly TRUTH_LOCAL_CACHE_TTL_S?: string | undefined;
}

interface StoredAnswer<T> {
  readonly value: T;
  readonly cachedAt: number;
  readonly cachedUntil: number;
}

interface StoredPurge {
  readonly purgedAt: number;
  readonly cachedUntil: number;
}

export interface TruthLocalCache {
  lookup<T>(key: TruthAnswerKey, now: number, purgedBy?: readonly TruthAnswerKey[]): Effect.Effect<T | null>;
  store<T>(key: TruthAnswerKey, value: T, cachedAt: number): Effect.Effect<void>;
  replace<T>(key: TruthAnswerKey, value: T, now: number): Effect.Effect<void>;
  purge(keys: readonly TruthAnswerKey[], now: number): Effect.Effect<void>;
}

function ttlSeconds(value: string | undefined): number {
  const parsed = Number.parseInt(value?.trim() ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_TTL_S) : DEFAULT_TTL_S;
}

const openCache = Effect.fn("TruthLocalCache.open")(function* () {
  if (typeof caches === "undefined") return null;
  return yield* Effect.tryPromise(() => caches.open(CACHE_NAME)).pipe(Effect.orElseSucceed(() => null));
});

const entryRequest = Effect.fn("TruthLocalCache.entryRequest")(function* (
  kind: "answer" | "purge",
  key: TruthAnswerKey,
) {
  const digest = yield* sha256(`openbot-truth-answer:v1:${kind}:${key}`);
  return new Request(`${CACHE_ORIGIN}${ENTRY_PATH}${kind}/${digest}`);
});

function cacheResponse(value: unknown, ttl: number): Response {
  return new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttl}` },
  });
}

function readStored<T>(kind: "answer" | "purge", key: TruthAnswerKey): Effect.Effect<T | null> {
  return Effect.gen(function* () {
    const cache = yield* openCache();
    if (!cache) return null;
    const request = yield* entryRequest(kind, key);
    const response = yield* Effect.tryPromise(() => cache.match(request));
    if (!response) return null;
    return yield* Effect.tryPromise(() => response.json<T>());
  }).pipe(Effect.orElseSucceed(() => null));
}

function writeStored(kind: "answer" | "purge", key: TruthAnswerKey, value: unknown, ttl: number): Effect.Effect<void> {
  return Effect.gen(function* () {
    const cache = yield* openCache();
    if (!cache) return;
    const request = yield* entryRequest(kind, key);
    yield* Effect.tryPromise(() => cache.put(request, cacheResponse(value, ttl)));
  }).pipe(Effect.orElseSucceed(() => undefined));
}

function deleteStored(key: TruthAnswerKey): Effect.Effect<void> {
  return Effect.gen(function* () {
    const cache = yield* openCache();
    if (!cache) return;
    const request = yield* entryRequest("answer", key);
    yield* Effect.tryPromise(() => cache.delete(request));
  }).pipe(Effect.orElseSucceed(() => undefined));
}

function purgedSince(purge: StoredPurge | null, cachedAt: number, now: number): boolean {
  return purge !== null && now < purge.cachedUntil && purge.purgedAt >= cachedAt;
}

export function truthLocalCache(bindings: TruthLocalCacheBindings): TruthLocalCache | null {
  if (bindings.TRUTH_LOCAL_CACHE?.trim() !== "on" || typeof caches === "undefined") return null;
  const ttl = ttlSeconds(bindings.TRUTH_LOCAL_CACHE_TTL_S);
  const ttlMs = ttl * 1000;
  return {
    lookup: <T>(key: TruthAnswerKey, now: number, purgedBy: readonly TruthAnswerKey[] = []) =>
      Effect.all(
        [
          readStored<StoredAnswer<T>>("answer", key),
          Effect.forEach([key, ...purgedBy], (purgeKey) => readStored<StoredPurge>("purge", purgeKey), {
            concurrency: "unbounded",
          }),
        ],
        { concurrency: "unbounded" },
      ).pipe(
        Effect.map(([entry, purges]) => {
          if (!entry || now >= entry.cachedUntil || now < entry.cachedAt) return null;
          return purges.some((purge) => purgedSince(purge, entry.cachedAt, now)) ? null : entry.value;
        }),
      ),
    store: <T>(key: TruthAnswerKey, value: T, cachedAt: number) =>
      writeStored("answer", key, { value, cachedAt, cachedUntil: cachedAt + ttlMs } satisfies StoredAnswer<T>, ttl),
    replace: <T>(key: TruthAnswerKey, value: T, now: number) =>
      Effect.all(
        [
          writeStored("purge", key, { purgedAt: now - 1, cachedUntil: now + ttlMs } satisfies StoredPurge, ttl),
          writeStored("answer", key, { value, cachedAt: now, cachedUntil: now + ttlMs } satisfies StoredAnswer<T>, ttl),
        ],
        { concurrency: "unbounded", discard: true },
      ),
    purge: (keys, now) =>
      Effect.forEach(
        keys,
        (key) =>
          Effect.all(
            [
              deleteStored(key),
              writeStored("purge", key, { purgedAt: now, cachedUntil: now + ttlMs } satisfies StoredPurge, ttl),
            ],
            { concurrency: "unbounded", discard: true },
          ),
        { concurrency: "unbounded", discard: true },
      ),
  };
}

type PurgedBy<Key extends string, T> = readonly Key[] | ((value: T) => readonly Key[]);

export interface LocalAnswerCache<Key extends string> {
  lookup<T>(key: Key, now: number, purgedBy?: PurgedBy<Key, T>): Effect.Effect<T | null>;
  store<T>(key: Key, value: T, cachedAt: number): Effect.Effect<void>;
  replace<T>(key: Key, value: T, now: number): Effect.Effect<void>;
  purge(keys: readonly Key[], now: number): Effect.Effect<void>;
}

export interface LocalAnswerCacheOptions {
  readonly mode: string | undefined;
  readonly ttl: string | undefined;
  readonly cacheName: string;
  readonly namespace: string;
  readonly purgeSettleS?: number;
}

export function localAnswerCache<Key extends string>(options: LocalAnswerCacheOptions): LocalAnswerCache<Key> | null {
  if (options.mode?.trim() !== "on" || typeof caches === "undefined") return null;
  const ttl = ttlSeconds(options.ttl);
  const ttlMs = ttl * 1000;
  const purgeMs = (options.purgeSettleS ?? ttl) * 1000;
  const open = Effect.fn("LocalAnswerCache.open")(function* () {
    return yield* Effect.tryPromise(() => caches.open(options.cacheName)).pipe(Effect.orElseSucceed(() => null));
  });
  const entryRequest = Effect.fn("LocalAnswerCache.entryRequest")(function* (kind: "answer" | "purge", key: Key) {
    const digest = yield* sha256(`openbot-local-answer:v1:${options.namespace}:${kind}:${key}`);
    return new Request(`${CACHE_ORIGIN}${ENTRY_PATH}${kind}/${digest}`);
  });
  const read = <T>(kind: "answer" | "purge", key: Key): Effect.Effect<T | null> =>
    Effect.gen(function* () {
      const cache = yield* open();
      if (!cache) return null;
      const request = yield* entryRequest(kind, key);
      const response = yield* Effect.tryPromise(() => cache.match(request));
      if (!response) return null;
      return yield* Effect.tryPromise(() => response.json<T>());
    }).pipe(Effect.orElseSucceed(() => null));
  const write = (kind: "answer" | "purge", key: Key, value: unknown, ttlSecondsValue: number): Effect.Effect<void> =>
    Effect.gen(function* () {
      const cache = yield* open();
      if (!cache) return;
      const request = yield* entryRequest(kind, key);
      yield* Effect.tryPromise(() => cache.put(request, cacheResponse(value, ttlSecondsValue)));
    }).pipe(Effect.orElseSucceed(() => undefined));
  const remove = (key: Key): Effect.Effect<void> =>
    Effect.gen(function* () {
      const cache = yield* open();
      if (!cache) return;
      const request = yield* entryRequest("answer", key);
      yield* Effect.tryPromise(() => cache.delete(request));
    }).pipe(Effect.orElseSucceed(() => undefined));
  return {
    lookup: <T>(key: Key, now: number, purgedBy: PurgedBy<Key, T> = []) =>
      typeof purgedBy === "function"
        ? read<StoredAnswer<T>>("answer", key).pipe(
            Effect.flatMap((entry) => {
              if (!entry || now >= entry.cachedUntil || now < entry.cachedAt) return Effect.succeed(null);
              return Effect.forEach(
                [key, ...purgedBy(entry.value)],
                (purgeKey) => read<StoredPurge>("purge", purgeKey),
                {
                  concurrency: "unbounded",
                },
              ).pipe(
                Effect.map((purges) =>
                  purges.some((purge) => purgedSince(purge, entry.cachedAt, now)) ? null : entry.value,
                ),
              );
            }),
          )
        : Effect.all(
            [
              read<StoredAnswer<T>>("answer", key),
              Effect.forEach([key, ...purgedBy], (purgeKey) => read<StoredPurge>("purge", purgeKey), {
                concurrency: "unbounded",
              }),
            ],
            { concurrency: "unbounded" },
          ).pipe(
            Effect.map(([entry, purges]) => {
              if (!entry || now >= entry.cachedUntil || now < entry.cachedAt) return null;
              return purges.some((purge) => purgedSince(purge, entry.cachedAt, now)) ? null : entry.value;
            }),
          ),
    store: <T>(key: Key, value: T, cachedAt: number) =>
      write("answer", key, { value, cachedAt, cachedUntil: cachedAt + ttlMs } satisfies StoredAnswer<T>, ttl),
    replace: <T>(key: Key, value: T, now: number) =>
      Effect.all(
        [
          write("purge", key, { purgedAt: now - 1, cachedUntil: now + ttlMs } satisfies StoredPurge, ttl),
          write("answer", key, { value, cachedAt: now, cachedUntil: now + ttlMs } satisfies StoredAnswer<T>, ttl),
        ],
        { concurrency: "unbounded", discard: true },
      ),
    purge: (keys, now) =>
      Effect.forEach(
        keys,
        (key) =>
          Effect.all(
            [
              remove(key),
              write("purge", key, { purgedAt: now, cachedUntil: now + purgeMs } satisfies StoredPurge, ttl),
            ],
            { concurrency: "unbounded", discard: true },
          ),
        { concurrency: "unbounded", discard: true },
      ),
  };
}
