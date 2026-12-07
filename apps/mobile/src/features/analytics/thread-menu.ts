export const THREAD_MENU_EVENT_CAP = 20;

export type ThreadMenuBucket = "0" | "1-5" | "6-20" | "21+";

export function threadMenuBucket(threads: number): ThreadMenuBucket {
  if (threads <= 0) return "0";
  if (threads <= 5) return "1-5";
  if (threads <= 20) return "6-20";
  return "21+";
}

export interface ThreadMenuSample {
  durationMs: number;
  first: boolean;
  threads: number;
}

export type ThreadMenuProperties = {
  duration_ms: number;
  opened: "first" | "repeat";
  threads: ThreadMenuBucket;
};

/** At most 20 menu events per app session; a chatty user must not flood the pipeline. */
export function createThreadMenuReporter(
  track: (name: "thread_menu_opened", properties: ThreadMenuProperties) => void,
): (sample: ThreadMenuSample) => boolean {
  let sent = 0;
  return (sample) => {
    if (sent >= THREAD_MENU_EVENT_CAP) return false;
    sent += 1;
    track("thread_menu_opened", {
      duration_ms: Math.max(0, Math.round(sample.durationMs)),
      opened: sample.first ? "first" : "repeat",
      threads: threadMenuBucket(sample.threads),
    });
    return true;
  };
}
