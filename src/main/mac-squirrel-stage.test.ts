// @vitest-environment node

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { stageSquirrelUpdate } from "./mac-squirrel-stage";

type Listener = (...args: unknown[]) => void;

function nativeUpdater(): {
  updater: Parameters<typeof stageSquirrelUpdate>[0];
  emit: (event: string, ...args: unknown[]) => void;
} {
  const listeners = new Map<string, Listener>();
  return {
    updater: {
      checkForUpdates: () => undefined,
      once: (event: string, listener: Listener) => {
        listeners.set(event, listener);
      },
      removeListener: (event: string) => {
        listeners.delete(event);
      },
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: minimal native updater stub for the event contract
    } as unknown as Parameters<typeof stageSquirrelUpdate>[0],
    emit: (event, ...args) => listeners.get(event)?.(...args),
  };
}

describe("stageSquirrelUpdate", () => {
  it("rejects a native download that does not match the expected version", async () => {
    const native = nativeUpdater();
    const staged = Effect.runPromise(stageSquirrelUpdate(native.updater, "0.86.0-oat.1"));
    await Promise.resolve();
    native.emit("update-downloaded", {}, "", "OpenBot 0.86.1", new Date(), "https://example.test/OpenBot-0.86.1.zip");
    await expect(staged).rejects.toThrow("does not match 0.86.0-oat.1");
  });

  it("does not accept a longer version that starts with the expected one", async () => {
    const native = nativeUpdater();
    const staged = Effect.runPromise(stageSquirrelUpdate(native.updater, "0.86.0-oat.1"));
    await Promise.resolve();
    native.emit(
      "update-downloaded",
      {},
      "",
      "OpenBot 0.86.0-oat.10",
      new Date(),
      "https://example.test/OpenBot-0.86.0-oat.10.zip",
    );
    await expect(staged).rejects.toThrow("does not match 0.86.0-oat.1");
  });

  it("accepts the expected fork version", async () => {
    const native = nativeUpdater();
    const staged = Effect.runPromise(stageSquirrelUpdate(native.updater, "0.86.0-oat.1"));
    await Promise.resolve();
    native.emit(
      "update-downloaded",
      {},
      "",
      "OpenBot 0.86.0-oat.1",
      new Date(),
      "https://example.test/OpenBot-0.86.0-oat.1.zip",
    );
    await expect(staged).resolves.toBeUndefined();
  });

  it("keeps the native staging path unversioned when no expectation is passed", async () => {
    const native = nativeUpdater();
    const staged = Effect.runPromise(stageSquirrelUpdate(native.updater));
    await Promise.resolve();
    native.emit("update-downloaded", {}, "", "OpenBot 0.86.1", new Date(), "https://example.test/OpenBot-0.86.1.zip");
    await expect(staged).resolves.toBeUndefined();
  });
});
