import type { BookingPeriod } from "./booking.js";

// Booking days are calendar days of the campus (Recife), whatever offset the client sent.
const TIME_ZONE = "America/Recife";
const MAX_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// "YYYY-MM-DD" of the instant in America/Recife.
export function localDayKey(date: Date): string {
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(dayKey: string, days: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export type BookingDaysOutcome =
  | { ok: true; value: BookingPeriod[] }
  | { ok: false; reason: "INVALID_DAYS"; dayIndex: number };

const invalid = (dayIndex: number): BookingDaysOutcome => ({ ok: false, reason: "INVALID_DAYS", dayIndex });

// 1 to 31 consecutive local days, in order. Each day starts and ends on its own local day (an end at
// 00:00 of the next day counts as 24:00), ends after it starts, and the first one starts in the future.
// The day index of the first offending item is returned.
export function validateBookingDays(days: readonly BookingPeriod[], now: Date): BookingDaysOutcome {
  if (days.length === 0) return invalid(0);
  if (days.length > MAX_DAYS) return invalid(MAX_DAYS);

  const firstDay = localDayKey(days[0]!.startsAt);
  for (const [index, { startsAt, endsAt }] of days.entries()) {
    if (endsAt <= startsAt) return invalid(index);
    const startDay = localDayKey(startsAt);
    // One millisecond back: an end at exactly 00:00 belongs to the day that is closing.
    const endDay = localDayKey(new Date(endsAt.getTime() - 1));
    if (startDay !== endDay || startDay !== addDays(firstDay, index)) return invalid(index);
  }
  if (days[0]!.startsAt <= now) return invalid(0);
  return { ok: true, value: [...days] };
}
