import { isSettingLinkId, settingLinkItemType } from "@openbot/contracts/ipc";
import { DEFAULT_GENERAL_SETTINGS } from "@openbot/ui/features/settings/app-settings";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setChatTimestamps, useChatTimestamps } from "../../chat-timestamps-preference";
import { LayoutProvider } from "../../layout";
import { PlatformProvider } from "../../platform";
import { SettingsGeneralTab } from "./SettingsGeneralTab";
import { appSettingLinkTarget } from "./setting-link-targets";

const appInfo = { name: "OpenBot", version: "test", platform: "darwin" as const, variant: "production" as const };

function renderGeneralTab() {
  const onUpdateSetting = vi.fn();
  render(() => (
    <PlatformProvider appInfo={appInfo}>
      <LayoutProvider>
        <SettingsGeneralTab
          part="general"
          value={DEFAULT_GENERAL_SETTINGS}
          platform="darwin"
          variant="production"
          selectMount={undefined}
          onUpdateSetting={onUpdateSetting}
          onUpdateSettings={vi.fn()}
          chatColor={null}
          onSetChatColor={async () => undefined}
        />
      </LayoutProvider>
    </PlatformProvider>
  ));
  return onUpdateSetting;
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, "openbot", {
    configurable: true,
    value: {
      listExternalLinkBrowsers: async () => ({ defaultBrowser: null, browsers: [] }),
    },
  });
  setChatTimestamps(true);
  flush();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Settings → General message timestamps", () => {
  it("shows the switch on by default and toggles the preference without reload", () => {
    renderGeneralTab();
    const toggle = screen.getByRole("switch", { name: "Message timestamps" });

    expect(toggle.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(toggle);
    flush();

    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(window.localStorage.getItem("openbot:chat-timestamps")).toBe("false");
    expect(useChatTimestamps()()).toBe(false);

    fireEvent.click(toggle);
    flush();

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(window.localStorage.getItem("openbot:chat-timestamps")).toBe("true");
    expect(useChatTimestamps()()).toBe(true);
  });

  it("is a valid setting-link target on the general tab", () => {
    expect(isSettingLinkId("general.chat-timestamps")).toBe(true);
    expect(settingLinkItemType("general.chat-timestamps")).toBe("setting-link:general.chat-timestamps");
    expect(appSettingLinkTarget("general.chat-timestamps", "darwin")).toEqual({
      tab: "general",
      row: "settings.chatTimestamps.title",
    });
  });
});
