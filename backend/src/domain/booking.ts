import type { Outcome } from "./outcome.js";

export const BOOKING_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELED"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface BookingPeriod {
  startsAt: Date;
  endsAt: Date;
}

// A booking request. startsAt/endsAt are the total interval (first start, last end) and `days` the
// 1 to 31 days, in order. Never carries the requester: the owner is only exposed by ReviewBookingView.
export interface BookingView extends BookingPeriod {
  id: string;
  resourceId: string;
  status: BookingStatus;
  rejectionReason: string | null;
  createdAt: Date;
  days: BookingPeriod[];
}

export interface MyBookingView extends BookingView {
  resource: { id: string; name: string; coordinationName: string };
}

export interface ReviewBookingView extends BookingView {
  resource: { id: string; name: string; coordinationId: string; coordinationName: string };
  requester: { id: string; name: string; email: string };
}

// Public agenda entry: no id, reason or requester.
export interface AvailabilitySlot extends BookingPeriod {
  status: "PENDING" | "APPROVED";
}

// What the service needs to authorize and validate an action on a booking.
export interface BookingActionTarget {
  status: BookingStatus;
  startsAt: Date;
  userId: string;
  coordinationId: string;
}

export interface BookingRequest {
  resourceId: string;
  days: BookingPeriod[];
}

export interface NewBooking extends BookingRequest {
  userId: string;
}

export interface BookingTransition {
  from: readonly BookingStatus[];
  to: BookingStatus;
  // Only transitions of a booking that has not started yet (cancel).
  startsAfter?: Date;
  // Only the requester's own booking (requester cancel).
  userId?: string;
  rejectionReason?: string;
}

export type BookingCreateOutcome =
  | Outcome<BookingView, "RESOURCE_NOT_FOUND" | "RESOURCE_UNAVAILABLE">
  | { ok: false; reason: "CONFLICT"; day: string };

// STATE_CHANGED: the booking no longer matches the expected status/time (lost a race).
export type BookingFailure = "RESOURCE_NOT_FOUND" | "RESOURCE_UNAVAILABLE" | "CONFLICT" | "NOT_FOUND" | "STATE_CHANGED";

// Port consumed by the booking service and implemented by the repository.
export interface BookingStore {
  // CONFLICT carries the local day (YYYY-MM-DD) that could not be booked; nothing is created then.
  create(input: NewBooking): Promise<BookingCreateOutcome>;
  findForAction(id: string): Promise<BookingActionTarget | null>;
  transition(id: string, change: BookingTransition): Promise<Outcome<BookingView, "STATE_CHANGED">>;
  listByRequester(userId: string): Promise<MyBookingView[]>;
  listReviewQueue(coordinationIds: readonly string[], now: Date): Promise<ReviewBookingView[]>;
  // null: resource missing, not AVAILABLE or in an archived coordination (indistinguishable).
  monthAvailability(resourceId: string, from: Date, to: Date): Promise<AvailabilitySlot[] | null>;
}
