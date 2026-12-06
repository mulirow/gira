import { useSearchParams } from "react-router";
import { BookingRequestForm } from "@/features/bookings/booking-request-form";
import { RecentBookings } from "@/features/bookings/recent-bookings";

export function BookingsPage() {
  const [params] = useSearchParams();

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Solicitar reserva</h1>
      <BookingRequestForm initialResourceId={params.get("resourceId")} />
      <RecentBookings />
    </div>
  );
}
