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
};

export function MenuView({ onOpenMeasured: _onOpenMeasured, ...props }: MenuViewProps) {
  return <NativeMenuView {...props} />;
}
