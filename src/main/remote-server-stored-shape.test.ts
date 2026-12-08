// @vitest-environment node

import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { describe, expect, it } from "vitest";
import {
  emptyStoredRemoteServers,
  readStoredRemoteServers,
  serializeStoredRemoteServers,
} from "./remote-server-stored-shape";

function stored(value: DynamicRecord) {
  return { version: 3, activeServerId: "local", servers: [], ...value };
}

describe("stored remote servers localRemoved", () => {
  it("defaults to false for a stored file without the field", () => {
    expect(readStoredRemoteServers(stored({}))?.localRemoved).toBe(false);
  });

  it("reads a boolean true", () => {
    expect(readStoredRemoteServers(stored({ localRemoved: true }))?.localRemoved).toBe(true);
  });

  it("ignores a value that is not a boolean", () => {
    expect(readStoredRemoteServers(stored({ localRemoved: "true" }))?.localRemoved).toBe(false);
    expect(readStoredRemoteServers(stored({ localRemoved: 1 }))?.localRemoved).toBe(false);
  });

  it("keeps the field through the serializer", () => {
    const state = { ...emptyStoredRemoteServers(), localRemoved: true };
    const written = serializeStoredRemoteServers(state);
    expect(written.localRemoved).toBe(true);
    expect(readStoredRemoteServers(written)?.localRemoved).toBe(true);
  });

  it("writes false by default", () => {
    expect(serializeStoredRemoteServers(emptyStoredRemoteServers()).localRemoved).toBe(false);
  });
});
