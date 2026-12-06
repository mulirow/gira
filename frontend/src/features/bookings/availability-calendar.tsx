import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAvailability, type AvailabilityBooking } from "./api";
import {
  addDays,
  bookingTouchesDay,
  daysInMonth,
  EMPTY_RANGE,
  isDayDisabled,
  isInRange,
  monthKey,
  monthsToFetch,
  partsOfKey,
  previewRange,
  rangeDays,
  recifeDayKey,
  selectDay,
  weekdayOfKey,
  type DayRange,
} from "./date-range";
import { formatAccessibleDay, formatDayRange, formatMonth, formatShortDateTime, formatTime, pluralize } from "./format";
import { MAX_YEAR, MIN_YEAR } from "./period";
import { BOOKING_STATUS_LABELS } from "./status-labels";

const WEEK_DAYS = [
  { short: "Dom", full: "domingo" },
  { short: "Seg", full: "segunda-feira" },
  { short: "Ter", full: "terça-feira" },
  { short: "Qua", full: "quarta-feira" },
  { short: "Qui", full: "quinta-feira" },
  { short: "Sex", full: "sexta-feira" },
  { short: "Sáb", full: "sábado" },
];

const emptyDay = "Nenhuma reserva pendente ou aprovada neste dia.";

function moveByMonths(key: string, amount: number): string {
  const { year, monthIndex, day } = partsOfKey(key);
  const target = new Date(Date.UTC(year, monthIndex + amount, 1));
  const [targetYear, targetMonth] = [target.getUTCFullYear(), target.getUTCMonth()];
  return monthKey(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)));
}

function describeCounts(bookings: AvailabilityBooking[]) {
  const pending = bookings.filter((booking) => booking.status === "PENDING").length;
  const approved = bookings.filter((booking) => booking.status === "APPROVED").length;
  return `${pluralize(bookings.length, "reserva", "reservas")}: ${pluralize(pending, "pendente", "pendentes")} e ${pluralize(approved, "aprovada", "aprovadas")}.`;
}

function periodState(key: string, range: DayRange): string {
  if (key === range.start) return range.end ? ", início do período" : ", início e fim do período (1 dia)";
  if (key === range.end) return ", fim do período";
  return isInRange(key, range) ? ", no período" : "";
}

type CalendarProps = {
  resourceId: string;
  range: DayRange;
  onRangeChange: (range: DayRange) => void;
};

