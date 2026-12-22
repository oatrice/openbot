import { Bot, CheckCheck, DropdownMenu, Ellipsis, FolderPlus, Hash } from "@openbot/ui";
import { Show } from "solid-js";
import { useText } from "../../text";
import { SidebarChatOrderSubmenu } from "./SidebarChatOrderSubmenu";
import type { SidebarMenuParts } from "./sidebar-menu-parts";
import { useSidebarScope } from "./sidebar-scope";
import type { SidebarProps } from "./sidebar-types";

export function sidebarActionsAvailable(props: SidebarProps, layoutMutable: boolean): boolean {
  return (
    props.createSupported !== false ||
    props.onCreateChannel !== undefined ||
    layoutMutable ||
    props.onMarkAllRead !== undefined ||
    props.onChatOrderChange !== undefined ||
    props.onToggleArchivedChannels !== undefined
  );
}

export function SidebarActionsMenuItems(props: { menu: SidebarMenuParts }) {
  const { layoutMutable, props: sidebar, startCreateSection } = useSidebarScope();
  const { t } = useText();
  const { Item } = props.menu;
  return (
    <>
      <Show when={sidebar.createSupported !== false}>
        <Item onSelect={() => sidebar.onCreateAgent()}>
          <Bot class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("sidebar.new.agent")}</span>
        </Item>
      </Show>
      <Show when={sidebar.onCreateChannel}>
        <Item onSelect={() => sidebar.onCreateChannel?.()}>
          <Hash class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("sidebar.new.channel")}</span>
        </Item>
      </Show>
      <Show when={layoutMutable()}>
        <Item onSelectAfterClose={() => startCreateSection()}>
          <FolderPlus class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("sidebar.new.section")}</span>
        </Item>
      </Show>
      <Show when={sidebar.onMarkAllRead}>
        <Item disabled={!sidebar.hasUnread} onSelect={() => sidebar.onMarkAllRead?.()}>
          <CheckCheck class="agent-context-icon size-4" aria-hidden="true" />
          <span>{t("sidebar.markAllRead")}</span>
        </Item>
      </Show>
      <Show when={sidebar.onChatOrderChange}>
        <SidebarChatOrderSubmenu menu={props.menu} />
      </Show>
      <Show when={sidebar.onToggleArchivedChannels}>
        <Item onSelect={() => sidebar.onToggleArchivedChannels?.()}>
          {sidebar.showingArchivedChannels ? t("sidebar.deletedChannels.hide") : t("sidebar.deletedChannels.title")}
        </Item>
      </Show>
    </>
  );
}

export function SidebarActionsMenuButton() {
  const scope = useSidebarScope();
  const { t } = useText();
  return (
    <Show when={!scope.props.compact && sidebarActionsAvailable(scope.props, scope.layoutMutable())}>
      <DropdownMenu.Root placement="bottom-end" gutter={4}>
        <DropdownMenu.Trigger
          class="sidebar-icon-button no-drag"
          aria-label={t("sidebar.nav.actions")}
          title={t("sidebar.nav.actions")}
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content class="agent-context-menu" aria-label={t("sidebar.nav.actions")}>
            <SidebarActionsMenuItems menu={DropdownMenu} />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </Show>
  );
}
