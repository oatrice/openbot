import type { AgentBackupModels } from "@openbot/contracts/ipc";
import { BackupModelsPage } from "@openbot/ui/features/conversation/BackupModels";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORY_AGENT_STATUS, STORY_MODELS } from "../../preview/fixtures";

afterEach(cleanup);

const OWN = { provider: "claude", model: "claude-sonnet-5" } as const;
const EXISTING: AgentBackupModels = {
  automatic: false,
  order: [{ provider: "codex", model: "gpt-6-luna" }],
};

function renderPage(onChange: (next: AgentBackupModels | null) => void) {
  return render(() => (
    <BackupModelsPage
      agentName="Chief"
      ownModel="Claude Sonnet 5"
      own={OWN}
      value={EXISTING}
      source={{ modelOptions: STORY_MODELS, providers: STORY_AGENT_STATUS.providers }}
      picker={{
        agentStatus: STORY_AGENT_STATUS,
        modelOptions: STORY_MODELS,
        followedEffort: "medium",
      }}
      onChange={onChange}
    />
  ));
}

describe("BackupModelsPage add picker", () => {
  it("opens the provider rail, hides excluded models, and appends the picked choice", async () => {
    const onChange = vi.fn();
    renderPage(onChange);

    fireEvent.click(screen.getByRole("button", { name: /Add backup model/u }));

    const railNames = () =>
      screen.queryAllByRole("tab").map((tab) => tab.getAttribute("aria-label") ?? tab.textContent ?? "");
    await waitFor(() => expect(railNames().join(" ")).toMatch(/claude/iu));
    expect(railNames().join(" ")).toMatch(/chatgpt|codex/iu);
    const optionNames = screen.getAllByRole("option").map((option) => option.textContent ?? "");
    // The agent's own main model and the already-added backup model stay excluded.
    expect(optionNames.join(" ")).not.toContain("Claude Sonnet 5");
    expect(optionNames.join(" ")).not.toContain("GPT-6 Luna");
    expect(optionNames.join(" ")).toContain("GPT-5.6 Terra");

    fireEvent.click(screen.getByRole("option", { name: /GPT-5\.6 Terra/u }));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith({
      automatic: false,
      order: [
        { provider: "codex", model: "gpt-6-luna" },
        { provider: "codex", model: "gpt-5.6-terra" },
      ],
    });
  });

  it("falls back to the flat search list when no picker data is present", async () => {
    render(() => (
      <BackupModelsPage
        agentName="Chief"
        ownModel="Claude Sonnet 5"
        own={OWN}
        value={EXISTING}
        source={{ modelOptions: STORY_MODELS, providers: STORY_AGENT_STATUS.providers }}
        onChange={vi.fn()}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: /Add backup model/u }));
    expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
  });
});
