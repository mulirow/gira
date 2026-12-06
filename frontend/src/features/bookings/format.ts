import { recifeDayKey } from "./date-range";
import { isoToTime } from "./time-of-day";

// Instants are shown in Recife time whatever the browser's zone; day keys ("YYYY-MM-DD") are plain calendar days.
const RECIFE = "America/Recife";
const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: RECIFE, day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: RECIFE, hour: "2-digit", minute: "2-digit" });
const shortDateTimeFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: RECIFE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const accessibleDateFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const blockTitleFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const weekdayShortFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short" });
const monthShortFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "short" });
const monthFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" });

const INVALID = "Data inválida";

const isValid = (date: Date) => !Number.isNaN(date.getTime());
const keyDate = (key: string) => new Date(`${key}T12:00:00Z`);
const dayOf = (key: string) => Number(key.slice(8, 10));
const monthOf = (key: string) => Number(key.slice(5, 7));

export function formatTime(date: Date): string {
  return isValid(date) ? timeFormat.format(date) : INVALID;
}

export function formatShortDateTime(date: Date): string {
  return isValid(date) ? shortDateTimeFormat.format(date) : INVALID;
}

// "segunda-feira, 8 de dezembro de 2030" for a day key.
export function formatAccessibleDay(key: string): string {
  return accessibleDateFormat.format(keyDate(key));
}

// "seg., 8 de dez." (title of a day block).
export function formatDayTitle(key: string): string {
  return blockTitleFormat.format(keyDate(key));
}

// "seg., 8/12" (line of a multi-day booking).
export function formatDayShort(key: string): string {
  return `${weekdayShortFormat.format(keyDate(key))}, ${dayOf(key)}/${monthOf(key)}`;
}

export function formatMonth(year: number, monthIndex: number): string {
  return monthFormat.format(new Date(Date.UTC(year, monthIndex, 15)));
}

// "8 a 9 de dez." or "30 de nov. a 2 de dez." for the first and last day of a period.
export function formatDayRange(first: string, last: string): string {
  const month = (key: string) => monthShortFormat.format(keyDate(key));
  if (first === last) return `${dayOf(first)} de ${month(first)}`;
  if (monthOf(first) === monthOf(last) && first.slice(0, 4) === last.slice(0, 4)) {
    return `${dayOf(first)} a ${dayOf(last)} de ${month(last)}`;
  }
  return `${dayOf(first)} de ${month(first)} a ${dayOf(last)} de ${month(last)}`;
}

// "06/12/2026, 14:00 – 15:00" on the same day; full date and time on both ends otherwise.
export function formatPeriod(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (!isValid(start) || !isValid(end)) return INVALID;
  const full = (date: Date) => `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
  if (recifeDayKey(start) === recifeDayKey(end)) return `${full(start)} – ${timeFormat.format(end)}`;
  return `${full(start)} – ${full(end)}`;
}

// One line of a multi-day booking: "seg., 8/12 22:00–24:00". An end at midnight reads 24:00 of that day.
export function formatDayLine(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const day = isValid(start) ? recifeDayKey(start) : null;
  const from = isoToTime(startsAt);
  const to = isoToTime(endsAt, true);
  if (!day || !from || !to) return INVALID;
  return `${formatDayShort(day)} ${from}–${to}`;
}

export function pluralize(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function formatDateTimeFull(iso: string): string {
  const date = new Date(iso);
  if (!isValid(date)) return INVALID;
  return `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
}
