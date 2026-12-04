import { Button, Spinner } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, Show } from "solid-js";

export const CONVERSATION_LOAD_STATUS_DELAY_MS = 180;

export interface ConversationLoadStatusProps {
  loading: boolean;
  error?: string | null | undefined;
  onRetry?: (() => void) | undefined;
  class?: string | undefined;
}

export function ConversationLoadStatus(props: ConversationLoadStatusProps) {
  const { t } = useText();
  const [delayed, setDelayed] = createSignal(false);
  createEffect(
    () => props.loading,
    (loading) => {
      if (!loading) {
        setDelayed(false);
        return;
      }
      const timer = setTimeout(() => setDelayed(true), CONVERSATION_LOAD_STATUS_DELAY_MS);
      return () => clearTimeout(timer);
    },
  );
  return (
    <Show
      when={props.error}
      fallback={
        <Show when={props.loading && delayed()}>
          <div class={["conversation-load-status", props.class]} role="status" aria-live="polite" aria-atomic="true">
            <Spinner size="sm" />
            <span>{t("conversation.direct.loading")}</span>
          </div>
        </Show>
      }
    >
      {(error) => (
        <div class={["conversation-load-status", props.class]} role="alert">
          <span>{error()}</span>
          <Show when={props.onRetry}>
            {(retry) => (
              <Button type="button" variant="ghost" size="xs" onClick={() => retry()()}>
                {t("common.retry")}
              </Button>
            )}
          </Show>
        </div>
      )}
    </Show>
  );
}
