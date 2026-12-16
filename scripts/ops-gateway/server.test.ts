import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  COMMAND_KEY,
  commandId,
  createDeps,
  DisabledError,
  type FetchLike,
  type FetchResponse,
  type GatewayConfig,
  HourlyLimiter,
  parseInstance,
  parseLogs,
  parseMetadata,
  RateLimitError,
  readConfig,
  runAction,
  snapshotName,
  statusForError,
  ValidationError,
  validateAction,
  validateLabel,
  validateLogLines,
  withCommand,
} from "./server";

const config: GatewayConfig = {
  project: "openbot-prod-2026",
  zone: "asia-southeast1-b",
  instance: "openbot-vm",
  instances: ["openbot-vm", "openbot-build-oat3"],
  writeEnabled: true,
  rateLimits: { status: 3, logs: 3, snapshot: 2, stop: 1, start: 1, restart: 1, diag: 3, prune: 2 },
  maxLogLines: 500,
  operationTimeoutMs: 1_000,
  pollIntervalMs: 1,
};

function response(body: unknown, status = 200): FetchResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

/** Reads the command id out of a setMetadata body without unsafe assertions. */
function sentCommandId(body: string): string {
  const parsed = JSON.parse(body);
  if (typeof parsed !== "object" || parsed === null || !("items" in parsed) || !Array.isArray(parsed.items)) return "";
  for (const item of parsed.items) {
    if (typeof item !== "object" || item === null || !("key" in item) || item.key !== COMMAND_KEY) continue;
    if (!("value" in item) || typeof item.value !== "string") return "";
    const command = JSON.parse(item.value);
    if (typeof command === "object" && command !== null && "id" in command && typeof command.id === "string") {
      return command.id;
    }
  }
  return "";
}

const instancePayload = {
  status: "RUNNING",
  machineType: "zones/asia-southeast1-b/machineTypes/e2-standard-4",
  zone: "projects/p/zones/asia-southeast1-b",
  lastStartTimestamp: "2026-12-07T01:00:00.000-08:00",
  disks: [
    {
      deviceName: "persistent-disk-0",
      source: "https://www.googleapis.com/compute/v1/projects/p/zones/asia-southeast1-b/disks/openbot-data",
    },
  ],
};

describe("action allowlist", () => {
  it("has no destructive action", () => {
    expect(ACTIONS).not.toContain("delete");
    expect(ACTIONS).toEqual(["status", "snapshot", "stop", "start", "restart", "logs", "diag", "prune"]);
  });

  it("rejects anything outside the list", () => {
    expect(() => validateAction("delete")).toThrow(ValidationError);
    expect(() => validateAction("reset")).toThrow(ValidationError);
    expect(() => validateAction(42)).toThrow(ValidationError);
  });
});

describe("input validation", () => {
  it("defaults the snapshot label", () => {
    expect(validateLabel(undefined)).toBe("manual");
    expect(validateLabel("pre-deploy")).toBe("pre-deploy");
  });

  it("rejects a label that would break a resource name", () => {
    expect(() => validateLabel("Pre Deploy")).toThrow(ValidationError);
    expect(() => validateLabel("../x")).toThrow(ValidationError);
    expect(() => validateLabel("a".repeat(41))).toThrow(ValidationError);
  });

  it("bounds log lines", () => {
    expect(validateLogLines(undefined, 500)).toBe(100);
    expect(validateLogLines(10, 500)).toBe(10);
    expect(() => validateLogLines(0, 500)).toThrow(ValidationError);
    expect(() => validateLogLines(501, 500)).toThrow(ValidationError);
    expect(() => validateLogLines(1.5, 500)).toThrow(ValidationError);
  });
});

describe("hourly limiter", () => {
  it("allows up to the limit then refuses", () => {
    const clock = 0;
    const limiter = new HourlyLimiter({ snapshot: 2 }, () => clock);
    limiter.take("snapshot");
    limiter.take("snapshot");
    expect(() => limiter.take("snapshot")).toThrow(RateLimitError);
    expect(limiter.used("snapshot")).toBe(2);
  });

  it("resets on the next hour", () => {
    let clock = 0;
    const limiter = new HourlyLimiter({ snapshot: 1 }, () => clock);
    limiter.take("snapshot");
    expect(() => limiter.take("snapshot")).toThrow(RateLimitError);
    clock = 3_600_000;
    limiter.take("snapshot");
    expect(limiter.used("snapshot")).toBe(1);
  });

  it("treats an unlisted action as zero", () => {
    const limiter = new HourlyLimiter({}, () => 0);
    expect(() => limiter.take("restart")).toThrow(RateLimitError);
  });
});

