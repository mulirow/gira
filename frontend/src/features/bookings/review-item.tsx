import { useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/error-message";
import { useApproveBooking, useManagerCancelBooking, useRejectBooking, type ReviewBooking } from "./api";
import { BookingCard } from "./booking-card";
import { formatDateTimeFull } from "./format";
import { useNow } from "./use-now";
import { RejectForm } from "./reject-form";

// Requester name and e-mail are rendered as plain text, never in toasts or links.
export function ReviewItem({ booking }: { booking: ReviewBooking }) {
  const [rejecting, setRejecting] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const approve = useApproveBooking(booking.id);
  const reject = useRejectBooking(booking.id);
  const cancel = useManagerCancelBooking(booking.id);
  // One action at a time per item: approve, reject and cancel lock each other.
  const busy = approve.isPending || reject.isPending || cancel.isPending;
  const now = useNow();
  const canCancel = Date.parse(booking.startsAt) > now;

  // Synchronous guard: a fast double click must not fire two requests before React disables the buttons.
  const locked = useRef(false);

  async function run(action: () => Promise<unknown>, title: string, description?: string) {
    if (locked.current) return;
    locked.current = true;
    try {
      await action();
      toast.success(title, { description });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      locked.current = false;
    }
  }

  return (
    <BookingCard booking={booking}>
      <dl className="space-y-1 text-sm">
        <div>
          <dt className="inline font-medium">Solicitante: </dt>
          <dd className="inline break-words">
            {booking.requester.name} <span className="break-all text-muted-foreground">({booking.requester.email})</span>
          </dd>
        </div>
        <div>
          <dt className="inline font-medium">Recebida em: </dt>
          <dd className="inline">{formatDateTimeFull(booking.createdAt)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        {booking.status === "PENDING" && (
          <>
            <Button
              size="sm"
              disabled={busy}
              aria-label={`Aprovar solicitação de ${booking.resource.name}`}
              onClick={() => void run(() => approve.mutateAsync(), "Solicitação aprovada", "A reserva foi confirmada.")}
            >
              Aprovar
            </Button>
            <Button size="sm" variant="outline" disabled={busy} aria-expanded={rejecting} onClick={() => setRejecting(!rejecting)}>
              Recusar
            </Button>
          </>
        )}
        {canCancel && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setCanceling(true)}>
            Cancelar reserva
          </Button>
        )}
      </div>
      {rejecting && booking.status === "PENDING" && (
        <RejectForm
          disabled={busy}
          onCancel={() => setRejecting(false)}
          onSubmit={async (reason) => {
            await run(() => reject.mutateAsync(reason), "Solicitação recusada", "A justificativa foi registrada e ficará visível para quem solicitou.");
          }}
        />
      )}
      <ConfirmDialog
        open={canceling}
        onOpenChange={setCanceling}
        title="Cancelar reserva?"
        description="O cancelamento ficará visível para quem solicitou."
        confirmLabel="Confirmar cancelamento"
        isPending={cancel.isPending}
        onConfirm={() => void run(() => cancel.mutateAsync(), "Reserva cancelada", "O cancelamento ficará visível para quem solicitou.").finally(() => setCanceling(false))}
      />
    </BookingCard>
  );
}
