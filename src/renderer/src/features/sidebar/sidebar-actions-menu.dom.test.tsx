import {
  SIDEBAR_PEOPLE_SECTION_ID,
  SIDEBAR_UNASSIGNED_SECTION_ID,
  type SidebarLayoutSnapshot,
} from "@openbot/contracts/ipc";
import type { AgentProfile } from "@openbot/ui/data";
import { Sidebar } from "@openbot/ui/features/sidebar/Sidebar";
import type { SidebarProps } from "@openbot/ui/features/sidebar/sidebar-types";
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

function agent(index: number): AgentProfile {
  return {
    id: `agent-${index}`,
    name: `Agent ${index}`,
    title: "",
    description: "",
    notifications: true,
    provider: "codex",
    model: "gpt-5.5",
    reasoningEffort: "medium",
    threadId: `agent-${index}-thread`,
    workspacePath: `/tmp/agent-${index}`,
    avatarSeed: `agent-${index}`,
    avatarHue: null,
    avatarUrl: null,
    time: "",
    preview: "",
  };
}

function longAgentList(): AgentProfile[] {
  return Array.from({ length: 40 }, (_, index) => agent(index));
}

function layout(agents: AgentProfile[]): SidebarLayoutSnapshot {
  return {
    revision: 1,
    sections: [{ id: "one", name: "One" }],
    order: [SIDEBAR_PEOPLE_SECTION_ID, "one", SIDEBAR_UNASSIGNED_SECTION_ID],
    agentAssignments: Object.fromEntries(agents.map((entry) => [entry.id, "one"])),
    agentOrder: agents.map((entry) => entry.id),
  };
}

function sidebarProps(overrides: Partial<SidebarProps> = {}): SidebarProps {
  const agents = overrides.agents ?? longAgentList();
  return {
    serverName: "Local",
    agents,
    activeAgentId: "",
    people: [],
    directThreads: [],
    activeDirectMemberId: null,
    agentStates: {},
    agentMoods: {},
    layout: layout(agents),
    collapsedSectionIds: [],
    onMutateLayout: async () => undefined,
    onToggleSection: () => undefined,
    pinnedItems: [],
    peopleOrder: [],
    onPin: () => undefined,
    onUnpin: () => undefined,
    onReorderPinned: () => undefined,
    onReorderPeople: () => undefined,
    onSelectAgent: () => undefined,
    onSelectPerson: () => undefined,
    onCreateAgent: () => undefined,
    onEditAgent: () => undefined,
    onDeleteAgent: async () => undefined,
    compact: false,
    onExpand: () => undefined,
    onOpenSearch: () => undefined,
    onOpenMarketplace: () => undefined,
    onCollapse: () => undefined,
    onPreloadDirectConversation: undefined,
    ...overrides,
  };
}

function renderSidebar(overrides: Partial<SidebarProps> = {}): void {
  render(() => <Sidebar {...sidebarProps(overrides)} />);
}

async function openActionsMenu(): Promise<HTMLElement> {
  const button = screen.getByRole("button", { name: "Sidebar actions" });
  fireEvent.pointerDown(button);
  fireEvent.pointerUp(button);
  return screen.findByRole("menuitem", { name: "Mark all as read" });
}

describe("sidebar actions menu", () => {
  it("keeps the actions button outside the scrollable chat list", () => {
    renderSidebar();

    const button = screen.getByRole("button", { name: "Sidebar actions" });
    const list = screen.getByRole("navigation", { name: "Chat list" });

    expect(list.contains(button)).toBe(false);
    expect(button.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens Mark all as read from the topbar button with a long list", async () => {
    const markAllRead = vi.fn();
    renderSidebar({ onMarkAllRead: markAllRead, hasUnread: true });

    const item = await openActionsMenu();
    fireEvent.pointerDown(item);
    fireEvent.pointerUp(item);

    await waitFor(() => expect(markAllRead).toHaveBeenCalledTimes(1));
  });

  it("opens the same menu from the keyboard", async () => {
    renderSidebar({ onMarkAllRead: vi.fn(), hasUnread: true });

    const button = screen.getByRole("button", { name: "Sidebar actions" });
    button.focus();
    fireEvent.keyDown(button, { key: "ArrowDown" });

    expect(await screen.findByRole("menuitem", { name: "Mark all as read" })).toBeTruthy();
  });

  it("keeps the menu on the free area below the list", async () => {
    renderSidebar({ onMarkAllRead: vi.fn(), hasUnread: true });

    fireEvent.contextMenu(screen.getByLabelText("Sidebar free area"));

    expect(await screen.findByRole("menuitem", { name: "Mark all as read" })).toBeTruthy();
  });

  it("keeps the agent row menu separate from the sidebar menu", async () => {
    renderSidebar();

    fireEvent.contextMenu(screen.getByRole("button", { name: /^Agent 0\./u }));

    expect(await screen.findByRole("menuitem", { name: "Edit agent" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Mark all as read" })).toBeNull();
  });

  it("disables Mark all as read when nothing is unread", async () => {
    renderSidebar({ onMarkAllRead: vi.fn(), hasUnread: false });

    const item = await openActionsMenu();

    expect(item.getAttribute("aria-disabled")).toBe("true");
  });
});
