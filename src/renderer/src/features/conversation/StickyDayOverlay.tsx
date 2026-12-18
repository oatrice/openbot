import { Portal } from "@solidjs/web";
import { Show } from "solid-js";

export interface StickyDayFrame {
  left: number;
  top: number;
  width: number;
}

export function measureStickyDayFrame(panel: HTMLElement, scroller: HTMLElement): StickyDayFrame {
  const panelRect = panel.getBoundingClientRect();
  const scrollerRect = scroller.getBoundingClientRect();
  const header = panel.querySelector<HTMLElement>(":scope > .conversation-header");
  const headerBottom = header ? header.getBoundingClientRect().bottom : panelRect.top;
  return {
    left: scrollerRect.left - panelRect.left,
    top: Math.max(scrollerRect.top, headerBottom) - panelRect.top,
    width: scroller.clientWidth || scrollerRect.width,
  };
}

export function StickyDayOverlay(props: {
  mount: HTMLElement | undefined;
  label: string | null;
  frame: StickyDayFrame | null;
}) {
  return (
    <Show when={props.mount}>
      {(mount) => (
        <Show when={props.label}>
          {(label) => (
            <Show when={props.frame}>
              {(frame) => (
                <Portal mount={mount()}>
                  <div
                    class="chat-sticky-day"
                    aria-hidden="true"
                    style={{
                      left: `${frame().left}px`,
                      top: `${frame().top}px`,
                      width: `${frame().width}px`,
                    }}
                  >
                    <span>{label()}</span>
                  </div>
                </Portal>
              )}
            </Show>
          )}
        </Show>
      )}
    </Show>
  );
}
