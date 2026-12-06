import { MyBookings } from "@/features/bookings/my-bookings";

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Minhas solicitações</h1>
      <MyBookings />
    </div>
  );
}
