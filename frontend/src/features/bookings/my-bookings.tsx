import { useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { QueryStatus } from "@/components/query-status";
import { Button, buttonVariants } from "@/components/ui/button";
import { errorMessage } from "@/lib/error-message";
import { useCancelBooking, useMyBookings, type MyBooking } from "./api";
import { BookingCard } from "./booking-card";
import { useNow } from "./use-now";

function CancelRequest({ booking }: { booking: MyBooking }) {
  const [open, setOpen] = useState(false);
  const cancel = useCancelBooking(booking.id);

  const locked = useRef(false);

  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    try {
      await cancel.mutateAsync();
      toast.success("Solicitação cancelada", { description: "O horário foi liberado para outras pessoas." });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      locked.current = false;
      setOpen(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" aria-label={`Cancelar solicitação de ${booking.resource.name}`} onClick={() => setOpen(true)}>
        Cancelar solicitação
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Cancelar solicitação?"
        description="O horário será liberado para outras pessoas."
        confirmLabel="Confirmar cancelamento"
        isPending={cancel.isPending}
        onConfirm={() => void confirm()}
      />
    </>
  );
}

function BookingSection({ id, title, empty, bookings, cancelable }: { id: string; title: string; empty: string; bookings: MyBooking[]; cancelable: boolean }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {bookings.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="grid gap-3">
          {bookings.map((booking) => (
            <BookingCard key={booking.id} booking={booking}>
              {cancelable && (booking.status === "PENDING" || booking.status === "APPROVED") && <CancelRequest booking={booking} />}
            </BookingCard>
          ))}
        </ul>
      )}
    </section>
  );
}

// Upcoming = starts after now; a booking starting exactly now is already "past".
export function MyBookings() {
  const mine = useMyBookings();
  const now = useNow();
  const all = mine.data ?? [];
  const upcoming = all.filter((booking) => Date.parse(booking.startsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const past = all.filter((booking) => Date.parse(booking.startsAt) <= now).sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

  return (
    <div className="space-y-6">
      <QueryStatus query={mine} loadingLabel="Carregando solicitações" errorTitle="Não foi possível carregar suas solicitações." />
      {mine.data && all.length === 0 && (
        <div role="status" className="space-y-3 rounded-lg border p-6">
          <p>Você ainda não enviou solicitações de reserva.</p>
          <Link to="/bookings" className={buttonVariants({ variant: "outline" })}>
            Solicitar reserva
          </Link>
        </div>
      )}
      {mine.data && all.length > 0 && (
        <>
          <BookingSection id="upcoming-bookings" title="Próximas" empty="Nenhuma solicitação futura." bookings={upcoming} cancelable />
          <BookingSection id="past-bookings" title="Anteriores" empty="Nenhuma solicitação anterior." bookings={past} cancelable={false} />
        </>
      )}
    </div>
  );
}
