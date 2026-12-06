import { z } from "zod";
import { BOOKING_STATUSES } from "../domain/booking.js";
import { idSchema, multilineTextSchema } from "./common.js";

// Request: ISO 8601 with offset, parsed to Date.
const requestDateTimeSchema = z.codec(
  z.iso.datetime({ offset: true }),
  z.date(),
  {
    decode: (value) => new Date(value),
    encode: (value) => value.toISOString(),
  },
);
// Response: the handler returns a Date and the serializer (which parses) emits an ISO 8601 UTC string.
const dateTimeSchema = z.codec(z.date(), z.iso.datetime(), {
  decode: (value) => value.toISOString(),
  encode: (value) => new Date(value),
});

// Input schemas are strict: userId, status or coordinationId in a body are a 400, never applied.
// 1 to 31 days: the cap also bounds the size of the creation transaction. Slot ids, status and the
// room of each day never come from the client.
const requestDaySchema = z.strictObject({ startsAt: requestDateTimeSchema, endsAt: requestDateTimeSchema });
export const createBookingBodySchema = z.strictObject({
  resourceId: idSchema,
  days: z.array(requestDaySchema).min(1).max(31),
});
export const bookingParamsSchema = z.strictObject({ bookingId: idSchema });
// Actions without payload accept no field at all (body may be absent).
export const emptyBodySchema = z.strictObject({});
export const rejectBookingBodySchema = z.strictObject({
  reason: multilineTextSchema(1, 300),
});
export const availabilityParamsSchema = z.strictObject({
  resourceId: idSchema,
});
export const availabilityQuerySchema = z.strictObject({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});

// Output schemas: plain z.object, so anything outside the contract (e.g. userId) is stripped.
const bookingDaySchema = z.object({ startsAt: dateTimeSchema, endsAt: dateTimeSchema });

export const bookingSchema = z.object({
  id: z.string(),
  resourceId: z.string(),
  startsAt: dateTimeSchema,
  endsAt: dateTimeSchema,
  status: z.enum(BOOKING_STATUSES),
  rejectionReason: z.string().nullable(),
  createdAt: dateTimeSchema,
  days: z.array(bookingDaySchema),
});

export const myBookingListSchema = z.array(
  bookingSchema.extend({
    resource: z.object({
      id: z.string(),
      name: z.string(),
      coordinationName: z.string(),
    }),
  }),
);
export const reviewBookingListSchema = z.array(
  bookingSchema.extend({
    resource: z.object({
      id: z.string(),
      name: z.string(),
      coordinationId: z.string(),
      coordinationName: z.string(),
    }),
    requester: z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
    }),
  }),
);
export const availabilitySchema = z.array(
  z.object({
    startsAt: dateTimeSchema,
    endsAt: dateTimeSchema,
    status: z.enum(["PENDING", "APPROVED"]),
  }),
);
