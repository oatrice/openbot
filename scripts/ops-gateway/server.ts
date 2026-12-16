/**
 * OpenBot ops gateway.
 *
 * The agent on the production VM may ask for a small, fixed set of operations.
 * It never gets a shell and never gets a cloud identity: Cloud Run authenticates
 * the caller with IAM, and this service maps one request to one allowlisted
 * compute call.
 *
 * Deliberately absent: delete, IAM, billing, firewall, arbitrary command.
 */

import { createServer as createHttpServer, type IncomingMessage } from "node:http";
import { pathToFileURL } from "node:url";

const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

export type Action = "status" | "snapshot" | "stop" | "start" | "restart" | "logs" | "diag" | "prune";

export const ACTIONS: readonly Action[] = ["status", "snapshot", "stop", "start", "restart", "logs", "diag", "prune"];

/**
 * Actions that change state. Blocked unless writes are enabled. `diag` and
 * `prune` are here because both write instance metadata to hand the guest
 * runner a fixed command; `prune` also removes unused Docker images.
 */
export const WRITE_ACTIONS: readonly Action[] = ["snapshot", "stop", "start", "restart", "diag", "prune"];

/** Metadata key the guest runner polls. */
export const COMMAND_KEY = "ops-command";

export interface GatewayConfig {
  project: string;
  zone: string;
  instance: string;
  instances: string[];
  writeEnabled: boolean;
  rateLimits: Record<string, number>;
  maxLogLines: number;
  operationTimeoutMs: number;
  pollIntervalMs: number;
}

export class ValidationError extends Error {}
export class DisabledError extends Error {}
export class RateLimitError extends Error {}
export class UpstreamError extends Error {}

/** Minimal fetch surface, so tests can pass a fake without DOM types. */
export interface FetchResponse {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
}
export type FetchLike = (
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<FetchResponse>;

export function readConfig(env: Record<string, string | undefined>): GatewayConfig {
  return {
    project: env.OPS_PROJECT ?? "",
    zone: env.OPS_ZONE ?? "",
    instance: env.OPS_INSTANCE ?? "",
    instances: (env.OPS_INSTANCES ?? env.OPS_INSTANCE ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name.length > 0),
    // Writes default off: a misconfigured deploy cannot restart production.
    writeEnabled: env.OPS_WRITE_ENABLED === "true",
    rateLimits: {
      status: 120,
      logs: 60,
      snapshot: 4,
      stop: 2,
      start: 2,
      restart: 2,
      diag: 12,
      prune: 2,
    },
    maxLogLines: 500,
    operationTimeoutMs: 180_000,
    pollIntervalMs: 3_000,
  };
}

export function assertConfig(config: GatewayConfig): void {
  for (const key of ["project", "zone", "instance"] as const) {
    if (!config[key]) throw new Error(`missing required config: ${key}`);
  }
  if (config.instances.length === 0) throw new Error("missing required config: instances");
}

export function validateInstance(input: unknown, config: GatewayConfig): string {
  if (input === undefined || input === null || input === "") return config.instance;
  if (typeof input !== "string") throw new ValidationError("instance must be a string");
  if (!config.instances.includes(input)) {
    throw new ValidationError(`instance not allowed: ${input}`);
  }
  return input;
}

export function validateAction(input: unknown): Action {
  if (typeof input !== "string") throw new ValidationError("action must be a string");
  const action = ACTIONS.find((candidate) => candidate === input);
  if (!action) throw new ValidationError(`unknown action: ${input}`);
  return action;
}

/** Snapshot labels end up in a resource name, so the alphabet is narrow. */
export function validateLabel(input: unknown): string {
  if (input === undefined || input === null || input === "") return "manual";
  if (typeof input !== "string") throw new ValidationError("label must be a string");
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(input)) {
    throw new ValidationError("label must match ^[a-z0-9][a-z0-9-]{0,39}$");
  }
  return input;
}

export function validateLogLines(input: unknown, max: number): number {
  if (input === undefined || input === null) return 100;
  if (typeof input !== "number" || !Number.isInteger(input)) {
    throw new ValidationError("lines must be an integer");
  }
  if (input < 1 || input > max) throw new ValidationError(`lines must be between 1 and ${max}`);
  return input;
}

