const pad = (value: number) => String(value).padStart(2, "0");

// "YYYY-MM-DDTHH:mm" in local time, the format of <input type="datetime-local">.
export function toLocalInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// A datetime-local value is parsed as local time. Empty or invalid input gives null.
export function parseLocalInput(value: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Local input value -> ISO UTC for the API. Null when the value is not a valid date.
export function toUtcIso(value: string): string | null {
  return parseLocalInput(value)?.toISOString() ?? null;
}

export function nextMinute(now: Date): Date {
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setMinutes(next.getMinutes() + 1);
  return next;
}

// The end must be at least one minute after the start; without a start, it follows the form minimum.
export function minimumEnd(startValue: string, minimumStart: string): string {
  const start = parseLocalInput(startValue);
  return start ? toLocalInputValue(new Date(start.getTime() + 60_000)) : minimumStart;
}

// If the start moved to or past the end, the end follows it (start + 1 min).
export function adjustEnd(startValue: string, endValue: string): string {
  const start = parseLocalInput(startValue);
  const end = parseLocalInput(endValue);
  if (!start || !end || end > start) return endValue;
  return minimumEnd(startValue, "");
}

// "YYYY-MM" sent to the API; years outside 2000-2100 are refused (the backend reads "0030" as 1930).
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

export function monthParam(year: number, monthIndex: number): string | null {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return null;
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) return null;
  return `${year}-${pad(monthIndex + 1)}`;
}