describe("snapshot naming", () => {
  it("is a valid resource name", () => {
    const name = snapshotName("pre-deploy", Date.UTC(2026, 11, 7, 9, 30, 0));
    expect(name).toBe("ops-pre-deploy-20261207t093000");
    expect(name.length).toBeLessThanOrEqual(63);
  });
});

describe("parsing upstream payloads", () => {
  it("reads instance status and boot disk", () => {
    const parsed = parseInstance(instancePayload);
    expect(parsed.status).toBe("RUNNING");
    expect(parsed.machineType).toBe("e2-standard-4");
    expect(parsed.bootDisk).toBe("openbot-data");
    expect(parsed.lastStart).toBe("2026-12-07T01:00:00.000-08:00");
  });

  it("falls back to the device name when the disk source is missing", () => {
    const parsed = parseInstance({ disks: [{ deviceName: "openbot-vm" }] });
    expect(parsed.bootDisk).toBe("openbot-vm");
  });

  it("survives an unexpected payload", () => {
    expect(() => parseInstance(null)).toThrow();
    const parsed = parseInstance({});
    expect(parsed.status).toBe("UNKNOWN");
    expect(parsed.bootDisk).toBe("");
  });

  it("maps log entries and caps the count", () => {
    const entries = parseLogs(
      {
        entries: [
          { timestamp: "t1", severity: "INFO", textPayload: "a" },
          { timestamp: "t2", textPayload: "b" },
        ],
      },
      1,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual({ at: "t1", severity: "INFO", text: "a" });
  });

  it("reads jsonPayload.message when textPayload is absent", () => {
    const entries = parseLogs(
      {
        entries: [
          { timestamp: "t1", severity: "INFO", jsonPayload: { message: "OPS_RESULT id=x done" } },
          { timestamp: "t2", jsonPayload: { message: 42 } },
          { timestamp: "t3", textPayload: "plain" },
        ],
      },
      10,
    );
    expect(entries[0]).toEqual({ at: "t1", severity: "INFO", text: "OPS_RESULT id=x done" });
    expect(entries.map((entry) => entry.text)).toEqual(["OPS_RESULT id=x done", "", "plain"]);
  });
});

describe("runAction", () => {
  it("does nothing destructive when writes are disabled", async () => {
    const calls: string[] = [];
    const fakeFetch: FetchLike = async () => {
      calls.push("fetch");
      return response(instancePayload);
    };
    const deps = createDeps({ ...config, writeEnabled: false }, fakeFetch);
    await expect(runAction(deps, "restart", {})).rejects.toThrow(DisabledError);
    expect(calls).toHaveLength(0);
  });

  it("returns status without calling metadata for a write", async () => {
    const seen: string[] = [];
    const fakeFetch: FetchLike = async (url) => {
      seen.push(url);
      if (url.includes("metadata")) return response({ access_token: "tok" });
      return response(instancePayload);
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "status", {});
    expect(result.action).toBe("status");
    expect(seen.some((url) => url.includes("compute/v1"))).toBe(true);
  });

  it("snapshots the boot disk with the given label", async () => {
    const bodies: string[] = [];
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata")) return response({ access_token: "tok" });
      if (init?.method === "POST") {
        bodies.push(String(init.body));
        return response({ name: "operation-1" });
      }
      return response(instancePayload);
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "snapshot", { label: "pre-deploy" });
    expect(String(result.snapshot)).toMatch(/^ops-pre-deploy-\d{8}t\d{6}$/);
    expect(bodies[0]).toContain('"label":"pre-deploy"');
  });

  it("restart waits for TERMINATED then RUNNING", async () => {
    const statuses = ["RUNNING", "RUNNING", "TERMINATED", "RUNNING"];
    let index = 0;
    const fakeFetch: FetchLike = async (url) => {
      if (url.includes("metadata")) return response({ access_token: "tok" });
      if (url.endsWith("/stop") || url.endsWith("/start")) return response({ name: "op" });
      const status = statuses[Math.min(index, statuses.length - 1)];
      index += 1;
      return response({ ...instancePayload, status });
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "restart", {});
    expect(result.status).toBe("RUNNING");
  });

  it("targets the default instance without an instance field", async () => {
    const seen: string[] = [];
    const fakeFetch: FetchLike = async (url) => {
      seen.push(url);
      if (url.includes("metadata")) return response({ access_token: "tok" });
      return response(instancePayload);
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "status", {});
    expect(result.target).toBe("openbot-vm");
    expect(seen.some((url) => url.includes("/instances/openbot-vm"))).toBe(true);
  });

  it("targets an allowlisted instance and rejects others", async () => {
    const seen: string[] = [];
    const fakeFetch: FetchLike = async (url) => {
      seen.push(url);
      if (url.includes("metadata")) return response({ access_token: "tok" });
      return response(instancePayload);
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "status", { instance: "openbot-build-oat3" });
    expect(result.target).toBe("openbot-build-oat3");
    expect(seen.some((url) => url.includes("/instances/openbot-build-oat3"))).toBe(true);
    await expect(runAction(deps, "status", { instance: "other-vm" })).rejects.toThrow(ValidationError);
    await expect(runAction(deps, "status", { instance: 7 })).rejects.toThrow(ValidationError);
  });

  it("enforces the rate limit before touching the API", async () => {
    let computeCalls = 0;
    const fakeFetch: FetchLike = async (url) => {
      if (url.includes("metadata")) return response({ access_token: "tok" });
      computeCalls += 1;
      return response(instancePayload);
    };
    const deps = createDeps(config, fakeFetch);
    await runAction(deps, "stop", {});
    await expect(runAction(deps, "stop", {})).rejects.toThrow(RateLimitError);
    expect(computeCalls).toBe(1);
  });
});

