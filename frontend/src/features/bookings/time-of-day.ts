import { addDays, recifeDayKey } from "./date-range";

const START_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const END_PATTERN = /^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/;

// Typing: ASCII digits only, at most 4, with ":" after the hour ("1430" -> "14:30").
export function maskTime(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

// On blur: "9" and "09" become "09:00"; anything else is left for the validation.
export function normalizeTime(value: string): string {
  return /^[0-9]{1,2}$/.test(value) ? `${value.padStart(2, "0")}:00` : value;
}

export const START_ERRORS = { empty: "Informe o início.", format: "Use o formato HH:mm." };
export const END_ERRORS = { empty: "Informe o término.", format: "Use o formato HH:mm." };
export const ORDER_ERROR = "O término deve ser depois do início.";
export const FUTURE_ERROR = "O início deve ser no futuro.";

function minutes(value: string): number {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

// "2030-02-01" + "24:00" is 2030-02-02 00:00 in Recife. Null when anything is malformed.
export function toIso(day: string, time: string): string | null {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) || !END_PATTERN.test(time)) return null;
  const date = time === "24:00" ? addDays(day, 1) : day;
  const instant = new Date(`${date}T${time === "24:00" ? "00:00" : time}:00-03:00`);
  // Dates that overflow (2030-02-30) roll into the next month: the round trip catches them.
  return recifeDayKey(instant) === date ? instant.toISOString() : null;
}

export type DayTimeErrors = { start?: string; end?: string };

// Validates one day: strict formats, end after start, and a future start when the day is today.
export function validateDayTimes(day: string, start: string, end: string, now: Date): DayTimeErrors {
  const errors: DayTimeErrors = {};
  if (!start) errors.start = START_ERRORS.empty;
  else if (!START_PATTERN.test(start)) errors.start = START_ERRORS.format;
  if (!end) errors.end = END_ERRORS.empty;
  else if (!END_PATTERN.test(end) || end === "00:00") errors.end = END_ERRORS.format;
  if (errors.start || errors.end) return errors;
  if (minutes(end === "24:00" ? "24:00" : end) <= minutes(start)) errors.end = ORDER_ERROR;
  else if (day === recifeDayKey(now) && Date.parse(toIso(day, start) ?? "") <= now.getTime()) errors.start = FUTURE_ERROR;
  return errors;
}

// ISO -> "HH:mm" in Recife time. With `asEnd`, midnight reads as 24:00.
export function isoToTime(iso: string, asEnd = false): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const local = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const time = `${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}`;
  return asEnd && time === "00:00" ? "24:00" : time;
}
