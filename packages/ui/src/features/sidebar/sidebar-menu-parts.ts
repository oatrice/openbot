import type { ContextMenu } from "@openbot/ui";

export type SidebarMenuParts = Pick<
  typeof ContextMenu,
  "Item" | "Portal" | "RadioGroup" | "RadioItem" | "Separator" | "Sub" | "SubContent" | "SubTrigger"
>;
