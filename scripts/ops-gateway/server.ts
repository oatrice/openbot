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

import { randomBytes } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage } from "node:http";
import { pathToFileURL } from "node:url";

const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

export type Action =
  | "status"
  | "snapshot"
  | "stop"
  | "start"
  | "restart"
  | "logs"
  | "diag"
  | "prune"
  | "service-logs"
  | "service-restart"
  | "update-openbot-app-asar";

export const ACTIONS: readonly Action[] = [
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
];

/**
 * Actions that change state. Blocked unless writes are enabled. `diag`,
 * `prune`, `service-logs`, `service-restart`, and `update-openbot-app-asar` are
 * here because all write instance metadata to hand the guest runner a fixed
 * command; `prune` also removes unused Docker images, `service-restart` restarts
 * one service, and `update-openbot-app-asar` replaces the container app.asar
 * with a pinned, hash-verified artifact.
 */
export const WRITE_ACTIONS: readonly Action[] = [
  "snapshot",
  "stop",
  "start",
  "restart",
  "diag",
  "prune",
  "service-logs",
  "service-restart",
  "update-openbot-app-asar",
];

/** Service names the guest runner knows. It also hard-codes the same list. */
export const DEFAULT_SERVICES: readonly string[] = ["openbot", "cloudflared"];

/** Guest-side action names; the metadata payload uses these, not the gateway names. */
export type GuestAction = "diag" | "logs" | "prune" | "restart" | "update-app-asar";

export function guestAction(action: Action): GuestAction {
  switch (action) {
    case "service-logs":
      return "logs";
    case "service-restart":
      return "restart";
    case "update-openbot-app-asar":
      return "update-app-asar";
    case "diag":
    case "prune":
      return action;
    default:
      throw new ValidationError(`no guest action for ${action}`);
  }
}

/** Pinned release id: maps to a fixed host path on the guest (no free-form path). */
export const RELEASE_ID = /^release-[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z0-9-]{0,32}$/;
export const SHA256_HEX = /^[a-f0-9]{64}$/;
export const VERSION_PIN = /^[0-9A-Za-z._-]{1,40}$/;

export function validateReleaseId(input: unknown): string {
  if (typeof input !== "string" || !RELEASE_ID.test(input)) {
    throw new ValidationError("releaseId must match ^release-[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z0-9-]{0,32}$");
  }
  return input;
}

export function validateSha256(input: unknown): string {
  if (typeof input !== "string" || !SHA256_HEX.test(input)) {
    throw new ValidationError("expectedSha256 must be 64 lowercase hex chars");
  }
  return input;
}

export function validateVersionPin(input: unknown): string {
  if (typeof input !== "string" || !VERSION_PIN.test(input)) {
    throw new ValidationError("expectedVersion must match ^[0-9A-Za-z._-]{1,40}$");
  }
  return input;
}

/** Metadata key the guest runner polls. */
export const COMMAND_KEY = "ops-command";

export interface GatewayConfig {
  project: string;
  zone: string;
  instance: string;
  instances: string[];
  services: string[];
  /** Actions allowed per instance. An instance with no entry allows nothing. */
  instanceActions: Record<string, Action[]>;
  writeEnabled: boolean;
  rateLimits: Record<string, number>;
  maxLogLines: number;
  operationTimeoutMs: number;
  pollIntervalMs: number;
  approvalTtlMs?: number;
}

