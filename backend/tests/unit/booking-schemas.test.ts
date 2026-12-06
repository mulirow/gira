import { describe, expect, it } from "vitest";
import {
  availabilityQuerySchema,
  bookingSchema,
  createBookingBodySchema,
  emptyBodySchema,
  rejectBookingBodySchema,
} from "../../src/schemas/bookings.js";

const day = { startsAt: "2030-01-01T10:00:00Z", endsAt: "2030-01-01T11:00:00.000+00:00" };
const valid = { resourceId: "res_1", days: [day] };

describe("createBookingBodySchema", () => {
  it("decodes ISO dates with offset to Date", () => {
    const parsed = createBookingBodySchema.parse(valid);
    expect(parsed.days[0]?.startsAt).toEqual(new Date("2030-01-01T10:00:00Z"));
  });

  it("accepts 1 to 31 days and refuses 0 and 32", () => {
    const days = (count: number) => Array.from({ length: count }, () => day);
    expect(createBookingBodySchema.safeParse({ ...valid, days: days(1) }).success).toBe(true);
    expect(createBookingBodySchema.safeParse({ ...valid, days: days(31) }).success).toBe(true);
    expect(createBookingBodySchema.safeParse({ ...valid, days: days(0) }).success).toBe(false);
    expect(createBookingBodySchema.safeParse({ ...valid, days: days(32) }).success).toBe(false);
  });

  it("refuses the old single-period body and fields inside a day", () => {
    expect(createBookingBodySchema.safeParse({ resourceId: "r", ...day }).success).toBe(false);
    for (const field of ["status", "resourceId", "bookingId", "id"]) {
      expect(createBookingBodySchema.safeParse({ ...valid, days: [{ ...day, [field]: "x" }] }).success).toBe(false);
    }
  });

  it("rejects dates without offset", () => {
    expect(createBookingBodySchema.safeParse({ ...valid, days: [{ ...day, startsAt: "2030-01-01T10:00:00" }] }).success).toBe(false);
  });

  it.each(["userId", "status", "coordinationId"])("rejects extra field %s", (field) => {
    expect(createBookingBodySchema.safeParse({ ...valid, [field]: "x" }).success).toBe(false);
  });
});

describe("rejectBookingBodySchema", () => {
  it("trims the reason", () => {
    expect(rejectBookingBodySchema.parse({ reason: "  sem sala  " }).reason).toBe("sem sala");
  });

  it.each(["", "   ", "a".repeat(301)])("rejects invalid reason %#", (reason) => {
    expect(rejectBookingBodySchema.safeParse({ reason }).success).toBe(false);
  });

  it("accepts 300 characters and refuses extra fields", () => {
    expect(rejectBookingBodySchema.safeParse({ reason: "a".repeat(300) }).success).toBe(true);
    expect(rejectBookingBodySchema.safeParse({ reason: "x", status: "APPROVED" }).success).toBe(false);
  });
});

describe("availabilityQuerySchema", () => {
  it.each(["2030-01", "2030-12"])("accepts %s", (month) => {
    expect(availabilityQuerySchema.safeParse({ month }).success).toBe(true);
  });

  it.each(["2030-00", "2030-13", "2030-1", "30-01", "2030-01-01", ""])("rejects %s", (month) => {
    expect(availabilityQuerySchema.safeParse({ month }).success).toBe(false);
  });

  it("rejects extra fields", () => {
    expect(availabilityQuerySchema.safeParse({ month: "2030-01", x: "1" }).success).toBe(false);
  });
});

describe("emptyBodySchema", () => {
  it("accepts {} and refuses any field", () => {
    expect(emptyBodySchema.safeParse({}).success).toBe(true);
    expect(emptyBodySchema.safeParse({ userId: "x" }).success).toBe(false);
  });
});

describe("bookingSchema", () => {
  it("serializes dates and strips userId", () => {
    const date = new Date("2030-01-01T10:00:00Z");
    const row = { id: "b", resourceId: "r", startsAt: date, endsAt: date, status: "PENDING", rejectionReason: null, createdAt: date, userId: "u", days: [{ startsAt: date, endsAt: date, id: "slot" }] };
    const encoded = bookingSchema.parse(row);
    expect(encoded.startsAt).toBe("2030-01-01T10:00:00.000Z");
    expect(encoded).not.toHaveProperty("userId");
  });
});
