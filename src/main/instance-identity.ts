import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const INSTANCE_ID_FOLDER = "OpenBot";
const INSTANCE_ID_FILE = "instance-id";

export interface InstanceIdLocation {
  /** Home directory. Inside an instance it is the data volume root (/data). */
  home?: string | undefined;
  /** True in a container, where the docker backup tool shares the data volume. */
  container?: boolean | undefined;
}

function inContainer(): boolean {
  return process.env.container !== undefined || existsSync("/.dockerenv") || existsSync("/run/.containerenv");
}

/**
 * The folder that holds the instance id. Inside an instance the data volume is
 * mounted at HOME (/data), and `openbot-instance` keeps the id at
 * <volume>/OpenBot/instance-id, so the app uses HOME there. On a desktop the id
 * stays next to userData so it never lands in a user's ~/OpenBot project.
 */
export function instanceIdFolder(userDataPath: string, location: InstanceIdLocation = {}): string {
  const home = location.home ?? process.env.HOME;
  const container = location.container ?? inContainer();
  return join(container && home ? home : userDataPath, INSTANCE_ID_FOLDER);
}

/**
 * Read this installation's stable id, creating it on first use.
 * The id lives in the same place the backup tool writes it, so a backup made by
 * the app and one made by `openbot-instance` carry the same value.
 */
export function readOrCreateInstanceId(userDataPath: string): string | null {
  const folder = instanceIdFolder(userDataPath);
  const file = join(folder, INSTANCE_ID_FILE);
  try {
    const existing = readFileSync(file, "utf8").trim();
    if (existing) return existing;
  } catch {
    // Missing or unreadable: create it below.
  }
  try {
    mkdirSync(folder, { recursive: true, mode: 0o755 });
    const id = `inst-${randomUUID().replaceAll("-", "")}`;
    writeFileSync(file, `${id}\n`, { mode: 0o600 });
    return id;
  } catch {
    return null;
  }
}
