import { ArrowDownWideNarrow, Check, ChevronRight, ContextMenu } from "@openbot/ui";
import { For, Show } from "solid-js";
import { useText } from "../../text";
import type { SidebarMenuParts } from "./sidebar-menu-parts";
import { useSidebarScope } from "./sidebar-scope";
import { SIDEBAR_CHAT_ORDER_LABEL, SIDEBAR_CHAT_ORDERS } from "./sidebar-types";

export function SidebarChatOrderSubmenu(props: { menu?: SidebarMenuParts }) {
  const scope = useSidebarScope();
  const { t } = useText();
  const current = () => scope.props.chatOrder ?? "manual";
  const Menu = props.menu ?? ContextMenu;
  return (
    <Menu.Sub>
      <Menu.SubTrigger>
        <ArrowDownWideNarrow class="agent-context-icon size-4" aria-hidden="true" />
        <span>{t("sidebar.order.title")}</span>
        <ChevronRight class="agent-context-submenu-chevron size-4" aria-hidden="true" />
      </Menu.SubTrigger>
      <Menu.Portal>
        <Menu.SubContent
          class="ui-action-menu agent-context-menu agent-context-submenu"
          aria-label={t("sidebar.order.title")}
        >
          <Menu.RadioGroup
            value={current()}
            onChange={(value: string) => {
              const order = SIDEBAR_CHAT_ORDERS.find((candidate) => candidate === value);
              if (order) scope.props.onChatOrderChange?.(order);
            }}
          >
            <For each={SIDEBAR_CHAT_ORDERS}>
              {(order) => (
                <Menu.RadioItem value={order} closeOnSelect>
                  <span class="ui-menu-check" data-checked={current() === order ? "" : undefined} aria-hidden="true">
                    <Show when={current() === order}>
                      <Check />
                    </Show>
                  </span>
                  <span>{t(SIDEBAR_CHAT_ORDER_LABEL[order])}</span>
                </Menu.RadioItem>
              )}
            </For>
          </Menu.RadioGroup>
        </Menu.SubContent>
      </Menu.Portal>
    </Menu.Sub>
  );
}
