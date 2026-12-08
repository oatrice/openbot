import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  createDeps,
  DisabledError,
  type FetchLike,
  type FetchResponse,
  type GatewayConfig,
  HourlyLimiter,
  parseInstance,
  parseLogs,
  RateLimitError,
  readConfig,
  runAction,
  snapshotName,
  statusForError,
  ValidationError,
  validateAction,
  validateLabel,
  validateLogLines,
} from "./server";

const config: GatewayConfig = {
  project: "openbot-prod-2026",
  zone: "asia-southeast1-b",
  instance: "openbot-vm",
  writeEnabled: true,
  rateLimits: { status: 3, logs: 3, snapshot: 2, stop: 1, start: 1, restart: 1 },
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
    expect(ACTIONS).toEqual(["status", "snapshot", "stop", "start", "restart", "logs"]);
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
