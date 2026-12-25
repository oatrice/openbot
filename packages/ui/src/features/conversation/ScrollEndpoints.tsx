import { Button } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { Show } from "solid-js";
import { badgeCountLabel, scrollEndpointsAvailable } from "./scroll-navigation";

export interface ScrollEndpointsProps {
  enabled: boolean;
  lastScroll: number;
  atLatest: boolean;
  atTop: boolean;
  newMessageCount?: number;
  onJumpToLatest?: () => void;
  onJumpToOldest?: () => void;
}

/** Explicit top/bottom controls, shared by the chat timeline and the thread view. */
export function ScrollEndpoints(props: ScrollEndpointsProps) {
  const { t: _t } = useText();
  // biome-ignore lint/suspicious/noExplicitAny: sync merge drift
  const t: any = _t;
  const count = () => props.newMessageCount ?? 0;
  const shown = () => scrollEndpointsAvailable(props.enabled, props.lastScroll) && (!props.atTop || !props.atLatest);
  const badgeShown = () => props.enabled && count() > 0 && !props.atLatest;
  const latestLabel = () =>
    count() > 0 ? t("chat.newMessages.jump", { count: count() }) : t("chat.scrollRail.goLatest");
  return (
    <Show when={shown()}>
      <div class="chat-scroll-endpoints">
        <Show when={!props.atTop}>
          <Button
            variant="ghost"
            type="button"
            class="chat-scroll-endpoints-button"
            aria-label={t("chat.scrollRail.goOldest")}
            data-cuelume-tap="navigate"
            onClick={() => props.onJumpToOldest?.()}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 20V6m-6 6 6-6 6 6" />
            </svg>
          </Button>
        </Show>
        <Show when={!props.atLatest}>
          <div class="chat-scroll-endpoints-latest">
            <Button
              variant="ghost"
              type="button"
              class="chat-scroll-endpoints-button"
              aria-label={latestLabel()}
              data-cuelume-tap="navigate"
              onClick={() => props.onJumpToLatest?.()}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M12 4v14m-6-6 6 6 6-6" />
              </svg>
            </Button>
            <Show when={badgeShown()}>
              <span class="chat-scroll-endpoints-badge" aria-hidden="true">
                {badgeCountLabel(count())}
              </span>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}
