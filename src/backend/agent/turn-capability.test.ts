import { describe, expect, it } from "vitest";
import {
  capabilityBlockReason,
  capabilityDenialText,
  parseCapabilitySwitch,
  TURN_CAPABILITY_ENV,
  TURN_CAPABILITY_HANDOFF,
  TurnCapabilityGuard,
  turnCapabilityTag,
} from "./turn-capability";

function guard(
  options: { env?: Record<string, string | undefined>; setting?: string | null; settingThrows?: boolean } = {},
) {
  const denied: string[] = [];
  const instance = new TurnCapabilityGuard({
    settingPath: "/tmp/openbot/turn-capability.json",
    denialLogPath: "/tmp/openbot/turn-capability-denials.jsonl",
    env: options.env ?? {},
    readFile: () => {
      if (options.settingThrows) throw new Error("unreadable");
      return options.setting ?? "{}";
    },
    append: (_path, line) => denied.push(line),
    now: () => new Date("2026-12-08T10:00:00.000Z"),
  });
  return { instance, denied };
}

const call = {
  namespace: "openbot" as const,
  turnId: "turn-1",
  agentId: "agent-1",
  threadId: "thread-1",
};

describe("turnCapabilityTag", () => {
  it("reads the first line after trimming", () => {
    expect(turnCapabilityTag("[TEST] check the deploy")).toBe("test");
    expect(turnCapabilityTag("  \n\t[EXP] try the restore\nmore text")).toBe("exp");
    expect(turnCapabilityTag("\uFEFF[TEST] window")).toBe("test");
  });

  it("fails open on an unknown tag form", () => {
    expect(turnCapabilityTag("[TESTING] the form")).toBeNull();
    expect(turnCapabilityTag("[TEST]x the form")).toBeNull();
    expect(turnCapabilityTag("[CHECK] the form")).toBeNull();
    expect(turnCapabilityTag("[test] lower case")).toBeNull();
    expect(turnCapabilityTag("please [TEST] this")).toBeNull();
    expect(turnCapabilityTag("")).toBeNull();
  });
});

describe("capabilityBlockReason", () => {
  it("blocks every write the card names", () => {
    for (const tool of [
      "execute_data",
      "delete_table",
      "remember",
      "create_routine",
      "update_routine",
      "create_agent",
      "update_agents",
      "send_message",
      "messaging_post",
      "save_api_key",
      "organize_library",
      "publish_site",
    ])
      expect(capabilityBlockReason("openbot", tool), tool).not.toBeNull();
  });

  it("leaves reads and reports alone", () => {
    for (const tool of [
      "query_data",
      "list_tables",
      "history_search",
      "list_routines",
      "list_agents",
      "web_search",
      "ask_user",
      "dashboard",
      "attach_files_to_response",
      "show_setting",
    ])
      expect(capabilityBlockReason("openbot", tool), tool).toBeNull();
  });

  it("blocks browser submissions, payments and vault writes only", () => {
    expect(capabilityBlockReason("openbot_browser", "press")).toBe("browser-forms");
    expect(capabilityBlockReason("openbot_browser", "submit_secret")).toBe("browser-forms");
    expect(capabilityBlockReason("openbot_browser", "fill_card")).toBe("payments");
    expect(capabilityBlockReason("openbot_browser", "save_vault_item")).toBe("vault");
    expect(capabilityBlockReason("openbot_browser", "snapshot")).toBeNull();
    expect(capabilityBlockReason("openbot_browser", "click")).toBeNull();
    expect(capabilityBlockReason("openbot_browser", "navigate")).toBeNull();
  });

  it("names the tool and the sandbox agent in the refusal", () => {
    const text = capabilityDenialText("openbot", "create_routine", "test");
    expect(text).toContain("openbot.create_routine");
    expect(text).toContain(TURN_CAPABILITY_HANDOFF);
    expect(text).toContain("[TEST]");
  });
});

describe("TurnCapabilityGuard", () => {
  it("leaves an untagged turn unchanged (N-1 client)", () => {
    const { instance, denied } = guard();
    instance.noteTurn("turn-1", "just do the work");
    expect(instance.refuse({ ...call, tool: "create_routine" })).toBeNull();
    expect(denied).toHaveLength(0);
  });

  it("refuses and records one row per refused call", () => {
    const { instance, denied } = guard();
    instance.noteTurn("turn-1", "[TEST] save three dummy keys");
    expect(instance.refuse({ ...call, tool: "save_api_key" })).toContain("openbot.save_api_key");
    expect(instance.refuse({ ...call, tool: "send_message" })).toContain("openbot.send_message");
    expect(denied).toHaveLength(2);
    const row = JSON.parse(denied[0] ?? "{}");
    expect(row).toMatchObject({
      agentId: "agent-1",
      threadId: "thread-1",
      turnId: "turn-1",
      tag: "test",
      tool: "save_api_key",
      reason: "vault",
    });
  });

  it("still allows reads, shell and reports on a tagged turn", () => {
    const { instance, denied } = guard();
    instance.noteTurn("turn-1", "[EXP] check it");
    expect(instance.refuse({ ...call, tool: "query_data" })).toBeNull();
    expect(instance.refuse({ ...call, tool: "ask_user" })).toBeNull();
    expect(instance.refuse({ ...call, tool: "dashboard" })).toBeNull();
    expect(denied).toHaveLength(0);
  });

  it("stops applying when the turn ends", () => {
    const { instance } = guard();
    instance.noteTurn("turn-1", "[TEST] once");
    instance.endTurn("turn-1");
    expect(instance.refuse({ ...call, tool: "save_api_key" })).toBeNull();
  });

  it("honours the env kill switch without a restart", () => {
    const { instance, denied } = guard({ env: { [TURN_CAPABILITY_ENV]: "off" } });
    instance.noteTurn("turn-1", "[TEST] check");
    expect(instance.refuse({ ...call, tool: "send_message" })).toBeNull();
    expect(denied).toHaveLength(0);
    expect(parseCapabilitySwitch("0")).toBe(false);
    expect(parseCapabilitySwitch("nonsense")).toBeNull();
  });

  it("honours the setting kill switch", () => {
    const { instance } = guard({ setting: '{"enabled":false}' });
    instance.noteTurn("turn-1", "[TEST] check");
    expect(instance.enabled()).toBe(false);
    expect(instance.refuse({ ...call, tool: "send_message" })).toBeNull();
  });

  it("keeps the guard on when the setting cannot be read", () => {
    const { instance } = guard({ settingThrows: true });
    instance.noteTurn("turn-1", "[TEST] check");
    expect(instance.enabled()).toBe(true);
  });

  it("keeps one tag per turn and never borrows another turn's", () => {
    const { instance } = guard();
    instance.noteTurn("turn-1", "[TEST] one");
    instance.noteTurn("turn-2", "normal work");
    expect(instance.tagForTurn("turn-1")).toBe("test");
    expect(instance.refuse({ ...call, turnId: "turn-2", tool: "send_message" })).toBeNull();
  });
});
