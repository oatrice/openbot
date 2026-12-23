import { MenuView } from "@/shared/components/menu-view";
import type { ChatThreadMenuViewProps } from "./chat-thread-menu-view-props";

export type { ChatThreadMenuViewProps };

// iOS and web use the platform menu as-is. The Android file owns the premount path.
export function ChatThreadMenuView({ premount: _premount, ...props }: ChatThreadMenuViewProps) {
  return <MenuView {...props} />;
}
