import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { z } from "zod";

const logger = createOpenBotLogger("turn-capability");

export type TurnCapabilityTag = "test" | "exp";

export type CapabilityBlockReason =
  | "shared-data"
  | "routines"
  | "agents"
  | "messages"
  | "vault"
  | "payments"
  | "browser-forms"
  | "files"
  | "settings";

export const TURN_CAPABILITY_ENV = "OPENBOT_TURN_CAPABILITY";
export const TURN_CAPABILITY_SETTING_FILE = "turn-capability.json";
export const TURN_CAPABILITY_DENIAL_LOG = "turn-capability-denials.jsonl";

export const TURN_CAPABILITY_HANDOFF = "Main · Sandbox (OatRice)";

const SHARED_DATA_WRITES: ReadonlySet<string> = new Set([
  "delete_table",
  "execute_data",
  "remember",
  "forget_memory",
  "messaging_remember",
  "messaging_forget_memory",
]);

const ROUTINE_WRITES: ReadonlySet<string> = new Set([
  "create_routine",
  "update_routine",
  "delete_routine",
  "test_routine",
  "create_webhook_routine",
  "update_webhook_routine",
  "connect_routine_agents",
  "disconnect_routine_agents",
]);

const AGENT_WRITES: ReadonlySet<string> = new Set([
  "create_agent",
  "update_agents",
  "delete_agent",
  "update_profile",
  "create_section",
  "rename_section",
  "delete_section",
  "assign_agent_section",
  "add_agent_folders",
  "set_browser_profile",
  "interrupt_agent",
  "create_skill",
  "revise_skill",
  "install_local_skill",
  "uninstall_skill",
  "set_skill_enabled",
]);

const OUTBOUND_WRITES: ReadonlySet<string> = new Set([
  "send_message",
  "send_to_channel",
  "messaging_post",
  "create_channel",
  "update_channel",
  "send_feedback",
  "withdraw_feedback",
  "pin_message",
  "react_to_user_message",
  "publish_site",
  "replace_site",
  "delete_site",
]);

const VAULT_WRITES: ReadonlySet<string> = new Set(["save_api_key", "remove_api_key"]);

const SETTING_WRITES: ReadonlySet<string> = new Set(["set_commit_co_author"]);

const FILE_WRITES: ReadonlySet<string> = new Set(["organize_library"]);

const BROWSER_FORM_WRITES: ReadonlySet<string> = new Set([
  "press",
  "submit_secret",
  "evaluate",
  "run_script",
  "handle_dialog",
  "upload_files",
]);

const BROWSER_PAYMENT_WRITES: ReadonlySet<string> = new Set([
  "request_link_payment",
  "request_near_payment",
  "fill_card",
]);

const BROWSER_VAULT_WRITES: ReadonlySet<string> = new Set(["save_vault_item", "delete_vault_item"]);

const CRM_READS: ReadonlySet<string> = new Set(["crm_find"]);

const TURN_TAG = /^\[(TEST|EXP)\](?=\s|$)/u;

export function turnCapabilityTag(text: string): TurnCapabilityTag | null {
  const firstLine =
    text
      .replace(/^\uFEFF/u, "")
      .trimStart()
      .split(/\r?\n/u, 1)[0]
      ?.trim() ?? "";
  const tag = TURN_TAG.exec(firstLine)?.[1];
  if (tag === "TEST") return "test";
  if (tag === "EXP") return "exp";
  return null;
}

export function capabilityBlockReason(namespace: string | null, tool: string): CapabilityBlockReason | null {
  if (namespace === "openbot_browser") return browserBlockReason(tool);
  if (namespace !== "openbot" && namespace !== null) return null;
  if (SHARED_DATA_WRITES.has(tool)) return "shared-data";
  if (ROUTINE_WRITES.has(tool) || tool.startsWith("routine_")) return "routines";
  if (AGENT_WRITES.has(tool)) return "agents";
  if (OUTBOUND_WRITES.has(tool)) return "messages";
  if (VAULT_WRITES.has(tool)) return "vault";
  if (SETTING_WRITES.has(tool)) return "settings";
  if (FILE_WRITES.has(tool)) return "files";
  if (tool.startsWith("crm_") && !CRM_READS.has(tool)) return "shared-data";
  return null;
}

function browserBlockReason(
  tool: string,
): Extract<CapabilityBlockReason, "payments" | "vault" | "browser-forms"> | null {
  if (BROWSER_PAYMENT_WRITES.has(tool)) return "payments";
  if (BROWSER_VAULT_WRITES.has(tool)) return "vault";
  if (BROWSER_FORM_WRITES.has(tool)) return "browser-forms";
  return null;
}

