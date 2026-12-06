import { describe, expect, test } from "vitest";
import { monthParam } from "@/features/bookings/period";

describe("period", () => {
  test("month só aceita anos entre 2000 e 2100", () => {
    expect(monthParam(2030, 0)).toBe("2030-01");
    expect(monthParam(2000, 11)).toBe("2000-12");
    expect(monthParam(2100, 5)).toBe("2100-06");
    expect(monthParam(30, 0)).toBeNull();
    expect(monthParam(1999, 11)).toBeNull();
    expect(monthParam(2101, 0)).toBeNull();
    expect(monthParam(2030, 12)).toBeNull();
  });
});
