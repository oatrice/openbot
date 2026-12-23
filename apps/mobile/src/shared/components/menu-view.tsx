import {
  type MenuAction,
  type MenuComponentProps,
  type MenuComponentRef,
  MenuView as NativeMenuView,
} from "@expo/ui/community/menu";
import type { Ref } from "react";

export type { MenuAction, MenuComponentRef };

export type MenuViewProps = MenuComponentProps & {
  ref?: Ref<MenuComponentRef>;
  onOpenMeasured?: ((sample: { durationMs: number; first: boolean }) => void) | undefined;
  /** Android pre-mounts the menu; the platform menu here has no open hook to measure. */
  premount?: boolean | undefined;
};

export function MenuView({ onOpenMeasured: _onOpenMeasured, premount: _premount, ...props }: MenuViewProps) {
  return <NativeMenuView {...props} />;
}
