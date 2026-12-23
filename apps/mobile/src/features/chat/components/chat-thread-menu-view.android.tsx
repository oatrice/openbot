import { MenuView } from "@/shared/components/menu-view";
import type { ChatThreadMenuViewProps } from "./chat-thread-menu-view-props";

export type { ChatThreadMenuViewProps };

// The shared MenuView props carry premount, so tsc and Metro agree without a cast.
export function ChatThreadMenuView(props: ChatThreadMenuViewProps) {
  return (
    <MenuView {...props} premount={props.premount} onOpenMenu={props.onOpenMenu} onCloseMenu={props.onCloseMenu} />
  );
}
