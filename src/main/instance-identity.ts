import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const INSTANCE_ID_FOLDER = "OpenBot";
const INSTANCE_ID_FILE = "instance-id";

/**
 * Read this installation's stable id, creating it on first use.
 * The id lives in the same place the backup tool writes it, so a backup made by
 * the app and one made by `openbot-instance` carry the same value.
 */
export function readOrCreateInstanceId(userDataPath: string): string | null {
  const folder = join(userDataPath, INSTANCE_ID_FOLDER);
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
