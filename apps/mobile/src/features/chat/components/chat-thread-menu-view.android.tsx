import type { ReactElement } from "react";
import { MenuView } from "@/shared/components/menu-view";
import type { ChatThreadMenuViewProps } from "./chat-thread-menu-view-props";

export type { ChatThreadMenuViewProps };

// tsc resolves the platform-neutral menu-view, which has no premount prop; Metro resolves the
// Android file that does. The cast keeps the props contract while the device gets the real prop.
// biome-ignore lint/nursery/noUnsafeTypeAssertion: platform file parity described above.
const SharedMenuView = MenuView as unknown as (props: ChatThreadMenuViewProps) => ReactElement;

export function ChatThreadMenuView(props: ChatThreadMenuViewProps) {
  return (
    <SharedMenuView
      {...props}
      premount={props.premount}
      onOpenMenu={props.onOpenMenu}
      onCloseMenu={props.onCloseMenu}
    />
  );
}