export class ValidationError extends Error {}
export class DisabledError extends Error {}
export class RateLimitError extends Error {}
export class UpstreamError extends Error {}
/** Retryable: another writer changed the resource between read and write. */
export class ConflictError extends Error {}
export class CommandNotSentError extends ConflictError {}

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
  const instance = env.OPS_INSTANCE ?? "";
  const instances = (env.OPS_INSTANCES ?? instance)
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  const services = (env.OPS_SERVICES ?? DEFAULT_SERVICES.join(","))
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  return {
    project: env.OPS_PROJECT ?? "",
    zone: env.OPS_ZONE ?? "",
    instance,
    instances,
    services,
    instanceActions: parseInstanceActions(env.OPS_INSTANCE_ACTIONS, instances, instance),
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
      "service-logs": 30,
      "service-restart": 2,
      "service-restart-approval": 3,
      "update-openbot-app-asar": 2,
      "update-openbot-app-asar-approval": 3,
    },
    maxLogLines: 500,
    operationTimeoutMs: 180_000,
    pollIntervalMs: 3_000,
    approvalTtlMs: 300_000,
  };
}

/** Service names are used as case labels only, so the alphabet stays narrow. */
const SERVICE_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * Parses `OPS_INSTANCE_ACTIONS`, e.g.
 * `openbot-vm=status,logs,diag,service-logs;openbot-build-oat3=status,logs,diag`.
 * Explicit config replaces the legacy default. An instance that the explicit
 * config does not name allows nothing (fail closed). Unknown action or
 * instance names fail startup.
 */
/** Actions that are never granted by implicit default; require explicit OPS_INSTANCE_ACTIONS. */
export const EXPLICIT_ONLY_ACTIONS: readonly Action[] = ["update-openbot-app-asar"];

export function parseInstanceActions(
  raw: string | undefined,
  instances: string[],
  defaultInstance: string,
): Record<string, Action[]> {
  if (raw === undefined || raw.trim() === "") {
    // Backward compatible default: every instance keeps the legacy actions,
    // and only the default instance gets the service actions. Sensitive actions
    // in EXPLICIT_ONLY_ACTIONS are never granted by implicit default.
    const actions: Record<string, Action[]> = {};
    for (const name of instances) {
      actions[name] = ACTIONS.filter(
        (action) => !action.startsWith("service-") && !EXPLICIT_ONLY_ACTIONS.includes(action),
      );
    }
    if (defaultInstance && actions[defaultInstance]) {
      actions[defaultInstance] = ACTIONS.filter((action) => !EXPLICIT_ONLY_ACTIONS.includes(action));
    }
    return actions;
  }
  const parsed: Record<string, Action[]> = {};
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (trimmed === "") continue;
    const index = trimmed.indexOf("=");
    if (index <= 0) throw new Error(`invalid OPS_INSTANCE_ACTIONS entry: ${trimmed}`);
    const instance = trimmed.slice(0, index).trim();
    if (!instances.includes(instance)) throw new Error(`OPS_INSTANCE_ACTIONS names unknown instance: ${instance}`);
    if (parsed[instance]) throw new Error(`OPS_INSTANCE_ACTIONS repeats instance: ${instance}`);
    const actions = trimmed
      .slice(index + 1)
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name.length > 0)
      .map((name) => validateAction(name));
    parsed[instance] = [...new Set(actions)];
  }
  for (const name of instances) {
    if (!parsed[name]) parsed[name] = [];
  }
  return parsed;
}

