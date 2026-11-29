import { getPracticeTimeKeyInTimeZone } from "./timezone-utils.js";

const MINUTE_MS = 60_000;
const REMINDER_INTERVAL_MINUTES = 15;
export const REMINDER_INTERVAL_MS = REMINDER_INTERVAL_MINUTES * MINUTE_MS;

export function getReminderWindow(now: Date, timeZone: string) {
  const boundary =
    Math.floor(now.getTime() / REMINDER_INTERVAL_MS) * REMINDER_INTERVAL_MS;
  const datesByTime = new Map<string, string>();
  for (let offset = 0; offset < REMINDER_INTERVAL_MINUTES; offset += 1) {
    const scheduledAt = new Date(boundary - offset * MINUTE_MS);
    const localKey = getPracticeTimeKeyInTimeZone(scheduledAt, timeZone);
    const [hours, minutes] = localKey.slice(11).split("-");
    datesByTime.set(`${hours}:${minutes}`, localKey.slice(0, 10));
  }
  return datesByTime;
}
