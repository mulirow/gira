import type {
  AvailabilitySlot,
  BookingActionTarget,
  BookingFailure,
  BookingRequest,
  BookingStore,
  BookingView,
  MyBookingView,
  ReviewBookingView,
} from "../domain/booking.js";
import type { Outcome } from "../domain/outcome.js";
import type { UserStore } from "../domain/user.js";
import { validateBookingDays } from "../domain/booking-days.js";
import { DomainError, type DomainErrorDetails } from "../lib/errors.js";
import {
  assertCoordinationManager,
  type Actor,
} from "../policies/access-policy.js";

export interface BookingDeps {
  bookings: BookingStore;
  users: Pick<UserStore, "managedCoordinationIds">;
  now: () => Date;
}

// STATE_CHANGED has no entry: the store reports it and each action says which error it means.
const ERRORS = {
  RESOURCE_NOT_FOUND: {
    code: "RESOURCE_NOT_FOUND",
    status: 404,
    message: "Sala não encontrada.",
  },
  RESOURCE_UNAVAILABLE: {
    code: "RESOURCE_UNAVAILABLE",
    status: 409,
    message: "A sala não está disponível para reservas.",
  },
  CONFLICT: {
    code: "BOOKING_CONFLICT",
    status: 409,
    message: "Já existe uma reserva neste horário.",
  },
  NOT_FOUND: {
    code: "BOOKING_NOT_FOUND",
    status: 404,
    message: "Reserva não encontrada.",
  },
  INVALID_PERIOD: {
    code: "BOOKING_INVALID_PERIOD",
    status: 400,
    message:
      "Os dias devem ser consecutivos, cada um com início e término no mesmo dia, começando no futuro.",
  },
  NOT_PENDING: {
    code: "BOOKING_NOT_PENDING",
    status: 409,
    message: "A reserva não está pendente.",
  },
  NOT_CANCELABLE: {
    code: "BOOKING_NOT_CANCELABLE",
    status: 409,
    message: "A reserva não pode ser cancelada.",
  },
} as const;

type Reason = keyof typeof ERRORS;

function domainError(reason: Reason, details?: DomainErrorDetails): DomainError {
  const { code, status, message } = ERRORS[reason];
  return new DomainError(code, status, message, details ? { details } : undefined);
}

function unwrap<T>(
  outcome: Outcome<T, BookingFailure>,
  onStateChanged: Reason,
): T {
  if (outcome.ok) return outcome.value;
  throw domainError(
    outcome.reason === "STATE_CHANGED" ? onStateChanged : outcome.reason,
  );
}

const CANCELABLE = ["PENDING", "APPROVED"] as const;

export async function requestBooking(
  deps: BookingDeps,
  actor: Actor,
  input: BookingRequest,
): Promise<BookingView> {
  const days = validateBookingDays(input.days, deps.now());
  if (!days.ok) throw domainError("INVALID_PERIOD", { dayIndex: days.dayIndex });

  const outcome = await deps.bookings.create({
    resourceId: input.resourceId,
    days: days.value,
    userId: actor.userId,
  });
  if (!outcome.ok && outcome.reason === "CONFLICT") throw domainError("CONFLICT", { day: outcome.day });
  return unwrap(outcome, "CONFLICT");
}

export function listMyBookings(
  deps: BookingDeps,
  actor: Actor,
): Promise<MyBookingView[]> {
  return deps.bookings.listByRequester(actor.userId);
}

export async function listReviewQueue(
  deps: BookingDeps,
  actor: Actor,
): Promise<ReviewBookingView[]> {
  const managedIds = await deps.users.managedCoordinationIds(actor.userId);
  return deps.bookings.listReviewQueue(managedIds, deps.now());
}

// Requester: someone else's booking is as "not found" as a missing one, checked before anything else.
export async function cancelOwnBooking(
  deps: BookingDeps,
  actor: Actor,
  bookingId: string,
): Promise<BookingView> {
  const target = await deps.bookings.findForAction(bookingId);
  if (!target || target.userId !== actor.userId) throw domainError("NOT_FOUND");
  const now = deps.now();
  assertCancelable(target, now);
  const change = {
    from: CANCELABLE,
    to: "CANCELED",
    startsAfter: now,
    userId: actor.userId,
  } as const;
  return unwrap(
    await deps.bookings.transition(bookingId, change),
    "NOT_CANCELABLE",
  );
}

// The owner is the coordination of the resource read from the database; authorization runs
// before any status or time check, so a non-manager learns nothing about the booking.
async function authorizeManager(
  deps: BookingDeps,
  actor: Actor,
  bookingId: string,
): Promise<BookingActionTarget> {
  const target = await deps.bookings.findForAction(bookingId);
  if (!target) throw domainError("NOT_FOUND");
  const managedIds = await deps.users.managedCoordinationIds(actor.userId);
  assertCoordinationManager(actor, managedIds, target.coordinationId);
  return target;
}

function assertPending(target: BookingActionTarget): void {
  if (target.status !== "PENDING") throw domainError("NOT_PENDING");
}

function assertCancelable(target: BookingActionTarget, now: Date): void {
  if (
    !CANCELABLE.includes(target.status as (typeof CANCELABLE)[number]) ||
    target.startsAt <= now
  ) {
    throw domainError("NOT_CANCELABLE");
  }
}

export async function approveBooking(
  deps: BookingDeps,
  actor: Actor,
  bookingId: string,
): Promise<BookingView> {
  assertPending(await authorizeManager(deps, actor, bookingId));
  return unwrap(
    await deps.bookings.transition(bookingId, {
      from: ["PENDING"],
      to: "APPROVED",
    }),
    "NOT_PENDING",
  );
}

export async function rejectBooking(
  deps: BookingDeps,
  actor: Actor,
  input: { bookingId: string; reason: string },
): Promise<BookingView> {
  assertPending(await authorizeManager(deps, actor, input.bookingId));
  const change = {
    from: ["PENDING"],
    to: "REJECTED",
    rejectionReason: input.reason,
  } as const;
  return unwrap(
    await deps.bookings.transition(input.bookingId, change),
    "NOT_PENDING",
  );
}

export async function managerCancelBooking(
  deps: BookingDeps,
  actor: Actor,
  bookingId: string,
): Promise<BookingView> {
  const target = await authorizeManager(deps, actor, bookingId);
  const now = deps.now();
  assertCancelable(target, now);
  const change = {
    from: CANCELABLE,
    to: "CANCELED",
    startsAfter: now,
  } as const;
  return unwrap(
    await deps.bookings.transition(bookingId, change),
    "NOT_CANCELABLE",
  );
}

// Date.UTC maps years 0-99 to 1900-1999; setUTCFullYear keeps the year as given.
function utcDate(year: number, monthIndex: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, day);
  return date;
}

// Window: [first day of the month - 1 day, first day of the next month + 1 day), UTC.
export async function monthAvailability(
  deps: BookingDeps,
  input: { resourceId: string; month: string },
): Promise<AvailabilitySlot[]> {
  const [year, month] = input.month.split("-").map(Number) as [number, number];
  const from = utcDate(year, month - 1, 0);
  const to = utcDate(year, month, 2);
  const slots = await deps.bookings.monthAvailability(
    input.resourceId,
    from,
    to,
  );
  if (!slots) throw domainError("RESOURCE_NOT_FOUND");
  return slots;
}
