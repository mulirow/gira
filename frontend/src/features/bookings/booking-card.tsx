import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { formatDayLine, formatDayRange, formatPeriod } from "./format";
import { recifeDayKey } from "./date-range";
import type { MyBooking } from "./api";
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_VARIANTS } from "./status-labels";

// Derived from the generated schema; the review queue's bookings fit the same shape.
type BookingCardProps = {
  booking: Pick<MyBooking, "startsAt" | "endsAt" | "days" | "status" | "rejectionReason"> & {
    resource: Pick<MyBooking["resource"], "name" | "coordinationName">;
  };
  children?: ReactNode;
};

// All user-provided text (room, coordination, reason) is rendered as plain text.
export function BookingCard({ booking, children }: BookingCardProps) {
  return (
    <li className="space-y-2 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium break-words">{booking.resource.name}</h3>
          <p className="text-sm break-words text-muted-foreground">{booking.resource.coordinationName}</p>
        </div>
        <Badge variant={BOOKING_STATUS_VARIANTS[booking.status]}>{BOOKING_STATUS_LABELS[booking.status]}</Badge>
      </div>
      <BookingDays booking={booking} />
      {booking.status === "REJECTED" && booking.rejectionReason && (
        <p className="text-sm whitespace-pre-line break-words">Motivo: {booking.rejectionReason}</p>
      )}
      {children}
    </li>
  );
}

function BookingDays({ booking }: { booking: BookingCardProps["booking"] }) {
  const { days } = booking;
  if (days.length < 2) return <p className="text-sm">{formatPeriod(booking.startsAt, booking.endsAt)}</p>;
  // Each slot belongs to the day it starts on (an end at midnight still reads as 24:00 of that day).
  const first = recifeDayKey(new Date(days[0]?.startsAt ?? ""));
  const last = recifeDayKey(new Date(days[days.length - 1]?.startsAt ?? ""));
  return (
    <div className="space-y-1 text-sm">
      {first && last && <p className="font-medium">{formatDayRange(first, last)}</p>}
      <ul>
        {days.map((day) => (
          <li key={day.startsAt}>{formatDayLine(day.startsAt, day.endsAt)}</li>
        ))}
      </ul>
    </div>
  );
}
