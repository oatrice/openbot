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

    const restored = createPendingSendStore();
    const [send] = restored.list(TARGET);
    expect(send?.text).toBe("drafted");
    expect(send?.state).toBe("failed");
    expect(send?.unconfirmed).toBe(true);
    expect(send?.retrySafe).toBe(false);
  });

  it("restores a never-sent waiting item as unconfirmed (no duplicate on reload)", async () => {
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
    expect(first?.state).toBe("failed");
    expect(first?.unconfirmed).toBe(true);
    expect(first?.retrySafe).toBe(false);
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
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    store.retry(TARGET, id, deliver);
    await flush();

    expect(deliver).toHaveBeenCalledTimes(2);
    expect(store.list(TARGET)).toHaveLength(1);
    expect(store.list(TARGET)[0]?.clientMessageId).toBe(id);
    expect(store.list(TARGET)[0]?.state).toBe("sent");
  });

  it("treats a null messageId result as a visible sent bubble (never silently drops)", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("chan"), text: "chan", retrySafe: false }, async () => {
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

  it("reconciles a sent no-id row from chat history without making it retryable", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("chan"), text: "chan", retrySafe: false }, async () => {
      const result: { messageId: string } = JSON.parse('{"messageId":null}');
      return result;
    });
    await flush();

    const before = store.list(TARGET)[0];
    expect(before?.state).toBe("sent");
    expect(before?.unconfirmed).toBe(true);
    expect(before?.messageId).toBeNull();
    const id = before?.clientMessageId;
    expect(id).toBeDefined();
    if (!id) return;

    store.confirm(TARGET, id, "m-history-1");
    await flush();

    const [send] = store.list(TARGET);
    expect(send?.state).toBe("sent");
    expect(send?.unconfirmed).toBe(false);
    expect(send?.messageId).toBe("m-history-1");
    expect(send?.retrySafe).toBe(false);

    const deliver = vi.fn(async () => ({ messageId: "m-retry" }));
    store.retry(TARGET, id, deliver);
    await flush();
    expect(deliver).not.toHaveBeenCalled();
    expect(store.list(TARGET)[0]?.state).toBe("sent");
  });

  it("keeps a no-id row unconfirmed when history refresh cannot verify delivery", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("offline-no-id"), text: "offline-no-id", retrySafe: false }, async () => {
      const result: { messageId: string } = JSON.parse('{"messageId":null}');
      return result;
    });
    await flush();

    const id = store.list(TARGET)[0]?.clientMessageId;
    expect(id).toBeDefined();
    if (!id) return;

    const deliver = vi.fn(async () => ({ messageId: "m-retry" }));
    store.retry(TARGET, id, deliver);
    await flush();

    const [send] = store.list(TARGET);
    expect(deliver).not.toHaveBeenCalled();
    expect(send?.state).toBe("sent");
    expect(send?.unconfirmed).toBe(true);
    expect(send?.messageId).toBeNull();
    expect(send?.retrySafe).toBe(false);
  });

  it("reconciles a restored failed unconfirmed no-id row after reload when history proves delivery", async () => {
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("restored-no-id"), text: "restored-no-id", retrySafe: false }, async () => {
      const result: { messageId: string } = JSON.parse('{"messageId":null}');
      return result;
    });
    await flush();

    const restored = createPendingSendStore();
    const before = restored.list(TARGET)[0];
    expect(before?.state).toBe("failed");
    expect(before?.unconfirmed).toBe(true);
    expect(before?.messageId).toBeNull();
    expect(before?.retrySafe).toBe(false);

    const id = before?.clientMessageId;
    expect(id).toBeDefined();
    if (!id) return;

    restored.confirm(TARGET, id, "m-restored-1");
    await flush();

    const [send] = restored.list(TARGET);
    expect(send?.state).toBe("sent");
    expect(send?.unconfirmed).toBe(false);
    expect(send?.messageId).toBe("m-restored-1");
    expect(send?.retrySafe).toBe(false);

    const deliver = vi.fn(async () => ({ messageId: "m-retry" }));
    restored.retry(TARGET, id, deliver);
    await flush();
    expect(deliver).not.toHaveBeenCalled();
  });

  it("reconciles a no-id row after transport recovery without resending", async () => {
    const deliver = vi.fn(async () => {
      const result: { messageId: string } = JSON.parse('{"messageId":null}');
      return result;
    });
    const store = createPendingSendStore();
    store.add(TARGET, { draft: draft("reconnect"), text: "reconnect", retrySafe: false }, deliver);
    await flush();

    const id = store.list(TARGET)[0]?.clientMessageId;
    expect(id).toBeDefined();
    if (!id) return;
    expect(store.list(TARGET)[0]?.state).toBe("sent");
    expect(store.list(TARGET)[0]?.unconfirmed).toBe(true);

    store.confirm(TARGET, id, "m-reconnect-1");
    await flush();

    const [send] = store.list(TARGET);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(send?.state).toBe("sent");
    expect(send?.unconfirmed).toBe(false);
    expect(send?.messageId).toBe("m-reconnect-1");
    expect(send?.retrySafe).toBe(false);
  });
});
