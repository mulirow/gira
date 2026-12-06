import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAvailability, type AvailabilityBooking } from "./api";
import { dayKey, formatAccessibleDate, formatMonth, formatShortDateTime, formatTime, pluralize } from "./format";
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

function moveByMonths(date: Date, amount: number) {
  const target = new Date(date.getFullYear(), date.getMonth() + amount, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(date.getDate(), lastDay));
  return target;
}

function countByStatus(bookings: AvailabilityBooking[]) {
  const pending = bookings.filter((booking) => booking.status === "PENDING").length;
  return { pending, approved: bookings.filter((booking) => booking.status === "APPROVED").length };
}

function describeCounts(bookings: AvailabilityBooking[]) {
  const { pending, approved } = countByStatus(bookings);
  return `${pluralize(bookings.length, "reserva", "reservas")}: ${pluralize(pending, "pendente", "pendentes")} e ${pluralize(approved, "aprovada", "aprovadas")}.`;
}

// Shows only start, end and status of each booking (the API has no requester here).
export function AvailabilityCalendar({ resourceId }: { resourceId: string }) {
  const uid = useId();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()));
  const dayButtons = useRef(new Map<string, HTMLButtonElement>());
  const shouldFocus = useRef(false);

  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const availability = useAvailability(resourceId, year, monthIndex);
  const bookings = availability.data ?? [];
  const loading = availability.isPending;
  const loadError = availability.isError;

  useEffect(() => {
    if (!shouldFocus.current) return;
    dayButtons.current.get(selectedDay)?.focus();
    shouldFocus.current = false;
  }, [month, selectedDay]);

  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const weekCount = Math.ceil((firstWeekday + daysInMonth) / 7);

  function bookingsForDay(date: Date) {
    const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const endOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    return bookings.filter((booking) => new Date(booking.startsAt) < endOfDay && new Date(booking.endsAt) > startOfDay);
  }

  const selectedDate = new Date(`${selectedDay}T00:00:00`);
  const selectedBookings = bookingsForDay(selectedDate);

  function selectDate(date: Date) {
    // Years outside 2000-2100 are never requested (the backend would misread them).
    if (date.getFullYear() < MIN_YEAR || date.getFullYear() > MAX_YEAR) return false;
    if (date.getFullYear() !== year || date.getMonth() !== monthIndex) {
      setMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    }
    setSelectedDay(dayKey(date));
    return true;
  }

  function onDayKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, date: Date) {
    const { key, shiftKey } = event;
    const [y, m, d] = [date.getFullYear(), date.getMonth(), date.getDate()];
    const targets: Record<string, Date> = {
      ArrowLeft: new Date(y, m, d - 1),
      ArrowRight: new Date(y, m, d + 1),
      ArrowUp: new Date(y, m, d - 7),
      ArrowDown: new Date(y, m, d + 7),
      Home: new Date(y, m, d - date.getDay()),
      End: new Date(y, m, d + 6 - date.getDay()),
      PageUp: moveByMonths(date, shiftKey ? -12 : -1),
      PageDown: moveByMonths(date, shiftKey ? 12 : 1),
    };
    const target = targets[key];
    if (!target) return;
    event.preventDefault();
    shouldFocus.current = true;
    if (!selectDate(target)) shouldFocus.current = false;
  }

  const announcement = loading
    ? `Carregando reservas para ${formatAccessibleDate(selectedDate)}.`
    : loadError
      ? `Não foi possível carregar as reservas para ${formatAccessibleDate(selectedDate)}.`
      : `${formatAccessibleDate(selectedDate)}. ${describeCounts(selectedBookings)}`;

  const todayKey = dayKey(new Date());
  const headingId = `${uid}-heading`;

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="font-semibold">
          Reservas existentes
        </h2>
        <div role="group" aria-label="Navegação entre meses" className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" className="size-9" aria-label="Mês anterior" onClick={() => selectDate(new Date(year, monthIndex - 1, 1))}>
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <p aria-live="polite" className="min-w-32 text-center text-sm font-medium capitalize">
            {formatMonth(month)}
          </p>
          <Button type="button" variant="outline" size="icon" className="size-9" aria-label="Próximo mês" onClick={() => selectDate(new Date(year, monthIndex + 1, 1))}>
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div role="group" aria-label="Legenda do calendário" className="flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <i className="size-2 rounded-full border border-amber-600 bg-amber-300" aria-hidden="true" /> Pendente
        </span>
        <span className="flex items-center gap-1">
          <i className="size-2 rounded-full bg-emerald-700" aria-hidden="true" /> Aprovada
        </span>
      </div>

      <p id={`${uid}-instructions`} className="sr-only">
        Use as setas para navegar entre os dias, Home e End para ir ao início ou fim da semana, e Page Up ou Page Down para mudar de mês. Shift mais Page Up ou Page Down muda de ano.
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
          <div role="row" className="grid grid-cols-7 gap-1" key={week}>
            {Array.from({ length: 7 }, (_, weekday) => {
              const day = week * 7 + weekday - firstWeekday + 1;
              if (day < 1 || day > daysInMonth) {
                return <div role="gridcell" aria-disabled="true" key={`empty-${weekday}`} />;
              }
              const date = new Date(year, monthIndex, day);
              const key = dayKey(date);
              const dayBookings = bookingsForDay(date);
              const isSelected = key === selectedDay;
              const isToday = key === todayKey;
              return (
                <div role="gridcell" aria-selected={isSelected} key={key}>
                  <button
                    ref={(element) => {
                      if (element) dayButtons.current.set(key, element);
                      else dayButtons.current.delete(key);
                    }}
                    type="button"
                    tabIndex={isSelected ? 0 : -1}
                    aria-label={`${formatAccessibleDate(date)}${isToday ? ", hoje" : ""}. ${describeCounts(dayBookings)}`}
                    aria-current={isToday ? "date" : undefined}
                    className={cn(
                      "flex h-11 w-full flex-col items-center justify-center rounded-md border border-transparent text-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none hover:bg-accent",
                      isToday && "font-bold",
                      isSelected && "border-foreground bg-accent",
                    )}
                    onClick={() => setSelectedDay(key)}
                    onKeyDown={(event) => onDayKeyDown(event, date)}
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

      <div aria-busy={loading} className="space-y-2">
        <h3 className="text-sm font-medium">{formatAccessibleDate(selectedDate)}</h3>
        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando reservas...</p>
        ) : loadError ? (
          <p className="text-sm text-destructive">Não foi possível carregar as reservas desta sala.</p>
        ) : selectedBookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyDay}</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {selectedBookings.map((booking, index) => {
              const start = new Date(booking.startsAt);
              const end = new Date(booking.endsAt);
              const interval =
                dayKey(start) !== dayKey(end)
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
    </section>
  );
}
