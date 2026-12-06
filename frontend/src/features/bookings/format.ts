const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const shortDateTimeFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const accessibleDateFormat = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const monthFormat = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });

const INVALID = "Data inválida";

export function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const isValid = (date: Date) => !Number.isNaN(date.getTime());

export function formatTime(date: Date): string {
  return isValid(date) ? timeFormat.format(date) : INVALID;
}

export function formatShortDateTime(date: Date): string {
  return isValid(date) ? shortDateTimeFormat.format(date) : INVALID;
}

export function formatAccessibleDate(date: Date): string {
  return isValid(date) ? accessibleDateFormat.format(date) : INVALID;
}

export function formatMonth(date: Date): string {
  return isValid(date) ? monthFormat.format(date) : INVALID;
}

// "06/12/2026, 14:00 – 15:00" on the same local day; full date and time on both ends otherwise.
export function formatPeriod(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (!isValid(start) || !isValid(end)) return INVALID;
  const full = (date: Date) => `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
  if (dayKey(start) === dayKey(end)) return `${full(start)} – ${timeFormat.format(end)}`;
  return `${full(start)} – ${full(end)}`;
}

export function pluralize(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function formatDateTimeFull(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return INVALID;
  return `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
}
