import type { MobileAnalytics, MobileAnalyticsScope } from "./analytics-core";

export type ConversationEntry = "chat" | "thread";

interface Visit {
  scope: MobileAnalyticsScope;
  started: number;
  readableAt: number | null;
  frameRequested: boolean;
  reported: boolean;
  entry: ConversationEntry;
}

export class MobileConversationAnalytics {
  private visit: Visit | null = null;
  constructor(private readonly analytics: MobileAnalytics) {}

  update(visible: boolean, readable: boolean, failed: boolean, entry: ConversationEntry = "chat"): void {
    if (!visible) {
      this.visit = null;
      return;
    }
    this.visit ??= {
      scope: this.analytics.scope(),
      started: performance.now(),
      readableAt: null,
      frameRequested: false,
      reported: false,
      entry,
    };
    if (this.visit.reported) return;
    if (failed) {
      this.report(false);
      return;
    }
    if (!readable) return;
    this.visit.readableAt ??= performance.now();
    if (this.visit.frameRequested) return;
    this.visit.frameRequested = true;
    requestAnimationFrame(() => this.report(true));
  }

  private report(readable: boolean): void {
    const visit = this.visit;
    if (!visit || visit.reported) return;
    visit.reported = true;
    const now = performance.now();
    this.visit = null;
    visit.scope.track("conversation_opened", {
      result: readable ? "succeeded" : "failed",
      duration_ms: now - visit.started,
      ...(visit.readableAt === null
        ? {}
        : { server_ms: visit.readableAt - visit.started, paint_ms: now - visit.readableAt }),
      ...(readable ? {} : { failure_code: "load_failed" }),
      entry: visit.entry,
    });
  }
}
