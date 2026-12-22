import { Button, ContextMenu } from "@openbot/ui";
import { For, Show } from "solid-js";
import { useText } from "../../text";
import { SidebarActionsMenuItems, sidebarActionsAvailable } from "./SidebarActionsMenu";
import { SidebarChannelRow } from "./SidebarChannelRow";
import { SidebarEmptyState } from "./SidebarEmptyState";
import { SidebarHiddenGroup } from "./SidebarHiddenGroup";
import { SidebarPinnedGroup } from "./SidebarPinnedGroup";
import { SidebarSectionAction } from "./SidebarSectionEditor";
import { SidebarSectionList } from "./SidebarSectionList";
import { SidebarUnreadGroup, SidebarWaitingGroup } from "./SidebarWaitingGroup";
import { SIDEBAR_NO_LIST_FILTER } from "./sidebar-list-filter";
import { useSidebarScope } from "./sidebar-scope";

export function SidebarNav() {
  const {
    draggingKind,
    dropSidebarNativeDrag,
    filteredChats,
    orderedPeople,
    handleListDragLeave,
    layoutMutable,
    listFiltered,
    pending,
    props,
    reorderAnnouncement,
    resolvedPinnedItems,
    scrollFades,
    setAgentListElement,
    setListFilter,
    shownPeople,
    unreadChats,
    updateSidebarNativeDrag,
    userHiddenAgentList,
    waitingChats,
  } = useSidebarScope();
  const { t } = useText();
  const noChatShows = () =>
    resolvedPinnedItems().length === 0 &&
    waitingChats().length === 0 &&
    unreadChats().length === 0 &&
    filteredChats().length === 0;
  return (
    <nav
      ref={setAgentListElement}
      aria-label={t("sidebar.nav.label")}
      class={["agent-list", scrollFades.classes()]}
      style={{ "--agent-list-stuck-height": `${scrollFades.stuckHeight()}px` }}
      data-sidebar-dragging={draggingKind()}
      onDragOver={updateSidebarNativeDrag}
      onDragLeave={handleListDragLeave}
      onDrop={dropSidebarNativeDrag}
      onScroll={scrollFades.measure}
    >
      <div ref={scrollFades.watch} class="agent-list-content">
        <Show when={listFiltered() && noChatShows() && (props.showPeople === false || shownPeople().length === 0)}>
          <div class="sidebar-filter-empty">
            <p class="empty-search">{t("sidebar.filter.noMatch")}</p>
            <Button variant="secondary" size="sm" onClick={() => setListFilter(SIDEBAR_NO_LIST_FILTER)}>
              {t("sidebar.filter.clear")}
            </Button>
          </div>
        </Show>
        <Show
          when={
            !listFiltered() &&
            noChatShows() &&
            userHiddenAgentList().length === 0 &&
            (props.showPeople === false || orderedPeople().length === 0) &&
            pending.sectionEditor?.target.kind !== "create"
          }
        >
          <SidebarEmptyState />
        </Show>
        <SidebarPinnedGroup />
        <SidebarWaitingGroup />
        <SidebarUnreadGroup />
        <SidebarSectionList />
        <SidebarHiddenGroup />
        <Show when={props.showingArchivedChannels}>
          <section class="sidebar-chat-group sidebar-section" aria-label={t("sidebar.deletedChannels.title")}>
            <h2 class="sidebar-section-name">{t("sidebar.deletedChannels.title")}</h2>
            <For each={props.deletedChannels} fallback={<p>{t("sidebar.deletedChannels.empty")}</p>}>
              {(channel) => <SidebarChannelRow channel={channel} />}
            </For>
          </section>
        </Show>
        <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {reorderAnnouncement()}
        </span>
      </div>
      <Show when={sidebarActionsAvailable(props, layoutMutable())}>
        <ContextMenu.Root modal={false}>
          <ContextMenu.Trigger class="sidebar-list-context-trigger" aria-label={t("sidebar.nav.freeArea")} />
          <ContextMenu.Portal>
            <ContextMenu.Content class="agent-context-menu" aria-label={t("sidebar.nav.actions")}>
              <SidebarActionsMenuItems menu={ContextMenu} />
            </ContextMenu.Content>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      </Show>
    </nav>
  );
}
