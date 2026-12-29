import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, open, readFile, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";

const logger = createOpenBotLogger("runtime-install");

const DEFAULT_ATTEMPTS = 5;
const DEFAULT_CONNECT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_TIME_MS = 900_000;
const DEFAULT_STALL_TIMEOUT_MS = 60_000;
const DEFAULT_RETRY_DELAY_MS = 5_000;
const CURL_MIN_SPEED_BYTES_PER_SEC = "1024";
const CURL_KILL_GRACE_MS = 15_000;
const USER_AGENT = "OpenBot-runtime-installer";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface DownloadOptions {
  attempts?: number;
  connectTimeoutMs?: number;
  maxTimeMs?: number;
  stallTimeoutMs?: number;
  retryDelayMs?: number;
  headers?: Readonly<Record<string, string>>;
  preferCurl?: boolean;
  sleepImpl?: (delayMs: number) => Promise<void>;
}

interface ResolvedDownloadOptions {
  attempts: number;
  connectTimeoutMs: number;
  maxTimeMs: number;
  stallTimeoutMs: number;
  retryDelayMs: number;
  headers: Readonly<Record<string, string>>;
  preferCurl: boolean;
  sleepImpl: (delayMs: number) => Promise<void>;
}

class HttpStatusError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(label: string, status: number) {
    super(`${label} download failed with HTTP ${status}.`);
    this.name = "HttpStatusError";
    this.status = status;
    this.retryable = isRetryableHttpStatus(status);
  }
}

let cachedCurlAvailable: boolean | undefined;

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function defaultSleep(delayMs: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, delayMs));
}

function resolveDownloadOptions(options: DownloadOptions = {}): ResolvedDownloadOptions {
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const maxTimeMs = options.maxTimeMs ?? DEFAULT_MAX_TIME_MS;
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error(`Download attempts must be a positive integer (received ${attempts}).`);
  }
  if (connectTimeoutMs <= 0 || maxTimeMs <= 0 || stallTimeoutMs <= 0 || retryDelayMs < 0) {
    throw new Error("Download timeout options must be positive numbers.");
  }
  return {
    attempts,
    connectTimeoutMs,
    maxTimeMs,
    stallTimeoutMs,
    retryDelayMs,
    headers: options.headers ?? {},
    preferCurl: options.preferCurl ?? process.env.OPENBOT_RUNTIME_DOWNLOAD_PREFER_CURL !== "0",
    sleepImpl: options.sleepImpl ?? defaultSleep,
  };
}

export function formatUrlForLog(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "<invalid-url>";
  }
}

function assertHttpUrl(url: string, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid ${label} download URL.`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported ${label} download protocol: ${parsed.protocol}`);
  }
}

function hasSensitiveHeaders(headers: Readonly<Record<string, string>>): boolean {
  for (const key of Object.keys(headers)) {
    if (/^(?:authorization|proxy-authorization|cookie)$/iu.test(key) || /(?:token|secret|key|password)/iu.test(key)) {
      return true;
    }
  }
  return false;
}

function isCurlAvailable(): boolean {
  if (cachedCurlAvailable !== undefined) return cachedCurlAvailable;
  const probe = spawnSync("curl", ["--version"], { stdio: "ignore" });
  cachedCurlAvailable = !probe.error && probe.status === 0;
  return cachedCurlAvailable;
}