// The period is chosen here (first click starts, second ends). Shows only start, end and status of each booking.
export function AvailabilityCalendar({ resourceId, range, onRangeChange }: CalendarProps) {
  const uid = useId();
  const todayKey = recifeDayKey(new Date()) ?? "";
  const [shown, setShown] = useState(() => {
    const { year, monthIndex } = partsOfKey(range.start ?? todayKey);
    return { year, monthIndex };
  });
  const [focused, setFocused] = useState(range.start ?? todayKey);
  const [hovered, setHovered] = useState<string | null>(null);
  const dayButtons = useRef(new Map<string, HTMLButtonElement>());
  const shouldFocus = useRef(false);

  // Hover and focus only move the preview/focus; the requests depend on the period and the shown month.
  const [first, second] = monthsToFetch(range, shown);
  const firstMonth = useAvailability(resourceId, first?.year ?? shown.year, first?.monthIndex ?? shown.monthIndex);
  const secondMonth = useAvailability(resourceId, second?.year ?? shown.year, second?.monthIndex ?? shown.monthIndex, Boolean(second));
  // A booking that crosses the month boundary comes in both responses; two active bookings never share a slot.
  const bookings = [...new Map(
    [...(firstMonth.data ?? []), ...(second ? (secondMonth.data ?? []) : [])].map((booking) => [`${booking.startsAt}|${booking.endsAt}|${booking.status}`, booking]),
  ).values()];
  const loading = firstMonth.isPending || Boolean(second && secondMonth.isPending);
  const loadError = firstMonth.isError || Boolean(second && secondMonth.isError);

  useEffect(() => {
    if (!shouldFocus.current) return;
    dayButtons.current.get(focused)?.focus();
    shouldFocus.current = false;
  }, [shown, focused]);

  const { year, monthIndex } = shown;
  const firstWeekday = weekdayOfKey(monthKey(year, monthIndex));
  const monthDays = daysInMonth(year, monthIndex);
  const weekCount = Math.ceil((firstWeekday + monthDays) / 7);
  const visible = previewRange(range, hovered);
  const bookingsOf = (key: string) => bookings.filter((booking) => bookingTouchesDay(booking, key));

  // Years outside 2000-2100 are never requested (the backend would misread them).
  function moveFocus(key: string) {
    const target = partsOfKey(key);
    if (target.year < MIN_YEAR || target.year > MAX_YEAR) return false;
    setShown({ year: target.year, monthIndex: target.monthIndex });
    setFocused(key);
    return true;
  }

  function chooseDay(key: string) {
    if (isDayDisabled(key, range, todayKey)) return;
    setFocused(key);
    setHovered(null);
    onRangeChange(selectDay(range, key));
  }

  function onDayKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, key: string) {
    const { shiftKey } = event;
    const targets: Record<string, string> = {
      ArrowLeft: addDays(key, -1),
      ArrowRight: addDays(key, 1),
      ArrowUp: addDays(key, -7),
      ArrowDown: addDays(key, 7),
      Home: addDays(key, -weekdayOfKey(key)),
      End: addDays(key, 6 - weekdayOfKey(key)),
      PageUp: moveByMonths(key, shiftKey ? -12 : -1),
      PageDown: moveByMonths(key, shiftKey ? 12 : 1),
    };
    const target = targets[event.key];
    if (!target) return;
    event.preventDefault();
    shouldFocus.current = moveFocus(target);
  }

  const days = range.start ? rangeDays(range) : [focused];
  const periodLabel = range.start ? formatDayRange(range.start, range.end ?? range.start) : null;
  const listedBookings = days.flatMap(bookingsOf);
  const announcement = loading
    ? "Carregando reservas."
    : loadError
      ? "Não foi possível carregar as reservas."
      : periodLabel
        ? `Período de ${periodLabel}, ${pluralize(days.length, "dia", "dias")}. ${describeCounts(listedBookings)}`
        : `${formatAccessibleDay(days[0] ?? focused)}. ${describeCounts(listedBookings)}`;

  const headingId = `${uid}-heading`;
  const stepMonth = (amount: number) => moveFocus(monthKey(year, monthIndex + amount));

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="font-semibold">
          Período e reservas existentes
        </h2>
        <div role="group" aria-label="Navegação entre meses" className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" className="size-9" aria-label="Mês anterior" onClick={() => stepMonth(-1)}>
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <p aria-live="polite" className="min-w-32 text-center text-sm font-medium capitalize">
            {formatMonth(year, monthIndex)}
          </p>
          <Button type="button" variant="outline" size="icon" className="size-9" aria-label="Próximo mês" onClick={() => stepMonth(1)}>
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div role="group" aria-label="Legenda do calendário" className="flex gap-4">
          <span className="flex items-center gap-1">
            <i className="size-2 rounded-full border border-amber-600 bg-amber-300" aria-hidden="true" /> Pendente
          </span>
          <span className="flex items-center gap-1">
            <i className="size-2 rounded-full bg-emerald-700" aria-hidden="true" /> Aprovada
          </span>
        </div>
        <Button type="button" variant="ghost" size="sm" disabled={!range.start} onClick={() => onRangeChange(EMPTY_RANGE)}>
          Limpar datas
        </Button>
      </div>

      <p id={`${uid}-instructions`} className="sr-only">
        Escolha o primeiro dia e depois o último dia do período. Use as setas para navegar entre os dias, Home e End para ir ao início ou fim da semana, e Page Up ou Page Down para mudar de mês. Shift mais Page Up ou Page Down muda de ano.
      </p>
      <div role="grid" aria-labelledby={headingId} aria-describedby={`${uid}-instructions`} className="space-y-1">
        <div role="row" className="grid grid-cols-7 text-center text-xs text-muted-foreground">
          {WEEK_DAYS.map((day) => (
            <span role="columnheader" aria-label={day.full} key={day.short}>
              {day.short}
            </span>
          ))}
        </div>
        {Array.from({ length: weekCount }, (_, week) => (
          <div role="row" className="grid grid-cols-7" key={week}>
            {Array.from({ length: 7 }, (_, weekday) => {
              const day = week * 7 + weekday - firstWeekday + 1;
              if (day < 1 || day > monthDays) {
                return <div role="gridcell" aria-disabled="true" key={`empty-${weekday}`} />;
              }
              const key = monthKey(year, monthIndex, day);
              const dayBookings = bookingsOf(key);
              const disabled = isDayDisabled(key, range, todayKey);
              const inPeriod = isInRange(key, visible);
              const isStart = key === visible.start;
              const isEnd = key === (visible.end ?? visible.start);
              const isToday = key === todayKey;
              return (
                <div role="gridcell" aria-selected={isInRange(key, range)} key={key} className={cn("py-0.5", inPeriod && "bg-accent", isStart && "rounded-l-md", isEnd && "rounded-r-md")}>
                  <button
                    ref={(element) => {
                      if (element) dayButtons.current.set(key, element);
                      else dayButtons.current.delete(key);
                    }}
                    type="button"
                    tabIndex={key === focused ? 0 : -1}
                    aria-disabled={disabled}
                    aria-label={`${formatAccessibleDay(key)}${isToday ? ", hoje" : ""}${periodState(key, range)}. ${describeCounts(dayBookings)}`}
                    aria-current={isToday ? "date" : undefined}
                    className={cn(
                      "flex h-11 w-full flex-col items-center justify-center rounded-md border border-transparent text-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                      !disabled && "hover:bg-accent",
                      disabled && "cursor-not-allowed text-muted-foreground/50",
                      isToday && "font-bold",
                      (isStart || isEnd) && "bg-foreground text-background hover:bg-foreground",
                    )}
                    onClick={() => chooseDay(key)}
                    onMouseEnter={() => setHovered(key)}
                    onMouseLeave={() => setHovered(null)}
                    onKeyDown={(event) => onDayKeyDown(event, key)}
                  >
                    <span aria-hidden="true">{day}</span>
                    {dayBookings.length > 0 && (
                      <span className="flex items-center gap-0.5" aria-hidden="true">
                        {dayBookings.slice(0, 3).map((booking, index) => (
                          <i
                            key={`${booking.startsAt}-${index}`}
                            className={cn(
                              "size-1.5 rounded-full",
                              booking.status === "PENDING" ? "border border-amber-600 bg-amber-300" : "bg-emerald-700",
                            )}
                          />
                        ))}
                        {dayBookings.length > 3 && <small className="text-[10px]">+{dayBookings.length - 3}</small>}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>

      <div aria-busy={loading} className="space-y-3">
        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando reservas...</p>
        ) : loadError ? (
          <p className="text-sm text-destructive">Não foi possível carregar as reservas desta sala.</p>
        ) : (
          days.map((key) => <DayBookings key={key} dayKey={key} bookings={bookingsOf(key)} />)
        )}
      </div>
    </section>
  );
}

function DayBookings({ dayKey, bookings }: { dayKey: string; bookings: AvailabilityBooking[] }) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">{formatAccessibleDay(dayKey)}</h3>
      {bookings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyDay}</p>
      ) : (
        <ul className="grid gap-1 text-sm">
          {bookings.map((booking, index) => {
            const start = new Date(booking.startsAt);
            const end = new Date(booking.endsAt);
            const interval =
              recifeDayKey(start) !== recifeDayKey(end)
                ? `${formatShortDateTime(start)} – ${formatShortDateTime(end)}`
                : `${formatTime(start)} – ${formatTime(end)}`;
            return (
              <li key={`${booking.startsAt}-${index}`} className="flex items-center justify-between gap-2">
                <time>{interval}</time>
                <span>{BOOKING_STATUS_LABELS[booking.status]}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
