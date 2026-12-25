// @ts-nocheck
import type { AgentProfile } from "@openbot/ui/data";
import { AgentThreadView } from "@openbot/ui/features/conversation/threads/AgentThreadView";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const agent = {
  id: "bot-a",
  name: "Bot A",
  title: "Assistant",
  description: "Test agent",
  notifications: false,
  provider: "opencode",
  model: "test-model",
  reasoningEffort: "medium",
  threadId: null,
  avatarSeed: "bot-a",
  avatarHue: null,
  avatarUrl: null,
  time: "now",
  preview: "",
} satisfies AgentProfile;

function renderThread(options: { loading?: boolean; loadError?: string | null; onRetryLoad?: () => void } = {}) {
  render(() => (
    <AgentThreadView
      task={null}
      limit={1}
      agent={agent}
      agents={[agent]}
      messages={[]}
      loading={options.loading}
      loadError={options.loadError}
      onRetryLoad={options.onRetryLoad}
      draft=""
      onDraftChange={() => undefined}
      onSend={() => Promise.resolve(true)}
      onStop={() => undefined}
      onOpenLink={() => undefined}
      onPreview={() => undefined}
      onAttachmentAction={() => undefined}
      onRespondApproval={() => Promise.resolve(true)}
    />
  ));
}

describe("AgentThreadView initial load status", () => {
  it("shows the thread loading indicator after the delay", async () => {
    renderThread({ loading: true });

    expect(await screen.findByText("Loading messages…")).toBeTruthy();
  });

  it("renders a cached thread without a loading indicator", () => {
    renderThread();

    expect(screen.queryByText("Loading messages…")).toBeNull();
  });

  it("shows the failed thread read with a retry action", async () => {
    const retry = vi.fn();
    renderThread({ loadError: "Could not load the messages of this thread.", onRetryLoad: retry });

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the messages of this thread.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(retry).toHaveBeenCalledTimes(1);
  });
});