describe("guest commands (diag / prune)", () => {
  const instanceWithMetadata = {
    ...instancePayload,
    id: "1234567890",
    metadata: {
      fingerprint: "fp-1",
      items: [
        { key: "startup-script", value: "keep-me" },
        { key: COMMAND_KEY, value: '{"id":"old","action":"diag"}' },
      ],
    },
  };

  it("names commands with a narrow alphabet", () => {
    expect(commandId("diag", 0)).toBe("diag-0");
    expect(commandId("prune", 1766000000000)).toMatch(/^prune-[a-z0-9]+$/);
  });

  it("replaces only the command slot", () => {
    const items = withCommand(
      [
        { key: "startup-script", value: "keep-me" },
        { key: COMMAND_KEY, value: "stale" },
      ],
      { id: "diag-1", action: "diag" },
    );
    expect(items).toEqual([
      { key: "startup-script", value: "keep-me" },
      { key: COMMAND_KEY, value: '{"id":"diag-1","action":"diag"}' },
    ]);
    expect(withCommand(items, null)).toEqual([{ key: "startup-script", value: "keep-me" }]);
  });

  it("reads the metadata fingerprint and items", () => {
    expect(parseMetadata(instanceWithMetadata.metadata)).toEqual({
      fingerprint: "fp-1",
      items: [
        { key: "startup-script", value: "keep-me" },
        { key: COMMAND_KEY, value: '{"id":"old","action":"diag"}' },
      ],
    });
    expect(parseMetadata(undefined)).toEqual({ fingerprint: "", items: [] });
  });

  it("refuses commands when writes are disabled", async () => {
    const calls: string[] = [];
    const fakeFetch: FetchLike = async () => {
      calls.push("fetch");
      return response(instancePayload);
    };
    const deps = createDeps({ ...config, writeEnabled: false }, fakeFetch);
    await expect(runAction(deps, "diag", {})).rejects.toThrow(DisabledError);
    await expect(runAction(deps, "prune", {})).rejects.toThrow(DisabledError);
    expect(calls).toHaveLength(0);
  });

  it("hands a fixed command to the guest runner and returns its output", async () => {
    let sentId = "";
    let cleared = false;
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        else cleared = true;
        return response({ name: "operation-1" });
      }
      if (url.includes("entries:list")) {
        return response({
          entries: [
            { timestamp: "t2", textPayload: `OPS_RESULT id=${sentId} done` },
            { timestamp: "t1", textPayload: `[${sentId}] Filesystem      Size` },
          ],
        });
      }
      if (sentId) {
        return response({
          ...instanceWithMetadata,
          metadata: { fingerprint: "fp-2", items: [{ key: COMMAND_KEY, value: `{"id":"${sentId}","action":"diag"}` }] },
        });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "diag", {});
    expect(sentId).toMatch(/^diag-/);
    expect(result.id).toBe(sentId);
    expect(result.output).toEqual([`[${sentId}] Filesystem      Size`, `OPS_RESULT id=${sentId} done`]);
    expect(cleared).toBe(true);
  });

  it("does not finish on a line that merely contains 'done'", async () => {
    let sentId = "";
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        return response({ name: "operation-1" });
      }
      if (url.includes("entries:list")) {
        // A container named "job-done" is not the guest runner's final line.
        return response({ entries: [{ textPayload: `[${sentId}] job-done   Up 2 hours` }] });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps({ ...config, operationTimeoutMs: 5 }, fakeFetch);
    await expect(runAction(deps, "diag", {})).rejects.toThrow(/timeout/);
  });

  it("does not clear a newer command left by another run", async () => {
    let sentId = "";
    let setMetadataCalls = 0;
    let clears = 0;
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        setMetadataCalls += 1;
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        else clears += 1;
        return response({ name: "operation-1" });
      }
      if (url.includes("entries:list")) {
        return response({ entries: [{ textPayload: `OPS_RESULT id=${sentId} done` }] });
      }
      if (sentId) {
        return response({
          ...instanceWithMetadata,
          metadata: {
            fingerprint: "fp-2",
            items: [{ key: COMMAND_KEY, value: '{"id":"diag-newer","action":"diag"}' }],
          },
        });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps(config, fakeFetch);
    await runAction(deps, "diag", {});
    expect(setMetadataCalls).toBe(1);
    expect(clears).toBe(0);
  });

  it("times out and clears the command", async () => {
    let sentId = "";
    let setMetadataCalls = 0;
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        setMetadataCalls += 1;
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        return response({ name: "operation-1" });
      }
      if (url.includes("entries:list")) return response({ entries: [] });
      if (sentId) {
        return response({
          ...instanceWithMetadata,
          metadata: {
            fingerprint: "fp-2",
            items: [{ key: COMMAND_KEY, value: `{"id":"${sentId}","action":"prune"}` }],
          },
        });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps({ ...config, operationTimeoutMs: 5 }, fakeFetch);
    await expect(runAction(deps, "prune", {})).rejects.toThrow(/timeout/);
    expect(setMetadataCalls).toBe(2);
  });

  it("keeps prune under its own rate limit", async () => {
    let sentId = "";
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        return response({ name: "operation-1" });
      }
      if (url.includes("entries:list")) return response({ entries: [{ textPayload: `OPS_RESULT id=${sentId} done` }] });
      return response(instanceWithMetadata);
    };
    const deps = createDeps({ ...config, operationTimeoutMs: 5 }, fakeFetch);
    await runAction(deps, "prune", {});
    await runAction(deps, "prune", {});
    await expect(runAction(deps, "prune", {})).rejects.toThrow(RateLimitError);
  });
});

describe("config and error mapping", () => {
  it("keeps writes off unless explicitly enabled", () => {
    const read = readConfig({ OPS_PROJECT: "p", OPS_ZONE: "z", OPS_INSTANCE: "i" });
    expect(read.writeEnabled).toBe(false);
    expect(read.rateLimits.snapshot).toBe(4);
  });

  it("maps errors to status codes", () => {
    expect(statusForError(new ValidationError("x"))).toBe(400);
    expect(statusForError(new DisabledError("x"))).toBe(403);
    expect(statusForError(new RateLimitError("x"))).toBe(429);
    expect(statusForError(new Error("x"))).toBe(502);
  });
});
