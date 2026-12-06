// Pure calendar-day rules. Days are plain "YYYY-MM-DD" keys; the app works in Recife time (UTC-3, no DST).
export type DayRange = { start: string | null; end: string | null };

export const EMPTY_RANGE: DayRange = { start: null, end: null };
export const MAX_RANGE_DAYS = 31;

const RECIFE_OFFSET_MS = -3 * 60 * 60 * 1000;
const pad = (value: number) => String(value).padStart(2, "0");

function keyOfUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function utcDateOfKey(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

export function addDays(key: string, amount: number): string {
  const date = utcDateOfKey(key);
  date.setUTCDate(date.getUTCDate() + amount);
  return keyOfUtcDate(date);
}

// Day of an instant in Recife time. Invalid dates give null.
export function recifeDayKey(date: Date): string | null {
  if (Number.isNaN(date.getTime())) return null;
  return keyOfUtcDate(new Date(date.getTime() + RECIFE_OFFSET_MS));
}

export function monthKey(year: number, monthIndex: number, day = 1): string {
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
}

export function partsOfKey(key: string): { year: number; monthIndex: number; day: number } {
  const date = utcDateOfKey(key);
  return { year: date.getUTCFullYear(), monthIndex: date.getUTCMonth(), day: date.getUTCDate() };
}

export function weekdayOfKey(key: string): number {
  return utcDateOfKey(key).getUTCDay();
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

// Click rules: a start alone is already a 1-day period. A later day extends it, the same day changes
// nothing, an earlier day restarts, and a click on a multi-day period starts over.
export function selectDay(range: DayRange, key: string): DayRange {
  if (!range.start || range.end) return { start: key, end: null };
  if (key === range.start) return range;
  if (key < range.start) return { start: key, end: null };
  return { start: range.start, end: key };
}

// With only a start, days beyond start + 30 are out; past days are always out.
export function isDayDisabled(key: string, range: DayRange, today: string): boolean {
  if (key < today) return true;
  return Boolean(range.start && !range.end && key > addDays(range.start, MAX_RANGE_DAYS - 1));
}

// The days of the period, in order: a start alone is 1 day; no start means no days.
export function rangeDays(range: DayRange): string[] {
  if (!range.start) return [];
  if (!range.end) return [range.start];
  if (range.end < range.start) return [];
  const days: string[] = [];
  for (let day = range.start; day <= range.end && days.length < MAX_RANGE_DAYS; day = addDays(day, 1)) days.push(day);
  return days;
}

// The range shown while the mouse moves and only the start is set.
export function previewRange(range: DayRange, hovered: string | null): DayRange {
  if (!range.start || range.end || !hovered || hovered <= range.start) return range;
  return { start: range.start, end: hovered };
}

export function isInRange(key: string, range: DayRange): boolean {
  return Boolean(range.start && key >= range.start && key <= (range.end ?? range.start));
}

// Distinct months (at most 2) whose bookings are needed: the period's months first, then the displayed one.
export function monthsToFetch(range: DayRange, shown: { year: number; monthIndex: number }) {
  const keys = [range.start, range.end, monthKey(shown.year, shown.monthIndex)].filter((key): key is string => Boolean(key));
  const months: { year: number; monthIndex: number }[] = [];
  for (const key of keys) {
    const { year, monthIndex } = partsOfKey(key);
    if (!months.some((month) => month.year === year && month.monthIndex === monthIndex)) months.push({ year, monthIndex });
  }
  return months.slice(0, 2);
}

// A booking touches a day when it starts on or before it and ends after the day starts.
export function bookingTouchesDay(booking: { startsAt: string; endsAt: string }, key: string): boolean {
  const start = recifeDayKey(new Date(booking.startsAt));
  const end = recifeDayKey(new Date(Date.parse(booking.endsAt) - 1));
  return Boolean(start && end && start <= key && key <= end);
}