export function assertConfig(config: GatewayConfig): void {
  for (const key of ["project", "zone", "instance"] as const) {
    if (!config[key]) throw new Error(`missing required config: ${key}`);
  }
  if (config.instances.length === 0) throw new Error("missing required config: instances");
  if (config.services.length === 0) throw new Error("missing required config: services");
  for (const service of config.services) {
    if (!SERVICE_NAME.test(service)) throw new Error(`invalid service name: ${service}`);
  }
  for (const instance of Object.keys(config.instanceActions)) {
    if (!config.instances.includes(instance)) throw new Error(`instanceActions names unknown instance: ${instance}`);
  }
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

/** The action must be allowed on this specific instance, not just globally. */
export function assertInstanceAction(config: GatewayConfig, instance: string, action: Action): void {
  const allowed = config.instanceActions[instance] ?? [];
  if (!allowed.includes(action)) {
    throw new ValidationError(`${action} is not allowed on ${instance}`);
  }
}

export function validateService(input: unknown, config: GatewayConfig): string {
  if (typeof input !== "string" || input === "") {
    throw new ValidationError("service is required");
  }
  if (!config.services.includes(input)) {
    throw new ValidationError(`service not allowed: ${input}`);
  }
  return input;
}

/** Attribution fields land in the audit log, so the alphabet is narrow. */
const ATTRIBUTION = /^[A-Za-z0-9 ._#/-]+$/;

export function validateAttribution(name: string, input: unknown): string {
  if (typeof input !== "string" || input.trim() === "") {
    throw new ValidationError(`${name} is required`);
  }
  const value = input.trim();
  if (value.length > 80) throw new ValidationError(`${name} must be at most 80 characters`);
  if (!ATTRIBUTION.test(value)) {
    throw new ValidationError(`${name} must match ${ATTRIBUTION.source}`);
  }
  return value;
}

export interface ApprovalRequest {
  action: Action;
  target: string;
  service: string;
  actor?: string;
  reason?: string;
  ref?: string;
  releaseId?: string;
  expectedSha256?: string;
  expectedVersion?: string;
}

interface ApprovalEntry extends ApprovalRequest {
  expiresAt: number;
}

export interface ApprovalHandle {
  release(): void;
}

/**
 * Two-step approval for a restart: the first call issues a random, single-use,
 * short-lived id; the second call consumes it. This proves a second deliberate
 * call, not that a human approved: human approval stays in the owner chat.
 */
export class ApprovalLedger {
  private entries = new Map<string, ApprovalEntry>();

  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly ttlMs = 300_000,
    private readonly randomId: () => string = () => randomBytes(16).toString("hex"),
  ) {}

  issue(request: ApprovalRequest): { approvalId: string; expiresAt: number } {
    this.sweep();
    if (this.entries.size >= 100) throw new RateLimitError("too many pending approvals");
    const approvalId = this.randomId();
    const expiresAt = this.now() + this.ttlMs;
    this.entries.set(approvalId, { ...request, expiresAt });
    return { approvalId, expiresAt };
  }

  consume(approvalId: unknown, request: ApprovalRequest): ApprovalHandle {
    if (typeof approvalId !== "string" || approvalId === "") {
      throw new ValidationError("approvalId is required");
    }
    const entry = this.entries.get(approvalId);
    if (!entry) throw new ValidationError("unknown or already used approvalId");
    // Single use even when the request does not match.
    this.entries.delete(approvalId);
    if (this.now() > entry.expiresAt) throw new ValidationError("approvalId expired");
    if (
      entry.action !== request.action ||
      entry.target !== request.target ||
      entry.service !== request.service ||
      entry.actor !== request.actor ||
      entry.reason !== request.reason ||
      entry.ref !== request.ref ||
      entry.releaseId !== request.releaseId ||
      entry.expectedSha256 !== request.expectedSha256 ||
      entry.expectedVersion !== request.expectedVersion
    ) {
      throw new ValidationError("approvalId does not match this request");
    }
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        if (this.now() <= entry.expiresAt) this.entries.set(approvalId, entry);
      },
    };
  }

  private sweep(): void {
    for (const [id, entry] of this.entries) {
      if (this.now() > entry.expiresAt) this.entries.delete(id);
    }
  }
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

/**
 * Id shared by the gateway and the guest runner; narrow alphabet on purpose.
 * The random suffix keeps two requests of the same action in the same
 * millisecond from sharing an id (which the guest would skip as a duplicate).
 */
export function commandId(action: Action, at: number): string {
  return `${action}-${at.toString(36)}-${randomBytes(4).toString("hex")}`.slice(0, 64);
}

/**
 * Metadata items with the command slot replaced. The guest runner accepts only
 * canonical JSON forms (fixed key order, no extra fields) for known actions.
 */
