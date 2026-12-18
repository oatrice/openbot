import { cleanup, render, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeepLinkBridge } from "./deep-link-navigation";

const mocks = vi.hoisted(() => ({
  onDeepLinkOpened: vi.fn(),
  takePendingDeepLink: vi.fn(),
  selectServer: vi.fn(),
  setPendingAgentSelection: vi.fn(),
  setPendingThreadSelection: vi.fn(),
  setPendingChannelSelection: vi.fn(),
  setPendingMessageSelection: vi.fn(),
  activeServerId: "srv-1",
}));

vi.mock("../../app-port", () => ({
  appPort: () => ({
    onDeepLinkOpened: mocks.onDeepLinkOpened,
    takePendingDeepLink: mocks.takePendingDeepLink,
  }),
}));
vi.mock("../servers/server-selection", () => ({ useServerSelection: () => ({ selectServer: mocks.selectServer }) }));
vi.mock("../servers/server-switch", () => ({
  useServerSwitch: () => ({
    setPendingAgentSelection: mocks.setPendingAgentSelection,
    setPendingThreadSelection: mocks.setPendingThreadSelection,
    setPendingChannelSelection: mocks.setPendingChannelSelection,
    setPendingMessageSelection: mocks.setPendingMessageSelection,
  }),
}));
vi.mock("../servers/servers-context", () => ({
  useServers: () => ({ activeServerId: () => mocks.activeServerId }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("DeepLinkBridge", () => {
  it("applies a conversation link and ignores a duplicate within two seconds", async () => {
    let listener: ((link: { kind: "chat"; agentId: string }) => void) | undefined;
    mocks.onDeepLinkOpened.mockImplementation((callback: (link: { kind: "chat"; agentId: string }) => void) => {
      listener = callback;
      return () => undefined;
    });
    mocks.takePendingDeepLink.mockResolvedValue(null);
    render(() => <DeepLinkBridge />);
    await waitFor(() => expect(listener).toBeDefined());

    listener?.({ kind: "chat", agentId: "agent-duplicate" });
    listener?.({ kind: "chat", agentId: "agent-duplicate" });

    await waitFor(() => expect(mocks.setPendingAgentSelection).toHaveBeenCalledTimes(1));
    expect(mocks.setPendingAgentSelection).toHaveBeenCalledWith("agent-duplicate");
  });

  it("consumes a pending OS deep link on launch", async () => {
    mocks.onDeepLinkOpened.mockReturnValue(() => undefined);
    mocks.takePendingDeepLink.mockResolvedValue({ kind: "agent", agentId: "agent-pending" });
    render(() => <DeepLinkBridge />);

    await waitFor(() => expect(mocks.setPendingAgentSelection).toHaveBeenCalledWith("agent-pending"));
    expect(mocks.takePendingDeepLink).toHaveBeenCalledTimes(1);
  });

  it("switches server before applying a link for another server", async () => {
    let listener: ((link: { kind: "chat"; agentId: string; serverId: string }) => void) | undefined;
    mocks.onDeepLinkOpened.mockImplementation(
      (callback: (link: { kind: "chat"; agentId: string; serverId: string }) => void) => {
        listener = callback;
        return () => undefined;
      },
    );
    mocks.takePendingDeepLink.mockResolvedValue(null);
    mocks.selectServer.mockResolvedValue(true);
    render(() => <DeepLinkBridge />);
    await waitFor(() => expect(listener).toBeDefined());

    listener?.({ kind: "chat", agentId: "agent-remote", serverId: "srv-2" });

    await waitFor(() => expect(mocks.selectServer).toHaveBeenCalledWith("srv-2"));
    expect(mocks.setPendingAgentSelection).toHaveBeenCalledWith("agent-remote");
  });

  it("does not apply a link when server switching fails", async () => {
    let listener: ((link: { kind: "chat"; agentId: string; serverId: string }) => void) | undefined;
    mocks.onDeepLinkOpened.mockImplementation(
      (callback: (link: { kind: "chat"; agentId: string; serverId: string }) => void) => {
        listener = callback;
        return () => undefined;
      },
    );
    mocks.takePendingDeepLink.mockResolvedValue(null);
    mocks.selectServer.mockResolvedValue(false);
    render(() => <DeepLinkBridge />);
    await waitFor(() => expect(listener).toBeDefined());

    listener?.({ kind: "chat", agentId: "agent-blocked", serverId: "srv-3" });

    await waitFor(() => expect(mocks.selectServer).toHaveBeenCalledWith("srv-3"));
    expect(mocks.setPendingAgentSelection).not.toHaveBeenCalled();
  });
});