function shouldUseCurl(fetchImpl: FetchLike, options: ResolvedDownloadOptions): boolean {
  return (
    fetchImpl === globalThis.fetch && options.preferCurl && !hasSensitiveHeaders(options.headers) && isCurlAvailable()
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function isCurrentInstallation(verify: () => Promise<void>): Promise<boolean> {
  try {
    await verify();
    return true;
  } catch {
    return false;
  }
}

export async function download(
  fetchImpl: FetchLike,
  url: string,
  label: string,
  options?: DownloadOptions,
): Promise<Buffer> {
  const resolved = resolveDownloadOptions(options);
  assertHttpUrl(url, label);
  if (shouldUseCurl(fetchImpl, resolved)) {
    const workDir = await mkdtemp(join(tmpdir(), "openbot-runtime-download-"));
    const targetFile = join(workDir, "payload.bin");
    try {
      await downloadToFile(fetchImpl, url, targetFile, label, options);
      return await readFile(targetFile);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  }

  logger.info(`Downloading ${label} from ${formatUrlForLog(url)}…`);
  for (let attempt = 1; ; attempt += 1) {
    try {
      const bytes = await fetchAttemptToBuffer(fetchImpl, url, label, resolved);
      logger.info(`Downloaded ${label} (${bytes.byteLength} bytes).`);
      return bytes;
    } catch (error) {
      if ((error instanceof HttpStatusError && !error.retryable) || attempt === resolved.attempts) {
        throw error;
      }
      const delayMs = attempt * resolved.retryDelayMs;
      logger.warn(
        `${label} download failed (attempt ${attempt} of ${resolved.attempts}): ${errorMessage(error)}; retrying in ${delayMs}ms…`,
      );
      await resolved.sleepImpl(delayMs);
    }
  }
}

export async function downloadToFile(
  fetchImpl: FetchLike,
  url: string,
  destinationPath: string,
  label: string,
  options?: DownloadOptions,
): Promise<number> {
  const resolved = resolveDownloadOptions(options);
  assertHttpUrl(url, label);
  await mkdir(dirname(destinationPath), { recursive: true });
  const useCurl = shouldUseCurl(fetchImpl, resolved);

  logger.info(`Downloading ${label} from ${formatUrlForLog(url)}…`);
  for (let attempt = 1; ; attempt += 1) {
    const partialPath = `${destinationPath}.${process.pid}.${attempt}.tmp`;
    try {
      const byteLength = useCurl
        ? await curlAttemptToFile(url, partialPath, label, resolved)
        : await fetchAttemptToFile(fetchImpl, url, partialPath, label, resolved);
      await rm(destinationPath, { force: true });
      await rename(partialPath, destinationPath);
      logger.info(`Downloaded ${label} (${byteLength} bytes).`);
      return byteLength;
    } catch (error) {
      await rm(partialPath, { force: true });
      if ((error instanceof HttpStatusError && !error.retryable) || attempt === resolved.attempts) {
        throw error;
      }
      const delayMs = attempt * resolved.retryDelayMs;
      logger.warn(
        `${label} download failed (attempt ${attempt} of ${resolved.attempts}): ${errorMessage(error)}; retrying in ${delayMs}ms…`,
      );
      await resolved.sleepImpl(delayMs);
    }
  }
}

function curlAttemptToFile(
  url: string,
  outputPath: string,
  label: string,
  options: ResolvedDownloadOptions,
): Promise<number> {
  const connectSeconds = String(Math.max(1, Math.ceil(options.connectTimeoutMs / 1_000)));
  const maxSeconds = String(Math.max(1, Math.ceil(options.maxTimeMs / 1_000)));
  const stallSeconds = String(Math.max(1, Math.ceil(options.stallTimeoutMs / 1_000)));

  const args = [
    "--location",
    "--silent",
    "--show-error",
    "--connect-timeout",
    connectSeconds,
    "--max-time",
    maxSeconds,
    "--speed-limit",
    CURL_MIN_SPEED_BYTES_PER_SEC,
    "--speed-time",
    stallSeconds,
    "--user-agent",
    options.headers["User-Agent"] ?? options.headers["user-agent"] ?? USER_AGENT,
  ];
  for (const [key, value] of Object.entries(options.headers)) {
    if (key.toLowerCase() === "user-agent") continue;
    if (/[\r\n]/u.test(key) || /[\r\n]/u.test(value)) {
      throw new Error(`Invalid header character in ${label} request.`);
    }
    args.push("--header", `${key}: ${value}`);
  }
  args.push("--write-out", "%{http_code}", "--output", outputPath, "--", url);

  return new Promise<number>((resolveAttempt, rejectAttempt) => {
    const child = spawn("curl", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let killedByWatchdog = false;

    const watchdog = setTimeout(() => {
      killedByWatchdog = true;
      child.kill("SIGKILL");
    }, options.maxTimeMs + CURL_KILL_GRACE_MS);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(watchdog);
      rejectAttempt(error);
    });
    child.on("close", (code) => {
      clearTimeout(watchdog);
      if (killedByWatchdog) {
        rejectAttempt(new Error(`${label} download timed out after ${options.maxTimeMs}ms.`));
        return;
      }
      const httpCode = Number.parseInt(stdout.trim(), 10);
      if (code === 0 && Number.isFinite(httpCode)) {
        if (httpCode >= 200 && httpCode < 300) {
          stat(outputPath)
            .then((metadata) => resolveAttempt(metadata.size))
            .catch(rejectAttempt);
          return;
        }
        if (httpCode >= 400) {
          rejectAttempt(new HttpStatusError(label, httpCode));
          return;
        }
      }
      const detail = stderr.trim() || `curl exited with status ${String(code)}`;
      rejectAttempt(new Error(`${label} download failed: ${detail}`));
    });
  });
}

async function fetchAttemptToBuffer(
  fetchImpl: FetchLike,
  url: string,
  label: string,
  options: ResolvedDownloadOptions,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await fetchAttemptStream(fetchImpl, url, label, options, async (chunk) => {
    chunks.push(chunk);
  });
  return Buffer.concat(chunks);
}

async function fetchAttemptToFile(
  fetchImpl: FetchLike,
  url: string,
  outputPath: string,
  label: string,
  options: ResolvedDownloadOptions,
): Promise<number> {
  const handle = await open(outputPath, "w", 0o600);
  let totalBytes = 0;
  try {
    await fetchAttemptStream(fetchImpl, url, label, options, async (chunk) => {
      await handle.write(chunk);
      totalBytes += chunk.byteLength;
    });
  } finally {
    await handle.close();
  }
  return totalBytes;
}

async function fetchAttemptStream(
  fetchImpl: FetchLike,
  url: string,
  label: string,
  options: ResolvedDownloadOptions,
  onChunk: (chunk: Buffer) => Promise<void>,
): Promise<void> {
  const controller = new AbortController();
  const maxTimeoutError = new Error(`${label} download timed out after ${options.maxTimeMs}ms.`);
  const connectTimeoutError = new Error(
    `${label} download timed out waiting for response headers after ${options.connectTimeoutMs}ms.`,
  );

  const maxTimer = setTimeout(() => {
    controller.abort(maxTimeoutError);
  }, options.maxTimeMs);

  let connectTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    controller.abort(connectTimeoutError);
  }, options.connectTimeoutMs);

  try {
    const response = await raceAbort(
      fetchImpl(url, {
        headers: {
          "User-Agent": USER_AGENT,
          ...options.headers,
        },
        redirect: "follow",
        signal: controller.signal,
      }),
      controller.signal,
    );
    clearTimeout(connectTimer);
    connectTimer = undefined;

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new HttpStatusError(label, response.status);
    }

    if (!response.body) {
      const buffer = Buffer.from(
        await raceWithStallTimeout(response.arrayBuffer(), controller, options.stallTimeoutMs, label),
      );
      await onChunk(buffer);
      return;
    }

    const reader = response.body.getReader();
    try {
      while (true) {
        const result = await raceWithStallTimeout(reader.read(), controller, options.stallTimeoutMs, label);
        if (result.done) break;
        if (result.value && result.value.byteLength > 0) {
          await onChunk(Buffer.from(result.value.buffer, result.value.byteOffset, result.value.byteLength));
        }
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    }
  } finally {
    if (connectTimer !== undefined) clearTimeout(connectTimer);
    clearTimeout(maxTimer);
  }
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(signalReasonError(signal));
  }
  return new Promise<T>((resolveRace, rejectRace) => {
    const onAbort = () => {
      rejectRace(signalReasonError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolveRace(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        rejectRace(signal.aborted ? signalReasonError(signal) : error);
      },
    );
  });
}

