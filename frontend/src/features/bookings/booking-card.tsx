import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { formatPeriod } from "./format";
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_VARIANTS, type BookingStatus } from "./status-labels";

type BookingCardProps = {
  booking: {
    startsAt: string;
    endsAt: string;
    status: BookingStatus;
    rejectionReason: string | null;
    resource: { name: string; coordinationName: string };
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
      <p className="text-sm">{formatPeriod(booking.startsAt, booking.endsAt)}</p>
      {booking.status === "REJECTED" && booking.rejectionReason && (
        <p className="text-sm whitespace-pre-line break-words">Motivo: {booking.rejectionReason}</p>
      )}
      {children}
    </li>
  );
}
