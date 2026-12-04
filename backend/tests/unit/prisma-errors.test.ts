import { describe, expect, it } from "vitest";
import {
  isBookingOverlapViolation,
  isForeignKeyViolation,
  isUniqueViolation,
} from "../../src/repositories/prisma-errors.js";

function driverError(code: string, message: string, constraint?: string) {
  return { code: "P2039", meta: { driverAdapterError: { cause: { code, message, ...(constraint ? { constraint } : {}) } } } };
}

const overlapMessage = 'conflicting key value violates exclusion constraint "Booking_no_overlap"';

describe("prisma error classification", () => {
  it("detects unique violations (P2002)", () => {
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
    expect(isUniqueViolation({ code: "P2003" })).toBe(false);
  });

  it("detects foreign key violations (P2003)", () => {
    expect(isForeignKeyViolation({ code: "P2003" })).toBe(true);
    expect(isForeignKeyViolation({ code: "P2002" })).toBe(false);
  });

  it("detects the booking overlap constraint from a model query error (P2039)", () => {
    expect(isBookingOverlapViolation(driverError("23P01", overlapMessage))).toBe(true);
  });

  it("detects the booking overlap constraint from a raw query error (P2010)", () => {
    expect(isBookingOverlapViolation({ code: "P2010", meta: { code: "23P01", message: overlapMessage } })).toBe(true);
  });

  it("detects the overlap when the adapter exposes the constraint as a field", () => {
    expect(isBookingOverlapViolation(driverError("23P01", "irrelevant", "Booking_no_overlap"))).toBe(true);
  });

  it("detects the overlap when Postgres messages are localized", () => {
    const ptBr = 'conflitando valor da chave viola restrição de exclusão "Booking_no_overlap"';
    expect(isBookingOverlapViolation(driverError("23P01", ptBr))).toBe(true);
  });

  it("requires both SQLSTATE 23P01 and the Booking_no_overlap constraint", () => {
    expect(isBookingOverlapViolation(driverError("23P01", 'violates exclusion constraint "Other_overlap"'))).toBe(false);
    expect(isBookingOverlapViolation(driverError("23514", overlapMessage))).toBe(false);
    expect(isBookingOverlapViolation(driverError("23514", 'violates check constraint "Booking_valid_period"'))).toBe(false);
  });

  it("does not trust the top-level message", () => {
    expect(isBookingOverlapViolation({ code: "P2039", message: overlapMessage })).toBe(false);
  });

  it.each([new Error("boom"), null, undefined, "23P01", 42, {}])("returns false for unrelated error %j", (error) => {
    expect(isUniqueViolation(error)).toBe(false);
    expect(isForeignKeyViolation(error)).toBe(false);
    expect(isBookingOverlapViolation(error)).toBe(false);
  });
});
