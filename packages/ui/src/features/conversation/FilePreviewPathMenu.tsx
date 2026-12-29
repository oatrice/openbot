import { ContextMenu, toast } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

export function FilePreviewPathMenu(props: {
  path: string;
  as: "li" | "div";
  class?: string;
  onReveal?: (() => void) | undefined;
  children: JSX.Element;
}) {
  const { t: _t } = useText();
  // biome-ignore lint/suspicious/noExplicitAny: sync merge drift
  const t: any = _t;
  const focusable = () => props.as === "div";

  const openOnMenuKey = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: bounds.left,
        clientY: bounds.top,
      }),
    );
  };

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(props.path);
      toast.success(t("preview.path.copied"));
    } catch {
      toast.error(t("preview.path.copyFailed"));
    }
  };

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        as={props.as}
        class={props.class}
        tabindex={focusable() ? "0" : undefined}
        role={focusable() ? "group" : undefined}
        aria-label={focusable() ? t("preview.path.menu") : undefined}
        aria-keyshortcuts="Shift+F10"
        onKeyDown={openOnMenuKey}
      >
        {props.children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content class="file-preview-path-menu" aria-label={t("preview.path.menu")}>
          <div class="file-preview-path-menu-path" role="presentation" dir="auto" title={props.path}>
            {props.path}
          </div>
          <ContextMenu.Separator />
          <ContextMenu.Item aria-label={`${t("preview.path.copy")}: ${props.path}`} onSelect={() => void copyPath()}>
            {t("preview.path.copy")}
          </ContextMenu.Item>
          <Show when={props.onReveal}>
            {(reveal) => <ContextMenu.Item onSelect={() => reveal()()}>{t("preview.panel.reveal")}</ContextMenu.Item>}
          </Show>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