export function assertWriteAllowed(config: GatewayConfig, action: Action): void {
  if (!WRITE_ACTIONS.includes(action)) return;
  if (!config.writeEnabled) throw new DisabledError(`${action} is disabled by OPS_WRITE_ENABLED`);
}

/** Per-hour, in-memory counters. Cloud Run must run one instance for these to hold. */
export class HourlyLimiter {
  private hour = -1;
  private counts = new Map<string, number>();

  constructor(
    private readonly limits: Record<string, number>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  take(action: string): void {
    const hour = Math.floor(this.now() / 3_600_000);
    if (hour !== this.hour) {
      this.hour = hour;
      this.counts = new Map();
    }
    const limit = this.limits[action] ?? 0;
    const used = this.counts.get(action) ?? 0;
    if (used >= limit) throw new RateLimitError(`${action} exceeded ${limit} per hour`);
    this.counts.set(action, used + 1);
  }

  used(action: string): number {
    return this.counts.get(action) ?? 0;
  }
}

export function instanceUrl(config: GatewayConfig, instance?: string): string {
  return `https://compute.googleapis.com/compute/v1/projects/${config.project}/zones/${config.zone}/instances/${instance ?? config.instance}`;
}

export function diskUrl(config: GatewayConfig, disk: string, zone?: string): string {
  return `https://compute.googleapis.com/compute/v1/projects/${config.project}/zones/${zone ?? config.zone}/disks/${disk}`;
}

export function snapshotName(label: string, at: number): string {
  const stamp = new Date(at).toISOString().replace(/[-:]/g, "").replace(/\..*/, "").toLowerCase();
  return `ops-${label}-${stamp}`.slice(0, 63);
}

export interface InstanceStatus {
  id: string;
  status: string;
  machineType: string;
  zone: string;
  bootDisk: string;
  disks: string[];
  lastStart: string | null;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

interface GceDisk {
  source: string;
  deviceName: string;
}

function toDisk(raw: unknown): GceDisk {
  if (!isObject(raw)) return { source: "", deviceName: "" };
  return {
    source: "source" in raw && typeof raw.source === "string" ? raw.source : "",
    deviceName: "deviceName" in raw && typeof raw.deviceName === "string" ? raw.deviceName : "",
  };
}

function diskName(disk: GceDisk): string {
  // The attachment name is often persistent-disk-0; the disk API needs the
  // disk's own name from the source URL.
  const fromSource = disk.source.split("/").pop() ?? "";
  if (fromSource) return fromSource;
  return disk.deviceName;
}

export function parseInstance(raw: unknown): InstanceStatus {
  if (!isObject(raw)) throw new UpstreamError("instance payload was not an object");
  const disks = ("disks" in raw && Array.isArray(raw.disks) ? raw.disks : []).map(toDisk);
  const names = disks.map(diskName).filter((name) => name.length > 0);
  const machineType =
    "machineType" in raw && typeof raw.machineType === "string" ? (raw.machineType.split("/").pop() ?? "") : "";
  const zone = "zone" in raw && typeof raw.zone === "string" ? (raw.zone.split("/").pop() ?? "") : "";
  return {
    id: "id" in raw && typeof raw.id === "string" ? raw.id : "",
    status: "status" in raw && typeof raw.status === "string" ? raw.status : "UNKNOWN",
    machineType,
    zone,
    bootDisk: names[0] ?? "",
    disks: names,
    lastStart:
      "lastStartTimestamp" in raw && typeof raw.lastStartTimestamp === "string" ? raw.lastStartTimestamp : null,
  };
}

export interface LogEntry {
  at: string;
  severity: string;
  text: string;
}

export function parseLogs(raw: unknown, limit: number): LogEntry[] {
  if (!isObject(raw)) return [];
  const entries = "entries" in raw && Array.isArray(raw.entries) ? raw.entries : [];
  return entries.slice(0, limit).map((entry) => {
    if (!isObject(entry)) return { at: "", severity: "DEFAULT", text: "" };
    let text = "textPayload" in entry && typeof entry.textPayload === "string" ? entry.textPayload : "";
    const payload = "jsonPayload" in entry ? entry.jsonPayload : undefined;
    if (text === "" && isObject(payload) && "message" in payload && typeof payload.message === "string") {
      text = payload.message;
    }
    return {
      at: "timestamp" in entry && typeof entry.timestamp === "string" ? entry.timestamp : "",
      severity: "severity" in entry && typeof entry.severity === "string" ? entry.severity : "DEFAULT",
      text: text.slice(0, 2000),
    };
  });
}

export interface MetadataItem {
  key: string;
  value: string;
}

export interface InstanceMetadata {
  fingerprint: string;
  items: MetadataItem[];
}

export function parseMetadata(raw: unknown): InstanceMetadata {
  if (!isObject(raw)) return { fingerprint: "", items: [] };
  const fingerprint = "fingerprint" in raw && typeof raw.fingerprint === "string" ? raw.fingerprint : "";
  const itemsRaw = "items" in raw && Array.isArray(raw.items) ? raw.items : [];
  const items: MetadataItem[] = [];
  for (const item of itemsRaw) {
    if (!isObject(item) || !("key" in item) || typeof item.key !== "string") continue;
    items.push({
      key: item.key,
      value: "value" in item && typeof item.value === "string" ? item.value : "",
    });
  }
  return { fingerprint, items };
}

/** Id shared by the gateway and the guest runner; narrow alphabet on purpose. */
export function commandId(action: Action, at: number): string {
  return `${action}-${at.toString(36)}`.slice(0, 64);
}

/**
 * Metadata items with the command slot replaced. The guest runner only accepts
 * exactly `{"id":"...","action":"diag|prune"}` with no extra characters.
 */
export function withCommand(items: MetadataItem[], command: { id: string; action: Action } | null): MetadataItem[] {
  const kept = items.filter((item) => item.key !== COMMAND_KEY);
  if (!command) return kept;
  return [...kept, { key: COMMAND_KEY, value: JSON.stringify({ id: command.id, action: command.action }) }];
}

interface Deps {
  config: GatewayConfig;
  fetch: FetchLike;
  getToken: () => Promise<string>;
  limiter: HourlyLimiter;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

async function metroToken(fetchImpl: FetchLike): Promise<string> {
  const response = await fetchImpl(METADATA_TOKEN_URL, {
    headers: { "Metadata-Flavor": "Google" },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new UpstreamError(`metadata token failed: ${response.status}`);
  const body = await response.json();
  if (!isObject(body) || !("access_token" in body) || typeof body.access_token !== "string") {
    throw new UpstreamError("metadata token missing");
  }
  return body.access_token;
}

export function createDeps(config: GatewayConfig, fetchImpl: FetchLike): Deps {
  return {
    config,
    fetch: fetchImpl,
    getToken: () => metroToken(fetchImpl),
    limiter: new HourlyLimiter(config.rateLimits),
    now: () => Date.now(),
    sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

async function compute(deps: Deps, method: string, url: string, token: string, body?: unknown): Promise<object> {
  const response = await deps.fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new UpstreamError(`${method} ${url} -> ${response.status}: ${text.slice(0, 300)}`);
  }
  const payload = await response.json();
  if (!isObject(payload)) throw new UpstreamError(`${method} ${url} returned non-object JSON`);
  return payload;
}

async function waitForStatus(
  deps: Deps,
  token: string,
  wanted: string,
  deadline: number,
  instance: string,
): Promise<string> {
  let last = "UNKNOWN";
  while (deps.now() < deadline) {
    const raw = await compute(deps, "GET", instanceUrl(deps.config, instance), token);
    last = parseInstance(raw).status;
    if (last === wanted) return last;
    await deps.sleep(deps.config.pollIntervalMs);
  }
  throw new UpstreamError(`timeout waiting for ${wanted}; last status ${last}`);
}

function commandFilter(zone: string, instanceId: string, id: string): string {
  return [
    'resource.type="gce_instance"',
    `resource.labels.instance_id="${instanceId}"`,
    `resource.labels.zone="${zone}"`,
    `"${id}"`,
  ].join(" AND ");
}

/**
 * Reads guest runner output back from Cloud Logging. The runner prints
 * `OPS_RESULT id=<id> ...` lines and a final `done` line.
 */
async function waitForCommand(
  deps: Deps,
  token: string,
  instanceId: string,
  id: string,
  deadline: number,
): Promise<string[]> {
  const filter = commandFilter(deps.config.zone, instanceId, id);
  while (deps.now() < deadline) {
    const raw = await compute(deps, "POST", "https://logging.googleapis.com/v2/entries:list", token, {
      resourceNames: [`projects/${deps.config.project}`],
      filter,
      orderBy: "timestamp desc",
      pageSize: deps.config.maxLogLines,
    });
    const lines = parseLogs(raw, deps.config.maxLogLines)
      .map((entry) => entry.text)
      .filter((text) => text.includes(id))
      .reverse();
    if (lines.some((line) => line.trim() === `OPS_RESULT id=${id} done`)) return lines;
    await deps.sleep(deps.config.pollIntervalMs);
  }
  throw new UpstreamError(`timeout waiting for command ${id}`);
}

/** Reads the id out of a command slot value, or "" when it is not a command. */
function commandSlotId(value: string): string {
  try {
    const parsed = JSON.parse(value);
    return isObject(parsed) && "id" in parsed && typeof parsed.id === "string" ? parsed.id : "";
  } catch {
    return "";
  }
}

/** Best effort: the guest runner ignores an id it has already executed. */
async function clearCommand(deps: Deps, token: string, instance: string, id: string): Promise<void> {
  try {
    const raw = await compute(deps, "GET", instanceUrl(deps.config, instance), token);
    const metadata = parseMetadata("metadata" in raw ? raw.metadata : undefined);
    const command = metadata.items.find((item) => item.key === COMMAND_KEY);
    // Only clear our own command: a timed-out run must not delete a newer one.
    if (!command || commandSlotId(command.value) !== id) return;
    await compute(deps, "POST", `${instanceUrl(deps.config, instance)}/setMetadata`, token, {
      fingerprint: metadata.fingerprint,
      items: withCommand(metadata.items, null),
    });
  } catch {
    // Leaving the command behind is harmless; it runs at most once.
  }
}

export interface ActionResult {
  action: Action;
  [key: string]: unknown;
}

/** Fields the /v1/act request may carry; each action validates the ones it uses. */
export interface ActionBody {
  action?: unknown;
  instance?: unknown;
  label?: unknown;
  lines?: unknown;
}

export async function runAction(deps: Deps, action: Action, body: ActionBody): Promise<ActionResult> {
  assertWriteAllowed(deps.config, action);
  const target = validateInstance(body.instance, deps.config);
  deps.limiter.take(action);
  const token = await deps.getToken();

  switch (action) {
    case "status": {
      const raw = await compute(deps, "GET", instanceUrl(deps.config, target), token);
      return { action, target, instance: parseInstance(raw) };
    }
    case "snapshot": {
      const label = validateLabel(body.label);
      const at = deps.now();
      const current = parseInstance(await compute(deps, "GET", instanceUrl(deps.config, target), token));
      if (!current.bootDisk) throw new UpstreamError("no boot disk found on instance");
      const name = snapshotName(label, at);
      const url = `${diskUrl(deps.config, current.bootDisk)}/createSnapshot`;
      const operation = await compute(deps, "POST", url, token, {
        name,
        labels: { source: "ops-gateway", label },
      });
      return { action, target, snapshot: name, disk: current.bootDisk, operation };
    }
    case "stop": {
      const operation = await compute(deps, "POST", `${instanceUrl(deps.config, target)}/stop`, token);
      return { action, target, operation };
    }
    case "start": {
      const operation = await compute(deps, "POST", `${instanceUrl(deps.config, target)}/start`, token);
      return { action, target, operation };
    }
    case "restart": {
      const deadline = deps.now() + deps.config.operationTimeoutMs;
      const stop = await compute(deps, "POST", `${instanceUrl(deps.config, target)}/stop`, token);
      await waitForStatus(deps, token, "TERMINATED", deadline, target);
      const start = await compute(deps, "POST", `${instanceUrl(deps.config, target)}/start`, token);
      await waitForStatus(deps, token, "RUNNING", deadline, target);
      return { action, target, stop, start, status: "RUNNING" };
    }
    case "logs": {
      const lines = validateLogLines(body.lines, deps.config.maxLogLines);
      const current = parseInstance(await compute(deps, "GET", instanceUrl(deps.config, target), token));
      const filter = [
        'resource.type="gce_instance"',
        `resource.labels.instance_id="${current.id || target}"`,
        `resource.labels.zone="${deps.config.zone}"`,
      ].join(" AND ");
      const raw = await compute(deps, "POST", "https://logging.googleapis.com/v2/entries:list", token, {
        resourceNames: [`projects/${deps.config.project}`],
        filter,
        orderBy: "timestamp desc",
        pageSize: lines,
      });
      return { action, target, instance: current.status, entries: parseLogs(raw, lines) };
    }
    case "diag":
    case "prune": {
      const id = commandId(action, deps.now());
      const raw = await compute(deps, "GET", instanceUrl(deps.config, target), token);
      const current = parseInstance(raw);
      const metadata = parseMetadata("metadata" in raw ? raw.metadata : undefined);
      if (!metadata.fingerprint) throw new UpstreamError("instance metadata fingerprint missing");
      await compute(deps, "POST", `${instanceUrl(deps.config, target)}/setMetadata`, token, {
        fingerprint: metadata.fingerprint,
        items: withCommand(metadata.items, { id, action }),
      });
      const deadline = deps.now() + deps.config.operationTimeoutMs;
      try {
        const output = await waitForCommand(deps, token, current.id || target, id, deadline);
        return { action, target, id, output };
      } finally {
        await clearCommand(deps, token, target, id);
      }
    }
    default: {
      const never: never = action;
      throw new ValidationError(`unhandled action: ${String(never)}`);
    }
  }
}

const MAX_BODY_BYTES = 8 * 1024;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new ValidationError("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function statusForError(error: unknown): 400 | 403 | 429 | 502 {
  if (error instanceof ValidationError) return 400;
  if (error instanceof DisabledError) return 403;
  if (error instanceof RateLimitError) return 429;
  return 502;
}

export function startServer(deps: Deps): ReturnType<typeof createHttpServer> {
  const server = createHttpServer(async (req, res) => {
    const started = Date.now();
    res.setHeader("Content-Type", "application/json");

    if (req.method === "GET" && req.url === "/healthz") {
      res.writeHead(200).end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method !== "POST" || req.url !== "/v1/act") {
      res.writeHead(404).end(JSON.stringify({ error: "not found" }));
      return;
    }

    let action: Action | null = null;
    try {
      const parsed = JSON.parse(await readBody(req));
      if (!isObject(parsed)) throw new ValidationError("body must be a JSON object");
      const body: ActionBody = {
        action: "action" in parsed ? parsed.action : undefined,
        instance: "instance" in parsed ? parsed.instance : undefined,
        label: "label" in parsed ? parsed.label : undefined,
        lines: "lines" in parsed ? parsed.lines : undefined,
      };
      action = validateAction(body.action);
      const result = await runAction(deps, action, body);
      res.writeHead(200).end(JSON.stringify(result));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.writeHead(statusForError(error)).end(JSON.stringify({ error: message }));
    } finally {
      process.stdout.write(
        `${JSON.stringify({
          kind: "ops-gateway",
          action,
          method: req.method,
          ok: res.statusCode < 400,
          status: res.statusCode,
          ms: Date.now() - started,
        })}\n`,
      );
    }
  });
  return server;
}

const entry = process.argv[1];
const isEntry = entry !== undefined && import.meta.url === pathToFileURL(entry).href;

if (isEntry) {
  const config = readConfig(process.env);
  assertConfig(config);
  const fetchImpl: FetchLike | undefined = globalThis.fetch;
  if (!fetchImpl) throw new Error("global fetch is unavailable");
  const port = Number(process.env.PORT ?? 8080);
  startServer(createDeps(config, fetchImpl)).listen(port, () => {
    process.stdout.write(
      `${JSON.stringify({ kind: "ops-gateway", event: "listening", port, writeEnabled: config.writeEnabled })}\n`,
    );
  });
}