export function withCommand(items: MetadataItem[], command: GuestCommand | null): MetadataItem[] {
  const kept = items.filter((item) => item.key !== COMMAND_KEY);
  if (!command) return kept;
  let value: string;
  if (command.action === "update-app-asar") {
    value = JSON.stringify({
      id: command.id,
      action: command.action,
      target: command.target,
      releaseId: command.releaseId,
      sha256: command.sha256,
      version: command.version,
    });
  } else {
    value = JSON.stringify({ id: command.id, action: command.action, target: command.target });
  }
  return [...kept, { key: COMMAND_KEY, value }];
}

export interface Deps {
  config: GatewayConfig;
  fetch: FetchLike;
  getToken: () => Promise<string>;
  limiter: HourlyLimiter;
  approvals: ApprovalLedger;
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

export function createDeps(config: GatewayConfig, fetchImpl: FetchLike, overrides: Partial<Deps> = {}): Deps {
  const now = overrides.now ?? (() => Date.now());
  return {
    config,
    fetch: fetchImpl,
    getToken: () => metroToken(fetchImpl),
    limiter: new HourlyLimiter(config.rateLimits, now),
    approvals: new ApprovalLedger(now, config.approvalTtlMs ?? 300_000),
    now,
    sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...overrides,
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
  const metadataWrite = method === "POST" && url.endsWith("/setMetadata");
  if (response.status === 412 || (metadataWrite && response.status === 409)) {
    throw new ConflictError(`${method} ${url} -> ${response.status}: resource changed concurrently; retry`);
  }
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
    // The runner prints from a guest process, so Cloud Logging may carry a
    // syslog prefix (`<timestamp> <host> <process>[<pid>]: `) before the marker.
    if (lines.some((line) => line.trim().endsWith(`OPS_RESULT id=${id} done`))) return lines;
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
  service?: unknown;
  actor?: unknown;
  reason?: unknown;
  ref?: unknown;
  approvalId?: unknown;
  releaseId?: unknown;
  expectedSha256?: unknown;
  expectedVersion?: unknown;
}

export interface UpdateAppAsarPayload {
  id: string;
  action: "update-app-asar";
  target: string; // service/container name, e.g. "openbot"
  releaseId: string;
  sha256: string;
  version: string;
}

export type GuestCommand =
  | { id: string; action: "diag" | "prune"; target: string }
  | { id: string; action: "logs" | "restart"; target: string }
  | UpdateAppAsarPayload;

interface GuestCommandResult {
  id: string;
  output: string[];
}

/** Extracts formatted error text from a Compute Engine Operation object, if any. */
export function operationError(raw: object): string | null {
  if (!("error" in raw) || !isObject(raw.error)) return null;
  const errors = "errors" in raw.error && Array.isArray(raw.error.errors) ? raw.error.errors : [];
  const parts = errors
    .map((entry) => {
      if (!isObject(entry)) return "";
      const code = "code" in entry && typeof entry.code === "string" ? entry.code : "";
      const message = "message" in entry && typeof entry.message === "string" ? entry.message : "";
      return [code, message].filter(Boolean).join(": ");
    })
    .filter(Boolean);
  if (parts.length > 0) return parts.join("; ").slice(0, 300);
  return "operation returned an error";
}

function allowedOperationUrl(config: GatewayConfig, raw: object): string | null {
  const prefix = `https://compute.googleapis.com/compute/v1/projects/${config.project}/zones/${config.zone}/operations/`;
  if ("selfLink" in raw && typeof raw.selfLink === "string" && raw.selfLink.startsWith(prefix)) {
    return raw.selfLink;
  }
  const status = "status" in raw && typeof raw.status === "string" ? raw.status : "";
  if (
    (status === "PENDING" || status === "RUNNING") &&
    "name" in raw &&
    typeof raw.name === "string" &&
    /^[a-z0-9-]+$/i.test(raw.name)
  ) {
    return `${prefix}${raw.name}`;
  }
  return null;
}

async function assertOperationSucceeded(deps: Deps, token: string, op: object, deadline: number): Promise<void> {
  const immediateError = operationError(op);
  if (immediateError) throw new UpstreamError(`setMetadata operation failed: ${immediateError}`);
  const status = "status" in op && typeof op.status === "string" ? op.status : "";
  if (status === "" || status === "DONE") return;
  const opUrl = allowedOperationUrl(deps.config, op);
  if (!opUrl) return;
  while (deps.now() < deadline) {
    const current = await compute(deps, "GET", opUrl, token);
    const err = operationError(current);
    if (err) throw new UpstreamError(`setMetadata operation failed: ${err}`);
    if ("status" in current && current.status === "DONE") return;
    await deps.sleep(deps.config.pollIntervalMs);
  }
  throw new UpstreamError("timeout waiting for setMetadata operation");
}

/** Writes one canonical command to the metadata slot and reads its output back. */
async function runGuestCommand(
  deps: Deps,
  token: string,
  target: string,
  command: GuestCommand,
): Promise<GuestCommandResult> {
  const raw = await compute(deps, "GET", instanceUrl(deps.config, target), token);
  const current = parseInstance(raw);
  const metadata = parseMetadata("metadata" in raw ? raw.metadata : undefined);
  if (!metadata.fingerprint) throw new UpstreamError("instance metadata fingerprint missing");
  const deadline = deps.now() + deps.config.operationTimeoutMs;
  let op: object;
  try {
    op = await compute(deps, "POST", `${instanceUrl(deps.config, target)}/setMetadata`, token, {
      fingerprint: metadata.fingerprint,
      items: withCommand(metadata.items, command),
    });
  } catch (error) {
    if (error instanceof ConflictError) throw new CommandNotSentError(error.message);
    throw error;
  }
  await assertOperationSucceeded(deps, token, op, deadline);
  try {
    const output = await waitForCommand(deps, token, current.id || target, command.id, deadline);
    return { id: command.id, output };
  } finally {
    await clearCommand(deps, token, target, command.id);
  }
}

async function runServiceRestart(deps: Deps, target: string, body: ActionBody): Promise<ActionResult> {
  const service = validateService(body.service, deps.config);
  const actor = validateAttribution("actor", body.actor);
  const reason = validateAttribution("reason", body.reason);
  const ref = validateAttribution("ref", body.ref);
  const request: ApprovalRequest = { action: "service-restart", target, service, actor, reason, ref };
  const pending = body.approvalId === undefined || body.approvalId === null || body.approvalId === "";
  if (pending) {
    // The approval request has its own counter, so a flood of first calls
    // cannot block the confirm step of a call that already has an approval.
    deps.limiter.take("service-restart-approval");
    const { approvalId, expiresAt } = deps.approvals.issue(request);
    return {
      action: "service-restart",
      target,
      service,
      actor,
      reason,
      ref,
      approvalId,
      expiresAt,
      executed: false,
      summary: `restart service ${service} on ${target}; by ${actor}; reason ${reason}; ref ${ref}`,
    };
  }
  // Counted before consuming the approval, so a rate-limited call cannot burn it.
  deps.limiter.take("service-restart");
  const approval = deps.approvals.consume(body.approvalId, request);
  const token = await deps.getToken();
  let guest: GuestCommandResult;
  try {
    guest = await runGuestCommand(deps, token, target, {
      id: commandId("service-restart", deps.now()),
      action: "restart",
      target: service,
    });
  } catch (error) {
    if (error instanceof CommandNotSentError) approval.release();
    throw error;
  }
  const { id, output } = guest;
  const prefix = `OPS_RESULT id=${id} restart service=${service} `;
  const line = output.map((text) => text.trim()).find((text) => text.includes(prefix));
  if (!line) throw new UpstreamError("restart result missing before/after status");
  const fields = new Map(
    line
      .slice(line.indexOf(prefix) + prefix.length)
      .split(" ")
      .map((part) => part.split("="))
      .filter((pair): pair is [string, string] => pair.length === 2),
  );
  if (fields.get("failed") !== "0")
    throw new UpstreamError("restart command failed or reported no status on the guest");
  return {
    action: "service-restart",
    target,
    service,
    actor,
    reason,
    ref,
    id,
    before: fields.get("before") ?? "",
    after: fields.get("after") ?? "",
    output,
  };
}

function parseKeyValueResult(output: string[], prefix: string): Map<string, string> {
  const line = output.map((text) => text.trim()).find((text) => text.includes(prefix));
  if (!line) throw new UpstreamError("command result missing expected status line");
  return new Map(
    line
      .slice(line.indexOf(prefix) + prefix.length)
      .split(" ")
      .map((part) => part.split("="))
      .filter((pair): pair is [string, string] => pair.length === 2),
  );
}

async function runUpdateOpenbotAppAsar(deps: Deps, target: string, body: ActionBody): Promise<ActionResult> {
  // Fixed target/service: the container name is literal in the guest runner.
  const service = "openbot";
  const releaseId = validateReleaseId(body.releaseId);
  const expectedSha256 = validateSha256(body.expectedSha256);
  const expectedVersion = validateVersionPin(body.expectedVersion);
  const actor = validateAttribution("actor", body.actor);
  const reason = validateAttribution("reason", body.reason);
  const ref = validateAttribution("ref", body.ref);
  const request: ApprovalRequest = {
    action: "update-openbot-app-asar",
    target,
    service,
    actor,
    reason,
    ref,
    releaseId,
    expectedSha256,
    expectedVersion,
  };

  const pending = body.approvalId === undefined || body.approvalId === null || body.approvalId === "";
  if (pending) {
    deps.limiter.take("update-openbot-app-asar-approval");
    const { approvalId, expiresAt } = deps.approvals.issue(request);
    return {
      action: "update-openbot-app-asar",
      target,
      service,
      releaseId,
      expectedSha256,
      expectedVersion,
      actor,
      reason,
      ref,
      approvalId,
      expiresAt,
      executed: false,
      summary:
        `update openbot app.asar on ${target}; release ${releaseId}; sha256 ${expectedSha256}; ` +
        `version ${expectedVersion}; by ${actor}; reason ${reason}; ref ${ref}`,
    };
  }

  deps.limiter.take("update-openbot-app-asar");
  const approval = deps.approvals.consume(body.approvalId, request);
  const token = await deps.getToken();
  let guest: GuestCommandResult;
  try {
    guest = await runGuestCommand(deps, token, target, {
      id: commandId("update-openbot-app-asar", deps.now()),
      action: "update-app-asar",
      target: service,
      releaseId,
      sha256: expectedSha256,
      version: expectedVersion,
    });
  } catch (error) {
    if (error instanceof CommandNotSentError) approval.release();
    throw error;
  }

  const { id, output } = guest;
  const prefix = `OPS_RESULT id=${id} update-app-asar `;
  const fields = parseKeyValueResult(output, prefix);
  const failed = fields.get("failed");
  if (failed !== "0") {
    throw new UpstreamError(
      `update-app-asar failed on guest (failed=${failed ?? "unknown"} rolled_back=${fields.get("rolled_back") ?? "unknown"})`,
    );
  }
  return {
    action: "update-openbot-app-asar",
    target,
    service,
    releaseId,
    expectedSha256,
    expectedVersion,
    actor,
    reason,
    ref,
    id,
    beforeSha256: fields.get("before_sha256") ?? "",
    afterSha256: fields.get("after_sha256") ?? "",
    beforeVersion: fields.get("before_version") ?? "",
    afterVersion: fields.get("after_version") ?? "",
    backupPath: fields.get("backup") ?? "",
    guardrailCount: fields.get("guardrail_count") ?? "",
    status: fields.get("status") ?? "",
    restartRequired: (fields.get("restart_required") ?? "1") === "1",
    output,
  };
}

export async function runAction(deps: Deps, action: Action, body: ActionBody): Promise<ActionResult> {
  assertWriteAllowed(deps.config, action);
  const target = validateInstance(body.instance, deps.config);
  assertInstanceAction(deps.config, target, action);

  if (action === "service-restart") return runServiceRestart(deps, target, body);
  if (action === "update-openbot-app-asar") return runUpdateOpenbotAppAsar(deps, target, body);

  if (action === "service-logs") {
    const service = validateService(body.service, deps.config);
    deps.limiter.take(action);
    const token = await deps.getToken();
    const { id, output } = await runGuestCommand(deps, token, target, {
      id: commandId(action, deps.now()),
      action: "logs",
      target: service,
    });
    return { action, target, service, id, output };
  }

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
      const { id, output } = await runGuestCommand(deps, token, target, {
        id: commandId(action, deps.now()),
        action,
        target: "-",
      });
      return { action, target, id, output };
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

export function statusForError(error: unknown): 400 | 403 | 409 | 429 | 502 {
  if (error instanceof ValidationError) return 400;
  if (error instanceof DisabledError) return 403;
  if (error instanceof ConflictError) return 409;
  if (error instanceof RateLimitError) return 429;
  return 502;
}

export interface AuditRecord {
  commandId: string;
  action: string | null;
  target: string;
  service: string;
  actor: string;
  reason: string;
  ref: string;
  method: string;
  ok: boolean;
  status: number;
  ms: number;
}

/** One JSON line per request. Never pass a token or secret into this record. */
export function auditLine(record: AuditRecord): string {
  return JSON.stringify({ kind: "ops-gateway", ...record });
}

function auditField(input: unknown): string {
  return typeof input === "string" ? input.slice(0, 80) : "";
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
    const audit: Omit<AuditRecord, "ok" | "status" | "ms" | "method"> = {
      commandId: "",
      action: null,
      target: "",
      service: "",
      actor: "",
      reason: "",
      ref: "",
    };
    try {
      const parsed = JSON.parse(await readBody(req));
      if (!isObject(parsed)) throw new ValidationError("body must be a JSON object");
      const body: ActionBody = {
        action: "action" in parsed ? parsed.action : undefined,
        instance: "instance" in parsed ? parsed.instance : undefined,
        label: "label" in parsed ? parsed.label : undefined,
        lines: "lines" in parsed ? parsed.lines : undefined,
        service: "service" in parsed ? parsed.service : undefined,
        actor: "actor" in parsed ? parsed.actor : undefined,
        reason: "reason" in parsed ? parsed.reason : undefined,
        ref: "ref" in parsed ? parsed.ref : undefined,
        approvalId: "approvalId" in parsed ? parsed.approvalId : undefined,
      };
      action = validateAction(body.action);
      audit.action = action;
      audit.target = auditField(body.instance) || deps.config.instance;
      audit.service = auditField(body.service);
      audit.actor = auditField(body.actor);
      audit.reason = auditField(body.reason);
      audit.ref = auditField(body.ref);
      const result = await runAction(deps, action, body);
      if (typeof result.id === "string") audit.commandId = result.id;
      if (typeof result.target === "string") audit.target = result.target;
      res.writeHead(200).end(JSON.stringify(result));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.writeHead(statusForError(error)).end(JSON.stringify({ error: message }));
    } finally {
      process.stdout.write(
        `${auditLine({
          commandId: audit.commandId || `${action ?? "request"}-${started.toString(36)}`,
          action: audit.action,
          target: audit.target,
          service: audit.service,
          actor: audit.actor,
          reason: audit.reason,
          ref: audit.ref,
          method: req.method ?? "",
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
