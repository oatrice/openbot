import {
  SIDEBAR_PEOPLE_SECTION_ID,
  SIDEBAR_UNASSIGNED_SECTION_ID,
  type SidebarLayoutSnapshot,
} from "@openbot/contracts/ipc";
import type { AgentProfile } from "@openbot/ui/data";
import type { SidebarAgentState, SidebarProps } from "@openbot/ui/features/sidebar/sidebar-types";
import { createSidebarDataStore } from "@openbot/ui/features/sidebar/stores/data-store";
import { describe, expect, it, vi } from "vitest";

function agent(id: string, name: string): AgentProfile {
  return {
    id,
    name,
    title: "",
    description: "",
    notifications: true,
    provider: "codex",
    model: "gpt-5.5",
    reasoningEffort: "medium",
    threadId: `${id}-thread`,
    workspacePath: `/tmp/${id}`,
    avatarSeed: id,
    avatarHue: null,
    avatarUrl: null,
    time: "",
    preview: "",
  };
}

const alpha = agent("alpha", "Alpha");
const bravo = agent("bravo", "Bravo");
const charlie = agent("charlie", "Charlie");

const layout: SidebarLayoutSnapshot = {
  revision: 3,
  sections: [
    { id: "one", name: "One" },
    { id: "two", name: "Two" },
  ],
  order: [SIDEBAR_PEOPLE_SECTION_ID, "one", "two", SIDEBAR_UNASSIGNED_SECTION_ID],
  agentAssignments: { alpha: "one", bravo: "one", charlie: "two" },
  agentOrder: ["alpha", "bravo", "charlie"],
};

function props(
  agentStates: Record<string, SidebarAgentState>,
  pinnedItems: SidebarProps["pinnedItems"] = [],
): SidebarProps {
  return {
    serverName: "Local",
    agents: [alpha, bravo, charlie],
    activeAgentId: "",
    people: [],
    directThreads: [],
    activeDirectMemberId: null,
    agentStates,
    agentMoods: {},
    layout,
    chatOrder: "working-first",
    collapsedSectionIds: [],
    onMutateLayout: async () => undefined,
    onToggleSection: () => undefined,
    pinnedItems,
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
  };
}

function store(agentStates: Record<string, SidebarAgentState>, pinnedItems: SidebarProps["pinnedItems"] = []) {
  return createSidebarDataStore({
    props: props(agentStates, pinnedItems),
    dragActive: () => false,
    pointerInList: () => false,
  });
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

describe("working-first sidebar order", () => {
  it("puts a working agent at the top of its own section only", () => {
    const sidebar = store({ bravo: { kind: "working" }, charlie: { kind: "working" } });
    expect(ids(sidebar.filteredChatsBySection().get("one") ?? [])).toEqual(["bravo", "alpha"]);
    expect(ids(sidebar.filteredChatsBySection().get("two") ?? [])).toEqual(["charlie"]);
  });

  it("restores the layout order when the agent stops working", () => {
    expect(ids(store({}).filteredChatsBySection().get("one") ?? [])).toEqual(["alpha", "bravo"]);
  });

  it("does not reorder on an unread or responded mark", () => {
    const sidebar = store({ bravo: { kind: "unread", count: 2 }, alpha: { kind: "responded" } });
    expect(ids(sidebar.filteredChatsBySection().get("one") ?? [])).toEqual(["alpha", "bravo"]);
  });

  it("counts a running routine as working", () => {
    const sidebar = store({ bravo: { kind: "routine", phase: "running", count: 1 } });
    expect(ids(sidebar.filteredChatsBySection().get("one") ?? [])).toEqual(["bravo", "alpha"]);
  });

  it("keeps a pinned agent out of the section order", () => {
    const sidebar = store({ bravo: { kind: "working" } }, [{ kind: "agent", id: "alpha" }]);
    expect(sidebar.resolvedPinnedItems().map((item) => item.chat.id)).toEqual(["alpha"]);
    expect(ids(sidebar.filteredChatsBySection().get("one") ?? [])).toEqual(["bravo"]);
  });

  it("does not reorder sections when an agent works", () => {
    expect(store({ charlie: { kind: "working" } }).visibleSectionIds()).toEqual(store({}).visibleSectionIds());
    expect(store({ charlie: { kind: "working" } }).visibleSectionIds()).toEqual(["one", "two"]);
  });

  it("logs the effective order, states and sections", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    try {
      const sidebar = store({
        bravo: { kind: "working" },
        charlie: { kind: "waiting", reason: "question", detail: null },
      });
      sidebar.filteredChats();
      const entry = debug.mock.calls.find((call) => call[0] === "[sidebar-order] working-first");
      expect(entry).toBeDefined();
      expect(entry?.[1]).toMatchObject({
        chatOrder: "working-first",
        workingIds: ["bravo"],
        inputIds: ["alpha", "bravo"],
        outputIds: ["bravo", "alpha"],
        orderChanged: true,
      });
      expect(entry?.[1]).toMatchObject({
        chats: expect.arrayContaining([
          expect.objectContaining({
            id: "charlie",
            stateKind: "waiting",
            agentWorks: false,
            sectionId: "two",
            inSortedList: false,
          }),
        ]),
      });
    } finally {
      debug.mockRestore();
    }
  });

  it("logs a pinned working agent that the order cannot move", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    try {
      const sidebar = store({ bravo: { kind: "working" } }, [{ kind: "agent", id: "alpha" }]);
      sidebar.filteredChats();
      const entry = debug.mock.calls.find((call) => call[0] === "[sidebar-order] working-first");
      expect(entry).toBeDefined();
      expect(entry?.[1]).toMatchObject({
        workingIds: ["bravo"],
        inputIds: ["bravo", "charlie"],
        outputIds: ["bravo", "charlie"],
        orderChanged: false,
        chats: expect.arrayContaining([
          expect.objectContaining({ id: "alpha", pinned: true, inSortedList: false, sectionId: "one" }),
        ]),
      });
    } finally {
      debug.mockRestore();
    }
  });
});
