import type { MenuComponentProps, MenuComponentRef } from "@expo/ui/community/menu";
import type { Ref } from "react";

export type ChatThreadMenuViewProps = MenuComponentProps & {
  ref?: Ref<MenuComponentRef>;
  premount?: boolean | undefined;
  onOpenMeasured?: ((sample: { durationMs: number; first: boolean }) => void) | undefined;
};
