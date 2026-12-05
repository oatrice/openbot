import { createFormat, translateFor } from "@openbot/i18n";
import { dayMarkerLabel } from "@openbot/ui/features/conversation/chat-day-markers";
import { describe, expect, it } from "vitest";

const format = createFormat("en");
const t = translateFor("en");
const now = new Date(2026, 11, 5, 12, 0);
const options = { now, format, t };

describe("dayMarkerLabel", () => {
  it("shows today with the full date, not only the time", () => {
    const current = new Date(2026, 11, 5, 9, 15);
    const label = dayMarkerLabel(undefined, current.toISOString(), options);

    expect(label).toContain("Today");
    expect(label).toContain(format.date(current, { year: "numeric" }));
    expect(label).toContain(format.date(current, { weekday: "short" }));
    expect(label).not.toBe(format.date(current, { hour: "numeric", minute: "2-digit" }));
  });

  it("shows yesterday with the full date", () => {
    const current = new Date(2026, 11, 4, 9, 15);
    const label = dayMarkerLabel(undefined, current.toISOString(), options);

    expect(label).toContain("Yesterday");
    expect(label).toContain(format.date(current, { year: "numeric" }));
  });

  it("shows the full date for an older day", () => {
    const current = new Date(2025, 11, 31, 23, 0);
    const label = dayMarkerLabel(undefined, current.toISOString(), options);

    expect(label).toBe(
      t("chat.day.date", {
        date: format.date(current, { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
      }),
    );
    expect(label).toContain("2025");
  });

  it("hides the marker inside the same day", () => {
    const previous = new Date(2026, 11, 5, 9, 0);
    const current = new Date(2026, 11, 5, 9, 30);

    expect(dayMarkerLabel(previous.toISOString(), current.toISOString(), options)).toBeNull();
  });

  it("shows only the time for a long gap inside the same day", () => {
    const previous = new Date(2026, 11, 5, 8, 0);
    const current = new Date(2026, 11, 5, 10, 0);
    const label = dayMarkerLabel(previous.toISOString(), current.toISOString(), {
      ...options,
      gapMs: 60 * 60 * 1000,
    });

    expect(label).toBe(format.date(current, { hour: "numeric", minute: "2-digit" }));
    expect(label).not.toContain("2026");
  });

  it("returns no label for an invalid time", () => {
    expect(dayMarkerLabel(undefined, "not-a-date", options)).toBeNull();
  });
});
