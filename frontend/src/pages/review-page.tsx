import { QueryStatus } from "@/components/query-status";
import { useReviewBookings } from "@/features/bookings/api";
import { pluralize } from "@/features/bookings/format";
import { ReviewItem } from "@/features/bookings/review-item";

export function ReviewPage() {
  const review = useReviewBookings();
  const bookings = review.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">Solicitações de reserva</h1>
        {review.data && <p className="text-sm text-muted-foreground">{pluralize(bookings.length, "solicitação", "solicitações")}</p>}
      </div>
      <QueryStatus query={review} loadingLabel="Carregando solicitações" errorTitle="Não foi possível carregar as solicitações." />
      {review.data && bookings.length === 0 && (
        <div role="status" className="rounded-lg border p-6">
          <h2 className="font-semibold">Nenhuma solicitação pendente ou reserva confirmada futura</h2>
          <p className="text-sm text-muted-foreground">Não há pedidos para as coordenações sob sua gestão.</p>
        </div>
      )}
      {bookings.length > 0 && (
        <ul className="grid gap-3">
          {bookings.map((booking) => (
            <ReviewItem key={booking.id} booking={booking} />
          ))}
        </ul>
      )}
    </div>
  );
}
