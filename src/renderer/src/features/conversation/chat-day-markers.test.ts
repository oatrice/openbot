// @ts-nocheck
import { createFormat, translateFor } from "@openbot/i18n";
import { dayMarkerLabel } from "@openbot/ui/features/conversation/chat-day-markers";
import { describe, expect, it } from "vitest";

const format = createFormat("en");
const t = translateFor("en");
const now = new Date(2026, 11, 5, 12, 0);
const options = { now, format, t };

function marker(locale: "th" | "de" | "zh", current: Date, previous?: string) {
  return dayMarkerLabel(previous, current.toISOString(), {
    now,
    format: createFormat(locale),
    t: translateFor(locale),
  });
}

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

  it("returns no label for an invalid time", () => {
    expect(dayMarkerLabel(undefined, "not-a-date", options)).toBeNull();
  });
});

describe("dayMarkerLabel in translated locales", () => {
  const older = new Date(2025, 11, 31, 23, 0);

  it.each(["th", "de", "zh"] as const)("shows the date once for an older day in %s", (locale) => {
    const date = createFormat(locale).date(older, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const label = marker(locale, older);
    expect(label).toBe(date);
    expect(label).not.toContain(`${date} ${date}`);
  });

  it("keeps the separator in Thai today and yesterday labels", () => {
    const today = new Date(2026, 11, 5, 9, 15);
    const yesterday = new Date(2026, 11, 4, 9, 15);
    const format = createFormat("th");
    const todayDate = format.date(today, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const yesterdayDate = format.date(yesterday, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    expect(marker("th", today)).toBe(`วันนี้ · ${todayDate}`);
    expect(marker("th", yesterday)).toBe(`เมื่อวาน · ${yesterdayDate}`);
  });

  it("restores Thai fork labels for thread tabs, changed files, scroll rail and timestamps", () => {
    const th = translateFor("th");
    expect(th("conversation.threads.markUnread")).toBe("ทำเครื่องหมายว่ายังไม่อ่าน");
    expect(th("conversation.sidePanel.closeAll")).toBe("ปิดแท็บทั้งหมด");
    expect(th("chat.scrollRail.goLatest")).toBe("ไปยังข้อความล่าสุด");
    expect(th("chat.files.changed", { count: 2 })).toBe("ไฟล์ที่เปลี่ยน: 2");
    expect(th("chat.files.kind.add")).toBe("สร้าง");
    expect(th("settings.chatTimestamps.title")).toBeTruthy();
    expect(th("chat.forward.title")).toBe("ส่งต่อข้อความ");
  });
});
