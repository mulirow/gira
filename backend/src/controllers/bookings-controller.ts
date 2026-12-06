import type { FastifyRequest } from "fastify";
import type { BookingRequest } from "../domain/booking.js";
import type { BookingAction, Metrics } from "../lib/metrics.js";
import { DomainError } from "../lib/errors.js";
import { requireActor } from "../plugins/auth.js";
import type { Actor } from "../policies/access-policy.js";
import * as service from "../services/booking-service.js";

type Event = "booking.requested" | "booking.approved" | "booking.rejected" | "booking.canceled";
type By = "requester" | "manager";

export function createBookingsController(deps: service.BookingDeps, metrics: Pick<Metrics, "countBooking" | "countAuthzDenied">) {
  // Logged only after success; ids and the number of days only (no dates, reason, name or e-mail).
  function logEvent(
    request: FastifyRequest,
    event: Event,
    booking: { id: string; resourceId: string },
    by: By,
    extra: { daysCount?: number } = {},
  ) {
    const userId = requireActor(request).userId;
    metrics.countBooking(event.slice("booking.".length) as BookingAction);
    request.log.info({ event, bookingId: booking.id, resourceId: booking.resourceId, by, userId, ...extra }, event);
  }

  // Denials are audited too; the error still reaches the error handler.
  async function run<T>(
    request: FastifyRequest,
    ids: { bookingId?: string; resourceId?: string },
    action: (actor: Actor) => Promise<T>,
  ): Promise<T> {
    try {
      return await action(requireActor(request));
    } catch (error) {
      if (error instanceof DomainError && error.code === "FORBIDDEN") {
        metrics.countAuthzDenied();
        request.log.warn({ event: "authz.denied", route: request.routeOptions.url, ...ids }, "authz.denied");
      }
      throw error;
    }
  }

  return {
    async request(request: FastifyRequest, body: BookingRequest) {
      const booking = await run(request, { resourceId: body.resourceId }, (actor) => service.requestBooking(deps, actor, body));
      logEvent(request, "booking.requested", booking, "requester", { daysCount: booking.days.length });
      return booking;
    },

    mine: (request: FastifyRequest) => run(request, {}, (actor) => service.listMyBookings(deps, actor)),

    review: (request: FastifyRequest) => run(request, {}, (actor) => service.listReviewQueue(deps, actor)),

    async cancel(request: FastifyRequest, params: { bookingId: string }) {
      const booking = await run(request, params, (actor) => service.cancelOwnBooking(deps, actor, params.bookingId));
      logEvent(request, "booking.canceled", booking, "requester");
      return booking;
    },

    async approve(request: FastifyRequest, params: { bookingId: string }) {
      const booking = await run(request, params, (actor) => service.approveBooking(deps, actor, params.bookingId));
      logEvent(request, "booking.approved", booking, "manager");
      return booking;
    },

    async reject(request: FastifyRequest, params: { bookingId: string }, body: { reason: string }) {
      const booking = await run(request, params, (actor) =>
        service.rejectBooking(deps, actor, { bookingId: params.bookingId, reason: body.reason }),
      );
      logEvent(request, "booking.rejected", booking, "manager");
      return booking;
    },

    async managerCancel(request: FastifyRequest, params: { bookingId: string }) {
      const booking = await run(request, params, (actor) => service.managerCancelBooking(deps, actor, params.bookingId));
      logEvent(request, "booking.canceled", booking, "manager");
      return booking;
    },

    availability: (request: FastifyRequest, params: { resourceId: string }, query: { month: string }) =>
      run(request, params, () => service.monthAvailability(deps, { resourceId: params.resourceId, month: query.month })),
  };
}

export type BookingsController = ReturnType<typeof createBookingsController>;
