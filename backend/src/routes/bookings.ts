import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { BookingsController } from "../controllers/bookings-controller.js";
import {
  availabilityParamsSchema,
  availabilityQuerySchema,
  availabilitySchema,
  bookingParamsSchema,
  bookingSchema,
  createBookingBodySchema,
  emptyBodySchema,
  myBookingListSchema,
  rejectBookingBodySchema,
  reviewBookingListSchema,
} from "../schemas/bookings.js";
import { errorResponseSchema } from "../schemas/common.js";

const tags = ["bookings"];
const errors = (...statuses: (400 | 403 | 404 | 409)[]) => ({
  401: errorResponseSchema,
  ...Object.fromEntries(statuses.map((status) => [status, errorResponseSchema])),
});
// Personal data and live availability: never cached by browsers or proxies.
const NO_STORE = "private, no-store";

export const bookingsRoutes: FastifyPluginAsyncZod<{ controller: BookingsController }> = async (app, { controller }) => {
  // onRequest: anonymous requests get 401 before any body parsing or schema validation (no schema oracle).
  const onRequest = app.requireAuth;
  const actionSchema = (response: object) => ({
    tags,
    params: bookingParamsSchema,
    body: emptyBodySchema.nullish(),
    response,
  });

  app.post(
    "/api/bookings",
    { onRequest, schema: { tags, body: createBookingBodySchema, response: { 201: bookingSchema, ...errors(400, 404, 409) } } },
    async (request, reply) => reply.code(201).send(await controller.request(request, request.body)),
  );

  app.get(
    "/api/bookings/mine",
    { onRequest, schema: { tags, response: { 200: myBookingListSchema, ...errors() } } },
    async (request, reply) => reply.header("cache-control", NO_STORE).send(await controller.mine(request)),
  );

  app.get(
    "/api/bookings/review",
    { onRequest, schema: { tags, response: { 200: reviewBookingListSchema, ...errors() } } },
    async (request, reply) => reply.header("cache-control", NO_STORE).send(await controller.review(request)),
  );

  app.post(
    "/api/bookings/:bookingId/cancel",
    { onRequest, schema: actionSchema({ 200: bookingSchema, ...errors(400, 404, 409) }) },
    (request) => controller.cancel(request, request.params),
  );

  app.post(
    "/api/bookings/:bookingId/approve",
    { onRequest, schema: actionSchema({ 200: bookingSchema, ...errors(400, 403, 404, 409) }) },
    (request) => controller.approve(request, request.params),
  );

  app.post(
    "/api/bookings/:bookingId/reject",
    {
      onRequest,
      schema: {
        tags,
        params: bookingParamsSchema,
        body: rejectBookingBodySchema,
        response: { 200: bookingSchema, ...errors(400, 403, 404, 409) },
      },
    },
    (request) => controller.reject(request, request.params, request.body),
  );

  app.post(
    "/api/bookings/:bookingId/manager-cancel",
    { onRequest, schema: actionSchema({ 200: bookingSchema, ...errors(400, 403, 404, 409) }) },
    (request) => controller.managerCancel(request, request.params),
  );

  app.get(
    "/api/resources/:resourceId/bookings",
    {
      onRequest,
      schema: {
        tags,
        params: availabilityParamsSchema,
        querystring: availabilityQuerySchema,
        response: { 200: availabilitySchema, ...errors(400, 404) },
      },
    },
    async (request, reply) =>
      reply.header("cache-control", NO_STORE).send(await controller.availability(request, request.params, request.query)),
  );
};