export function capabilityToolName(namespace: string | null, tool: string): string {
  if (namespace === "openbot_browser") return `openbot_browser.${tool}`;
  if (namespace === null || namespace === "openbot") return `openbot.${tool}`;
  return `${namespace}.${tool}`;
}

export function capabilityDenialText(namespace: string | null, tool: string, tag: TurnCapabilityTag): string {
  const marker = tag === "exp" ? "[EXP]" : "[TEST]";
  return `${capabilityToolName(namespace, tool)} is blocked on a ${marker} turn: a check may read and report, not change production. Hand the change to ${TURN_CAPABILITY_HANDOFF}.`;
}

export function parseCapabilitySwitch(value: string | undefined | null): boolean | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (["1", "on", "true", "yes", "enable", "enabled"].includes(normalized)) return true;
  if (["0", "off", "false", "no", "disable", "disabled"].includes(normalized)) return false;
  return null;
}

const CapabilitySetting = z.object({ enabled: z.boolean().optional() });

export interface CapabilityDenialRow {
  at: string;
  agentId: string;
  threadId: string;
  turnId: string;
  tag: TurnCapabilityTag;
  namespace: string | null;
  tool: string;
  reason: CapabilityBlockReason;
}

interface TurnCapabilityOptions {
  settingPath?: string | null;
  denialLogPath?: string | null;
  env?: NodeJS.ProcessEnv;
  readFile?: (path: string) => string;
  append?: (path: string, line: string) => void;
  now?: () => Date;
}

const TURN_TAG_LIMIT = 512;

export class TurnCapabilityGuard {
  readonly #settingPath: string | null;
  readonly #denialLogPath: string | null;
  readonly #env: NodeJS.ProcessEnv;
  readonly #readFile: (path: string) => string;
  readonly #append: (path: string, line: string) => void;
  readonly #now: () => Date;
  readonly #tags = new Map<string, TurnCapabilityTag>();

  constructor(options: TurnCapabilityOptions = {}) {
    this.#settingPath = options.settingPath ?? null;
    this.#denialLogPath = options.denialLogPath ?? null;
    this.#env = options.env ?? process.env;
    this.#readFile = options.readFile ?? ((path) => readFileSync(path, "utf8"));
    this.#append = options.append ?? ((path, line) => appendFileSync(path, line, "utf8"));
    this.#now = options.now ?? (() => new Date());
  }

  static forUserData(userDataPath: string, options: Omit<TurnCapabilityOptions, "settingPath" | "denialLogPath"> = {}) {
    return new TurnCapabilityGuard({
      ...options,
      settingPath: join(userDataPath, TURN_CAPABILITY_SETTING_FILE),
      denialLogPath: join(userDataPath, TURN_CAPABILITY_DENIAL_LOG),
    });
  }

  noteTurn(turnId: string, text: string): void {
    const tag = turnCapabilityTag(text);
    if (!tag) return;
    this.#tags.delete(turnId);
    this.#tags.set(turnId, tag);
    while (this.#tags.size > TURN_TAG_LIMIT) {
      const oldest = this.#tags.keys().next().value;
      if (oldest === undefined) break;
      this.#tags.delete(oldest);
    }
  }

  endTurn(turnId: string): void {
    this.#tags.delete(turnId);
  }

  tagForTurn(turnId: string): TurnCapabilityTag | null {
    return this.#tags.get(turnId) ?? null;
  }

  enabled(): boolean {
    const fromEnv = parseCapabilitySwitch(this.#env[TURN_CAPABILITY_ENV]);
    if (fromEnv !== null) return fromEnv;
    return this.#settingEnabled() ?? true;
  }

  #settingEnabled(): boolean | null {
    if (!this.#settingPath) return null;
    try {
      const parsed = CapabilitySetting.safeParse(JSON.parse(this.#readFile(this.#settingPath)));
      return parsed.success ? (parsed.data.enabled ?? null) : null;
    } catch {
      return null;
    }
  }

  refuse(input: {
    namespace: string | null;
    tool: string;
    turnId: string;
    agentId: string;
    threadId: string;
  }): string | null {
    const tag = this.#tags.get(input.turnId);
    if (!tag) return null;
    if (!this.enabled()) return null;
    const reason = capabilityBlockReason(input.namespace, input.tool);
    if (!reason) return null;
    this.#record({ ...input, tag, reason });
    return capabilityDenialText(input.namespace, input.tool, tag);
  }

  #record(row: Omit<CapabilityDenialRow, "at">): void {
    if (!this.#denialLogPath) return;
    const denial: CapabilityDenialRow = { at: this.#now().toISOString(), ...row };
    try {
      this.#append(this.#denialLogPath, `${JSON.stringify(denial)}\n`);
    } catch (error) {
      logger.warn("A [TEST]/[EXP] denial could not be recorded.", { tool: row.tool, error: toLogValue(error) });
    }
  }
}
