import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  ApprovalLedger,
  assertInstanceAction,
  auditLine,
  COMMAND_KEY,
  ConflictError,
  commandId,
  createDeps,
  DisabledError,
  type FetchLike,
  type FetchResponse,
  type GatewayConfig,
  HourlyLimiter,
  parseInstance,
  parseInstanceActions,
  parseLogs,
  parseMetadata,
  RateLimitError,
  readConfig,
  runAction,
  snapshotName,
  statusForError,
  UpstreamError,
  ValidationError,
  validateAction,
  validateAttribution,
  validateLabel,
  validateLogLines,
  validateReleaseId,
  validateService,
  validateSha256,
  validateVersionPin,
  withCommand,
} from "./server";

const config: GatewayConfig = {
  project: "openbot-prod-2026",
  zone: "asia-southeast1-b",
  instance: "openbot-vm",
  instances: ["openbot-vm", "openbot-build-oat3"],
  services: ["openbot", "cloudflared"],
  instanceActions: {
    "openbot-vm": [
      "status",
      "snapshot",
      "stop",
      "start",
      "restart",
      "logs",
      "diag",
      "prune",
      "service-logs",
      "service-restart",
    ],
    "openbot-build-oat3": ["status", "snapshot", "stop", "start", "restart", "logs", "diag", "prune"],
  },
  writeEnabled: true,
  rateLimits: {
    status: 3,
    logs: 3,
    snapshot: 2,
    stop: 1,
    start: 1,
    restart: 1,
    diag: 3,
    prune: 2,
    "service-logs": 2,
    "service-restart": 2,
    "service-restart-approval": 3,
    "update-openbot-app-asar": 2,
    "update-openbot-app-asar-approval": 3,
  },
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

describe("action allowlist", () => {
  it("has no destructive action", () => {
    expect(ACTIONS).not.toContain("delete");
    expect(ACTIONS).not.toContain("shell");
    expect(ACTIONS).toEqual([
      "status",
      "snapshot",
      "stop",
      "start",
      "restart",
      "logs",
      "diag",
      "prune",
      "service-logs",
      "service-restart",
      "update-openbot-app-asar",
    ]);
  });

  it("rejects anything outside the list", () => {
    expect(() => validateAction("delete")).toThrow(ValidationError);
    expect(() => validateAction("reset")).toThrow(ValidationError);
    expect(() => validateAction("shell")).toThrow(ValidationError);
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
  it("names commands with a narrow alphabet", () => {
    expect(commandId("diag", 0)).toMatch(/^diag-0-[a-z0-9]+$/);
    expect(commandId("diag", 0)).not.toBe(commandId("diag", 0));
    expect(commandId("prune", 1766000000000)).toMatch(/^prune-[a-z0-9]+-[a-z0-9]+$/);
  });

  it("replaces only the command slot", () => {
    const items = withCommand(
      [
        { key: "startup-script", value: "keep-me" },
        { key: COMMAND_KEY, value: "stale" },
      ],
      { id: "diag-1", action: "diag", target: "-" },
    );
    expect(items).toEqual([
      { key: "startup-script", value: "keep-me" },
      { key: COMMAND_KEY, value: '{"id":"diag-1","action":"diag","target":"-"}' },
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

  it("finishes when Cloud Logging carries a syslog prefix", async () => {
    let sentId = "";
    const syslog = "2026-12-20T00:54:08.447681+00:00 openbot-vm openbot-ops-agent[3878743]: ";
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        return response({ name: "operation-1" });
      }
      if (url.includes("entries:list")) {
        return response({
          entries: [
            { timestamp: "t2", jsonPayload: { message: `${syslog}OPS_RESULT id=${sentId} done` } },
            { timestamp: "t1", jsonPayload: { message: `${syslog}[${sentId}] Filesystem      Size` } },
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
    expect(result.output).toEqual([
      `${syslog}[${sentId}] Filesystem      Size`,
      `${syslog}OPS_RESULT id=${sentId} done`,
    ]);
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
        // A container named "job-done" is not the guest runner's final line,
        // with or without a syslog prefix.
        const syslog = "2026-12-20T00:54:08.447681+00:00 openbot-vm openbot-ops-agent[3878743]: ";
        return response({
          entries: [
            { textPayload: `[${sentId}] job-done   Up 2 hours` },
            { jsonPayload: { message: `${syslog}[${sentId}] job-done   Up 2 hours` } },
          ],
        });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps({ ...config, operationTimeoutMs: 5 }, fakeFetch);
    await expect(runAction(deps, "diag", {})).rejects.toThrow(/timeout/);
  });

  it("reports a setMetadata async operation error immediately without polling logs", async () => {
    let polledLogs = false;
    const opUrl = `https://compute.googleapis.com/compute/v1/projects/${config.project}/zones/${config.zone}/operations/op-err-1`;
    const fakeFetch: FetchLike = async (url) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        return response({ name: "op-err-1", status: "RUNNING", selfLink: opUrl });
      }
      if (url === opUrl) {
        return response({
          name: "op-err-1",
          status: "DONE",
          error: {
            errors: [{ code: "SERVICE_ACCOUNT_ACCESS_DENIED", message: "The caller does not have permission" }],
          },
        });
      }
      if (url.includes("entries:list")) {
        polledLogs = true;
        return response({ entries: [] });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps({ ...config, pollIntervalMs: 1 }, fakeFetch);
    await expect(runAction(deps, "diag", {})).rejects.toThrow(/SERVICE_ACCOUNT_ACCESS_DENIED/);
    expect(polledLogs).toBe(false);
  });

  it("reports an immediate error returned directly on the setMetadata operation", async () => {
    let polledLogs = false;
    const fakeFetch: FetchLike = async (url) => {
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        return response({
          name: "op-err-2",
          status: "DONE",
          error: { errors: [{ code: "PERMISSION_DENIED", message: "denied" }] },
        });
      }
      if (url.includes("entries:list")) {
        polledLogs = true;
        return response({ entries: [] });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps(config, fakeFetch);
    await expect(runAction(deps, "diag", {})).rejects.toThrow(/PERMISSION_DENIED/);
    expect(polledLogs).toBe(false);
  });

  it("does not follow an untrusted setMetadata operation selfLink outside the project zone", async () => {
    let sentId = "";
    let touchedEvil = false;
    const fakeFetch: FetchLike = async (url, init) => {
      if (url.includes("evil.example")) {
        touchedEvil = true;
        return response({ status: "DONE" });
      }
      if (url.includes("metadata.google")) return response({ access_token: "tok" });
      if (url.endsWith("/setMetadata")) {
        const sent = sentCommandId(String(init?.body));
        if (sent) sentId = sent;
        return response({ status: "RUNNING", selfLink: "https://evil.example/op" });
      }
      if (url.includes("entries:list")) {
        return response({ entries: [{ textPayload: `OPS_RESULT id=${sentId} done` }] });
      }
      return response(instanceWithMetadata);
    };
    const deps = createDeps(config, fakeFetch);
    const result = await runAction(deps, "diag", {});
    expect(result.id).toBe(sentId);
    expect(touchedEvil).toBe(false);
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

function sentCommand(body: string): { id?: string; action?: string; target?: string } {
  const parsed = JSON.parse(body);
  if (typeof parsed !== "object" || parsed === null || !("items" in parsed) || !Array.isArray(parsed.items)) return {};
  for (const item of parsed.items) {
    if (typeof item !== "object" || item === null || !("key" in item) || item.key !== COMMAND_KEY) continue;
    if (!("value" in item) || typeof item.value !== "string") return {};
    const command = JSON.parse(item.value);
    if (typeof command !== "object" || command === null) return {};
    return {
      id: "id" in command && typeof command.id === "string" ? command.id : undefined,
      action: "action" in command && typeof command.action === "string" ? command.action : undefined,
      target: "target" in command && typeof command.target === "string" ? command.target : undefined,
    };
  }
  return {};
}

interface GuestState {
  sent: { id?: string; action?: string; target?: string } | null;
  clears: number;
}

function guestFetch(
  state: GuestState,
  options: {
    setMetadataStatus?: number;
    restartFailed?: boolean;
    omitRestartStatus?: boolean;
    syslogPrefix?: string;
  } = {},
): FetchLike {
  return async (url, init) => {
    if (url.includes("metadata.google")) return response({ access_token: "tok" });
    if (url.endsWith("/setMetadata")) {
      if (options.setMetadataStatus) return response({ error: "conflict" }, options.setMetadataStatus);
      const command = sentCommand(String(init?.body));
      if (command.id) state.sent = command;
      else state.clears += 1;
      return response({ name: "operation-1" });
    }
    if (url.includes("entries:list")) {
      if (!state.sent) return response({ entries: [] });
      const { id, action, target } = state.sent;
      const lines = [
        `[other] noise from a different command`,
        `OPS_RESULT id=other done`,
        `[${id}] output`,
        `OPS_RESULT id=${id} action=${action} start`,
      ];
      if (action === "restart") {
        const failed = options.omitRestartStatus ? "" : ` failed=${options.restartFailed ? 1 : 0}`;
        lines.push(`OPS_RESULT id=${id} restart service=${target} before=running after=running${failed}`);
      }
      lines.push(`OPS_RESULT id=${id} done`);
      const prefix = options.syslogPrefix ?? "";
      return response({
        entries: lines.map((text) => ({ jsonPayload: { message: `${prefix}${text}` } })),
      });
    }
    if (state.sent) {
      return response({
        ...instanceWithMetadata,
        metadata: {
          fingerprint: "fp-2",
          items: [{ key: COMMAND_KEY, value: JSON.stringify(state.sent) }],
        },
      });
    }
    return response(instanceWithMetadata);
  };
}

describe("per-instance allowlist and service registry", () => {
  it("parses explicit instance actions and fills unlisted instances", () => {
    const parsed = parseInstanceActions(
      "openbot-vm=status,diag,service-restart;openbot-build-oat3=status",
      ["openbot-vm", "openbot-build-oat3", "other"],
      "openbot-vm",
    );
    expect(parsed["openbot-vm"]).toEqual(["status", "diag", "service-restart"]);
    expect(parsed["openbot-build-oat3"]).toEqual(["status"]);
    expect(parsed["other"]).toEqual([]);
  });

  it("rejects an unknown action or instance at startup", () => {
    expect(() => parseInstanceActions("openbot-vm=delete", ["openbot-vm"], "openbot-vm")).toThrow();
    expect(() => parseInstanceActions("nope=status", ["openbot-vm"], "openbot-vm")).toThrow();
    expect(() => parseInstanceActions("openbot-vm=status,", ["openbot-vm"], "openbot-vm")).not.toThrow();
  });

  it("keeps the legacy actions by default and adds service actions to the default instance", () => {
    const read = readConfig({ OPS_PROJECT: "p", OPS_ZONE: "z", OPS_INSTANCE: "openbot-vm" });
    expect(read.services).toEqual(["openbot", "cloudflared"]);
    expect(read.instanceActions["openbot-vm"]).toContain("service-restart");
    expect(read.instanceActions["openbot-vm"]).toContain("diag");
  });

  it("rejects an action that is not allowed on that instance", () => {
    expect(() => assertInstanceAction(config, "openbot-build-oat3", "service-restart")).toThrow(ValidationError);
    expect(() => assertInstanceAction(config, "openbot-vm", "service-restart")).not.toThrow();
  });

  it("validates service names against the fixed list", () => {
    expect(validateService("openbot", config)).toBe("openbot");
    expect(() => validateService("sshd", config)).toThrow(ValidationError);
    expect(() => validateService("openbot; rm -rf /", config)).toThrow(ValidationError);
    expect(() => validateService(undefined, config)).toThrow(ValidationError);
  });

  it("validates attribution fields", () => {
    expect(validateAttribution("reason", " disk full #21 ")).toBe("disk full #21");
    expect(() => validateAttribution("reason", "")).toThrow(ValidationError);
    expect(() => validateAttribution("reason", "a".repeat(81))).toThrow(ValidationError);
    expect(() => validateAttribution("reason", "ok\nrm -rf /")).toThrow(ValidationError);
  });
});

describe("approval ledger", () => {
  const request = { action: "service-restart" as const, target: "openbot-vm", service: "openbot" };

  it("issues a single-use id and refuses reuse", () => {
    const ledger = new ApprovalLedger(
      () => 0,
      1_000,
      () => "approval-1",
    );
    const { approvalId, expiresAt } = ledger.issue(request);
    expect(approvalId).toBe("approval-1");
    expect(expiresAt).toBe(1_000);
    ledger.consume(approvalId, request);
    expect(() => ledger.consume(approvalId, request)).toThrow(ValidationError);
  });

  it("expires an unused id", () => {
    let clock = 0;
    const ledger = new ApprovalLedger(
      () => clock,
      1_000,
      () => "approval-1",
    );
    const { approvalId } = ledger.issue(request);
    clock = 2_000;
    expect(() => ledger.consume(approvalId, request)).toThrow(/expired/);
  });

  it("binds the id to action, target and service", () => {
    const ledger = new ApprovalLedger(
      () => 0,
      1_000,
      () => "approval-1",
    );
    const { approvalId } = ledger.issue(request);
    expect(() => ledger.consume(approvalId, { ...request, service: "cloudflared" })).toThrow(/does not match/);
  });

  it("binds the id to the attribution", () => {
    const ledger = new ApprovalLedger(
      () => 0,
      1_000,
      () => "approval-1",
    );
    const attributed = { ...request, actor: "oat", reason: "stuck", ref: "#21" };
    const { approvalId } = ledger.issue(attributed);
    expect(() => ledger.consume(approvalId, { ...attributed, actor: "other" })).toThrow(/does not match/);
  });
});

describe("allowlisted in-VM service actions", () => {
  it("refuses service actions when writes are disabled", async () => {
    const calls: string[] = [];
    const fakeFetch: FetchLike = async () => {
      calls.push("fetch");
      return response({});
    };
    const deps = createDeps({ ...config, writeEnabled: false }, fakeFetch);
    await expect(runAction(deps, "service-logs", { service: "openbot" })).rejects.toThrow(DisabledError);
    await expect(
      runAction(deps, "service-restart", { service: "openbot", actor: "a", reason: "r", ref: "#1" }),
    ).rejects.toThrow(DisabledError);
    expect(calls).toHaveLength(0);
  });

  it("sends a canonical logs command for an allowlisted service", async () => {
    const state: GuestState = { sent: null, clears: 0 };
    const deps = createDeps(config, guestFetch(state));
    const result = await runAction(deps, "service-logs", { service: "cloudflared" });
    expect(state.sent).toEqual({ id: result.id, action: "logs", target: "cloudflared" });
    expect(result.service).toBe("cloudflared");
    expect(result.output).not.toContain("OPS_RESULT id=other done");
    expect(result.output).not.toContain("[other] noise from a different command");
    expect(state.clears).toBe(1);
  });

  it("requires a second call with the approval id before restarting", async () => {
    const state: GuestState = { sent: null, clears: 0 };
    const deps = createDeps(config, guestFetch(state), {
      approvals: new ApprovalLedger(
        () => 0,
        300_000,
        () => "approval-1",
      ),
    });
    const first = await runAction(deps, "service-restart", {
      service: "openbot",
      actor: "oat",
      reason: "stuck",
      ref: "#21",
    });
    expect(first.executed).toBe(false);
    expect(first.approvalId).toBe("approval-1");
    expect(state.sent).toBeNull();

    const second = await runAction(deps, "service-restart", {
      service: "openbot",
      actor: "oat",
      reason: "stuck",
      ref: "#21",
      approvalId: "approval-1",
    });
    expect(second.before).toBe("running");
    expect(second.after).toBe("running");
    expect(state.sent?.action).toBe("restart");
    expect(state.sent?.target).toBe("openbot");
  });

  it("reads the restart result when Cloud Logging carries a syslog prefix", async () => {
    const state: GuestState = { sent: null, clears: 0 };
    const syslog = "2026-12-20T00:54:08.447681+00:00 openbot-vm openbot-ops-agent[3878743]: ";
    const deps = createDeps(config, guestFetch(state, { syslogPrefix: syslog }), {
      approvals: new ApprovalLedger(
        () => 0,
        300_000,
        () => "approval-1",
      ),
    });
    await runAction(deps, "service-restart", { service: "openbot", actor: "oat", reason: "stuck", ref: "#21" });
    const restarted = await runAction(deps, "service-restart", {
      service: "openbot",
      actor: "oat",
      reason: "stuck",
      ref: "#21",
      approvalId: "approval-1",
    });
    expect(restarted.before).toBe("running");
    expect(restarted.after).toBe("running");
  });

  it("refuses a restart without reason, actor or ref", async () => {
    const deps = createDeps(config, guestFetch({ sent: null, clears: 0 }));
    await expect(runAction(deps, "service-restart", { service: "openbot" })).rejects.toThrow(ValidationError);
    await expect(runAction(deps, "service-restart", { service: "openbot", actor: "a", reason: "r" })).rejects.toThrow(
      ValidationError,
    );
  });

  it("limits approval requests and restarts with separate counters", async () => {
    const state: GuestState = { sent: null, clears: 0 };
    const deps = createDeps(
      { ...config, rateLimits: { ...config.rateLimits, "service-restart": 1, "service-restart-approval": 1 } },
      guestFetch(state),
    );
    const body = { service: "openbot", actor: "oat", reason: "stuck", ref: "#21" };
    const first = await runAction(deps, "service-restart", body);
    await expect(runAction(deps, "service-restart", body)).rejects.toThrow(RateLimitError);
    // The approval counter is exhausted, but the confirm step has its own.
    await runAction(deps, "service-restart", { ...body, approvalId: first.approvalId });
    await expect(runAction(deps, "service-restart", { ...body, approvalId: first.approvalId })).rejects.toThrow(
      RateLimitError,
    );
  });

  it("does not burn the approval when the rate limit rejects the call", async () => {
    let now = 3_600_000 - 60_000;
    const deps = createDeps(
      { ...config, rateLimits: { ...config.rateLimits, "service-restart": 1 } },
      guestFetch({ sent: null, clears: 0 }),
      { now: () => now },
    );
    const body = { service: "openbot", actor: "oat", reason: "stuck", ref: "#21" };
    const used = await runAction(deps, "service-restart", body);
    const pending = await runAction(deps, "service-restart", body);
    await runAction(deps, "service-restart", { ...body, approvalId: used.approvalId });
    await expect(runAction(deps, "service-restart", { ...body, approvalId: pending.approvalId })).rejects.toThrow(
      RateLimitError,
    );
    now += 61_000;
    const retry = await runAction(deps, "service-restart", { ...body, approvalId: pending.approvalId });
    expect(retry.after).toBe("running");
  });

  it.each([412, 409])("keeps the approval when setMetadata answers %i", async (status) => {
    const state: GuestState = { sent: null, clears: 0 };
    const base = guestFetch(state);
    let conflict = true;
    const fetchImpl: FetchLike = async (url, init) => {
      if (conflict && url.endsWith("/setMetadata") && init?.method === "POST") {
        conflict = false;
        return response({ error: "conflict" }, status);
      }
      return base(url, init);
    };
    const deps = createDeps(config, fetchImpl);
    const body = { service: "openbot", actor: "oat", reason: "stuck", ref: "#21" };
    const first = await runAction(deps, "service-restart", body);
    await expect(runAction(deps, "service-restart", { ...body, approvalId: first.approvalId })).rejects.toThrow(
      ConflictError,
    );
    expect(state.sent).toBeNull();
    const retry = await runAction(deps, "service-restart", { ...body, approvalId: first.approvalId });
    expect(retry.after).toBe("running");
  });

  it("reports a failed restart as an upstream error", async () => {
    const state: GuestState = { sent: null, clears: 0 };
    const deps = createDeps(config, guestFetch(state, { restartFailed: true }));
    const body = { service: "openbot", actor: "oat", reason: "stuck", ref: "#21" };
    const first = await runAction(deps, "service-restart", body);
    await expect(runAction(deps, "service-restart", { ...body, approvalId: first.approvalId })).rejects.toThrow(
      UpstreamError,
    );
  });

  it("treats a restart result without a failed field as an error", async () => {
    const state: GuestState = { sent: null, clears: 0 };
    const deps = createDeps(config, guestFetch(state, { omitRestartStatus: true }));
    const body = { service: "openbot", actor: "oat", reason: "stuck", ref: "#21" };
    const first = await runAction(deps, "service-restart", body);
    await expect(runAction(deps, "service-restart", { ...body, approvalId: first.approvalId })).rejects.toThrow(
      UpstreamError,
    );
  });

  it("reports a metadata conflict as a clear retryable error", async () => {
    const deps = createDeps(config, guestFetch({ sent: null, clears: 0 }, { setMetadataStatus: 412 }));
    await expect(runAction(deps, "diag", {})).rejects.toThrow(ConflictError);
    expect(statusForError(new ConflictError("x"))).toBe(409);
  });
});

describe("audit", () => {
  it("carries every required field and no secret", () => {
    const line = auditLine({
      commandId: "diag-1",
      action: "diag",
      target: "openbot-vm",
      service: "openbot",
      actor: "oat",
      reason: "disk",
      ref: "#21",
      method: "POST",
      ok: true,
      status: 200,
      ms: 5,
    });
    expect(JSON.parse(line)).toEqual({
      kind: "ops-gateway",
      commandId: "diag-1",
      action: "diag",
      target: "openbot-vm",
      service: "openbot",
      actor: "oat",
      reason: "disk",
      ref: "#21",
      method: "POST",
      ok: true,
      status: 200,
      ms: 5,
    });
    expect(line).not.toContain("token");
  });
});

describe("proposed IAM role", () => {
  it("has no delete, create, update or IAM permission", () => {
    const path = fileURLToPath(new URL("./iam-role.yaml", import.meta.url));
    const text = readFileSync(path, "utf8");
    const permissions = [...text.matchAll(/^\s*-\s*([A-Za-z0-9.]+)\s*$/gm)].map((match) => match[1]);
    expect(permissions).toContain("compute.instances.setMetadata");
    expect(permissions.length).toBeGreaterThan(0);
    for (const permission of permissions) {
      expect(permission).not.toMatch(/delete|create|setIamPolicy|update|admin/i);
    }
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
    expect(statusForError(new ConflictError("x"))).toBe(409);
    expect(statusForError(new RateLimitError("x"))).toBe(429);
    expect(statusForError(new Error("x"))).toBe(502);
  });
});

describe("update-openbot-app-asar (pinned)", () => {
  const baseBody = {
    action: "update-openbot-app-asar",
    instance: "openbot-vm",
    releaseId: "release-2026-12-24",
    expectedSha256: "bc3cfa4741a7a227c08d51044a7920a851bdfe7d6ca671de3d616cef95de5e5a",
    expectedVersion: "0.94.0-oat.1",
    actor: "oat",
    reason: "deploy 252",
    ref: "#23",
  };

  it("validates pinned inputs", () => {
    expect(validateReleaseId("release-2026-12-24")).toBe("release-2026-12-24");
    expect(() => validateReleaseId("../evil")).toThrow(ValidationError);
    expect(() => validateReleaseId("release-2026-12-24/../../x")).toThrow(ValidationError);
    expect(() => validateReleaseId("release-2026-12-24;rm -rf /")).toThrow(ValidationError);
    expect(validateSha256("a".repeat(64))).toBe("a".repeat(64));
    expect(() => validateSha256("A".repeat(64))).toThrow(ValidationError);
    expect(() => validateSha256("abc")).toThrow(ValidationError);
    expect(validateVersionPin("0.94.0-oat.1")).toBe("0.94.0-oat.1");
    expect(() => validateVersionPin("0.94.0;rm")).toThrow(ValidationError);
  });

  it("is not allowed by implicit default config (fail closed)", () => {
    const cfg = readConfig({
      OPS_PROJECT: "p",
      OPS_ZONE: "z",
      OPS_INSTANCE: "openbot-vm",
      OPS_INSTANCES: "openbot-vm,openbot-build-oat3",
    });
    expect(cfg.instanceActions["openbot-vm"]).not.toContain("update-openbot-app-asar");
    expect(cfg.instanceActions["openbot-build-oat3"]).not.toContain("update-openbot-app-asar");
  });

  it("is rejected when not allowlisted for target instance", async () => {
    const deps = createDeps(config, async () => response(instancePayload));
    await expect(runAction(deps, "update-openbot-app-asar", baseBody)).rejects.toThrow(/not allowed/);
  });

  it("requires write gate", async () => {
    const cfg: GatewayConfig = {
      ...config,
      writeEnabled: false,
      instanceActions: {
        ...config.instanceActions,
        "openbot-vm": [...(config.instanceActions["openbot-vm"] ?? []), "update-openbot-app-asar"],
      },
    };
    const deps = createDeps(cfg, async () => response(instancePayload));
    await expect(runAction(deps, "update-openbot-app-asar", baseBody)).rejects.toThrow(DisabledError);
  });

  it("issues approval without mutating and then executes with matching approval", async () => {
    const cfg: GatewayConfig = {
      ...config,
      instanceActions: {
        ...config.instanceActions,
        "openbot-vm": [...(config.instanceActions["openbot-vm"] ?? []), "update-openbot-app-asar"],
      },
    };
    const calls: { method: string; url: string; body?: string }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ method: init?.method ?? "GET", url, body: init?.body });
      if (url.includes("metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token")) {
        return response({ access_token: "tok" });
      }
      if (url.endsWith("/instances/openbot-vm") && (init?.method ?? "GET") === "GET") {
        return response(instanceWithMetadata);
      }
      if (url.endsWith("/setMetadata")) {
        return response({ name: "op-meta" });
      }
      if (url.includes("logging.googleapis.com")) {
        const idMatch = (calls.find((c) => c.url.endsWith("/setMetadata"))?.body ?? "").match(
          /update-openbot-app-asar-[a-z0-9]+-[a-f0-9]+/,
        );
        const id = idMatch?.[0] ?? "id";
        return response({
          entries: [
            {
              timestamp: "2026-12-23T00:00:01Z",
              severity: "INFO",
              textPayload: `OPS_RESULT id=${id} action=update-app-asar start`,
            },
            {
              timestamp: "2026-12-23T00:00:02Z",
              severity: "INFO",
              textPayload: `OPS_RESULT id=${id} update-app-asar service=openbot before_sha256=old after_sha256=${baseBody.expectedSha256} before_version=0.92.0 after_version=${baseBody.expectedVersion} backup=/srv/openbot/data/OpenBot/Shared/ops/backups/app.asar.20261223T000000Z.bc3cfa47.bak guardrail_count=1 status=running failed=0 rolled_back=0`,
            },
            { timestamp: "2026-12-23T00:00:03Z", severity: "INFO", textPayload: `OPS_RESULT id=${id} done` },
          ],
        });
      }
      throw new Error(`unexpected url ${url}`);
    };
    const deps = createDeps(cfg, fetchImpl, { now: () => 1_700_000_000_000, sleep: async () => {} });

    const pending = await runAction(deps, "update-openbot-app-asar", baseBody);
    expect(pending.executed).toBe(false);
    expect(typeof pending.approvalId).toBe("string");
    expect(calls.some((c) => c.url.endsWith("/setMetadata"))).toBe(false);

    const done = await runAction(deps, "update-openbot-app-asar", { ...baseBody, approvalId: pending.approvalId });
    expect(done.afterSha256).toBe(baseBody.expectedSha256);
    expect(done.afterVersion).toBe(baseBody.expectedVersion);
    expect(done.guardrailCount).toBe("1");
    expect(done.backupPath).toContain("/ops/backups/");
    expect(done.restartRequired).toBe(true);
    const metaCall = calls.find((c) => c.url.endsWith("/setMetadata"));
    expect(metaCall?.body).toContain('\\"action\\":\\"update-app-asar\\"');
    expect(metaCall?.body).toContain('\\"releaseId\\":\\"release-2026-12-24\\"');
    expect(metaCall?.body).toContain('\\"sha256\\":\\"' + baseBody.expectedSha256 + '\\"');
  });

  it("rejects mismatched approval", async () => {
    const cfg: GatewayConfig = {
      ...config,
      instanceActions: {
        ...config.instanceActions,
        "openbot-vm": [...(config.instanceActions["openbot-vm"] ?? []), "update-openbot-app-asar"],
      },
    };
    const fetchImpl: FetchLike = async (url) => {
      if (url.endsWith("/instances/openbot-vm")) return response(instanceWithMetadata);
      return response({});
    };
    const deps = createDeps(cfg, fetchImpl, { now: () => 1_700_000_000_000, sleep: async () => {} });
    const pending = await runAction(deps, "update-openbot-app-asar", baseBody);
    await expect(
      runAction(deps, "update-openbot-app-asar", {
        ...baseBody,
        approvalId: pending.approvalId,
        expectedSha256: "b".repeat(64),
      }),
    ).rejects.toThrow(/does not match/);
  });
});
