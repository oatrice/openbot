export type ChatRefreshReason = "offline" | "loading";

export interface ChatRefreshPlan {
  surface: "main" | "thread";
  disabledReason?: ChatRefreshReason;
}

export interface ChatRefreshInput {
  threadId?: string | undefined;
  online: boolean;
  loaded: boolean;
  loading: boolean;
  threadLoading: boolean;
}

/** Which chat surface the header refresh button acts on, and why it may be disabled. */
export function chatRefreshPlan(input: ChatRefreshInput): ChatRefreshPlan {
  const surface = input.threadId ? "thread" : "main";
  if (!input.online) return { surface, disabledReason: "offline" };
  if (surface === "thread" ? input.threadLoading : !input.loaded || input.loading)
    return { surface, disabledReason: "loading" };
  return { surface };
}