function raceWithStallTimeout<T>(
  promise: Promise<T>,
  controller: AbortController,
  stallTimeoutMs: number,
  label: string,
): Promise<T> {
  const stallError = new Error(`${label} download stalled for ${stallTimeoutMs}ms.`);
  const stallTimer = setTimeout(() => {
    controller.abort(stallError);
  }, stallTimeoutMs);
  return raceAbort(promise, controller.signal).finally(() => {
    clearTimeout(stallTimer);
  });
}

function signalReasonError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason ?? "Download aborted."));
}

export function safeArchivePathParts(name: string, label: string): string[] {
  if (name.includes("\0") || name.includes("\\")) throw new Error(`Unsafe ${label} archive path: ${name}`);
  const normalized = name.replace(/\/+$/u, "");
  if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/u.test(normalized)) {
    throw new Error(`Unsafe ${label} archive path: ${name}`);
  }
  const parts = normalized.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new Error(`Unsafe ${label} archive path: ${name}`);
  }
  return parts;
}

export async function installValidatedTree(source: string, destination: string): Promise<void> {
  const temporaryTarget = join(dirname(destination), `.${destination.split(/[\\/]/u).at(-1)}.installing`);
  await mkdir(dirname(destination), { recursive: true });
  await rm(temporaryTarget, { recursive: true, force: true });
  await cp(source, temporaryTarget, { recursive: true });
  await rm(destination, { recursive: true, force: true });
  await rename(temporaryTarget, destination);
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
