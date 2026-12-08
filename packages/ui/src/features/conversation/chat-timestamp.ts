import type { AppFormat } from "@openbot/i18n";
import { currentText } from "../../text";

export function formatChatTimestamp(date: Date, format: AppFormat = currentText().format): string {
  const today = new Date();
  const isToday =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  return format.date(
    date,
    isToday ? { hour: "2-digit", minute: "2-digit" } : { dateStyle: "medium", timeStyle: "short" },
  );
}

export function formatChatClockTime(date: Date, format: AppFormat = currentText().format): string {
  if (Number.isNaN(date.getTime())) return "";
  return format.date(date, { hour: "numeric", minute: "2-digit" });
}
