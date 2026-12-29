import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerDraft } from "../conversation-types";
import { createPendingSendStore } from "./pending-send-store";

const TARGET = { agentId: "agent-1", serverId: "local" } as const;

function draft(text: string): ComposerDraft {
  return { text, attachments: [], replyToMessageId: null };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  // Solid store updates and promise callbacks settle.
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("pending-send-store", () => {
  it("keeps an offline send visible as failed (never drops the bubble)", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("hello"), text: "hello", retrySafe: true }, async () => {
      throw new Error("offline");
    });

    await flush();
    const [send] = store.list(TARGET);
    expect(send?.text).toBe("hello");
    expect(send?.state).toBe("failed");
    expect(send?.error).toBe("offline");
    expect(store.list(TARGET)).toHaveLength(1);
  });

  it("keeps a mid-send network drop as failed and allows one retry", async () => {
    const deliver = vi.fn(async () => ({ messageId: "m-1" }));
    deliver.mockRejectedValueOnce(new Error("network dropped"));

    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("ship it"), text: "ship it", retrySafe: true }, deliver);
    await flush();

    expect(store.list(TARGET)[0]?.state).toBe("failed");
    expect(deliver).toHaveBeenCalledTimes(1);

    const id = store.list(TARGET)[0]?.clientMessageId;
    expect(id).toBeDefined();
    if (!id) return;
    store.retry(TARGET, id, deliver);
    await flush();

    expect(deliver).toHaveBeenCalledTimes(2);
    expect(store.list(TARGET)[0]?.state).toBe("sent");
    expect(store.list(TARGET)[0]?.messageId).toBe("m-1");
  });

  it("restores a pending send after reload as a visible unsent bubble (no silent loss)", async () => {
    const hang = deferred<{ messageId: string }>();
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("drafted"), text: "drafted", retrySafe: true }, async () => hang.promise);
    await flush();

    // simulate reload: new store instance reads persisted storage
    const restored = createPendingSendStore();
    const [send] = restored.list(TARGET);
    expect(send?.text).toBe("drafted");
    expect(send?.state).toBe("failed");
    expect(send?.unconfirmed).toBe(true); // was in-flight => ambiguous, no auto-resend
    expect(send?.retrySafe).toBe(false);
  });

  it("restores a never-sent waiting item as unconfirmed (no duplicate on reload)", async () => {
    // build a store, add a send that stays waiting behind a sending one
    const hang = deferred<{ messageId: string }>();
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("first"), text: "first", retrySafe: true }, async () => hang.promise);
    store.add(TARGET, { draft: draft("second"), text: "second", retrySafe: true }, async () => ({ messageId: "m2" }));
    await flush();

    const restored = createPendingSendStore();
    const sends = restored.list(TARGET);
    expect(sends).toHaveLength(2);
    const first = sends.find((s) => s.text === "first");
    const second = sends.find((s) => s.text === "second");
    // in-flight -> ambiguous, cannot auto-resend
    expect(first?.state).toBe("failed");
    expect(first?.unconfirmed).toBe(true);
    expect(first?.retrySafe).toBe(false);
    // never-sent waiting -> kept visible and retryable (never left client)
    expect(second?.state).toBe("failed");
    expect(second?.unconfirmed).toBe(false);
    expect(second?.retrySafe).toBe(true);
  });

  it("dedupes five rapid retries of the same text (one in-flight at a time)", async () => {
    let calls = 0;
    const deliver = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error("offline");
      return { messageId: "m-ok" };
    });
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("same"), text: "same", retrySafe: true }, deliver);
    await flush();
    expect(store.list(TARGET)[0]?.state).toBe("failed");
    expect(deliver).toHaveBeenCalledTimes(1);

    const id = store.list(TARGET)[0]?.clientMessageId;
    expect(id).toBeDefined();
    if (!id) return;
    // five rapid retry taps (synchronous) — only the first should take effect
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    await flush();

    // only one retry actually ran (others saw non-failed / in-flight state)
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(store.list(TARGET)).toHaveLength(1);
    expect(store.list(TARGET)[0]?.clientMessageId).toBe(id);
    expect(store.list(TARGET)[0]?.state).toBe("sent");
  });

  it("treats a null messageId result as a visible sent bubble (never silently drops)", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("chan"), text: "chan", retrySafe: false }, async () => {
      // Simulate channel send path returning no message id at runtime.
      const result: { messageId: string } = JSON.parse('{"messageId":null}');
      return result;
    });
    await flush();

    const [send] = store.list(TARGET);
    expect(send?.state).toBe("sent");
    expect(send?.unconfirmed).toBe(true);
    expect(send?.retrySafe).toBe(false);
    expect(send?.messageId).toBeNull();
    expect(store.list(TARGET)).toHaveLength(1);
  });

  it("marks an unconfirmed send as ambiguous (no retry) on network drop mid-send", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("x"), text: "x", retrySafe: true }, async () => ({ unconfirmed: true as const }));
    await flush();

    const [send] = store.list(TARGET);
    expect(send?.state).toBe("failed");
    expect(send?.unconfirmed).toBe(true);
    expect(send?.retrySafe).toBe(false);
  });
});
