import { QueryStatus } from "@/components/query-status";
import { useMyBookings } from "./api";
import { BookingCard } from "./booking-card";

const HISTORY_LIMIT = 20;

// The 20 most recent requests by start time, newest first.
export function RecentBookings() {
  const mine = useMyBookings();
  const recent = mine.data
    ? [...mine.data].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt)).slice(0, HISTORY_LIMIT)
    : [];

  return (
    <section aria-labelledby="recent-bookings-heading" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="recent-bookings-heading" className="text-lg font-semibold">
          Minhas solicitações
        </h2>
        <span className="text-sm text-muted-foreground">Últimas {HISTORY_LIMIT}</span>
      </div>
      <QueryStatus query={mine} loadingLabel="Carregando solicitações" errorTitle="Não foi possível carregar suas solicitações." />
      {mine.data && recent.length === 0 && (
        <p className="text-sm text-muted-foreground">Você ainda não enviou solicitações.</p>
      )}
      {recent.length > 0 && (
        <ul className="grid gap-3">
          {recent.map((booking) => (
            <BookingCard key={booking.id} booking={booking} />
          ))}
        </ul>
      )}
    </section>
  );
}
