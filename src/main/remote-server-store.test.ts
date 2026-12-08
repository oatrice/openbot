// @vitest-environment node

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RemoteServerStore } from "./remote-server-store";

const cipher = {
  encrypt: (value: string) => Buffer.from(value, "utf8").reverse(),
  decrypt: (value: Buffer) => Buffer.from(value).reverse().toString("utf8"),
};

let directory: string;
let path: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "openbot-remote-servers-"));
  path = join(directory, "openbot-remote-servers-v1.json");
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("RemoteServerStore localRemoved", () => {
  it("starts false", async () => {
    const store = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(store.load());
    expect(store.localRemoved).toBe(false);
  });

  it("persists true and reloads it", async () => {
    const store = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(store.load());
    await Effect.runPromise(store.setLocalRemoved(true));

    const reloaded = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(reloaded.load());
    expect(reloaded.localRemoved).toBe(true);
  });

  it("round-trips false", async () => {
    const store = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(store.load());
    await Effect.runPromise(store.setLocalRemoved(true));
    await Effect.runPromise(store.setLocalRemoved(false));

    const reloaded = new RemoteServerStore({ path, cipher });
    await Effect.runPromise(reloaded.load());
    expect(reloaded.localRemoved).toBe(false);
  });
});
