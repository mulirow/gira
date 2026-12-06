import { describe, expect, it } from "vitest";
import { localDayKey, validateBookingDays } from "../../src/domain/booking-days.js";

// Recife is UTC-3 all year: local 00:00 of a day is 03:00 UTC.
const now = new Date("2030-01-01T12:00:00Z");
const local = (day: string, time: string) => new Date(`${day}T${time}-03:00`);
const dayOf = (day: string, from = "08:00:00", to = "10:00:00") => ({ startsAt: local(day, from), endsAt: local(day, to) });
// 24:00 of `day` is 00:00 of the next day.
const untilMidnight = (day: string, from = "22:00:00") => ({
  startsAt: local(day, from),
  endsAt: new Date(local(day, "00:00:00").getTime() + 24 * 3_600_000),
});

describe("localDayKey", () => {
  it("uses the calendar day of America/Recife", () => {
    expect(localDayKey(new Date("2030-03-10T02:59:59Z"))).toBe("2030-03-09");
    expect(localDayKey(new Date("2030-03-10T03:00:00Z"))).toBe("2030-03-10");
    expect(localDayKey(new Date("2030-12-31T23:59:59Z"))).toBe("2030-12-31");
  });
});

describe("validateBookingDays", () => {
  it("accepts one day", () => {
    const days = [dayOf("2030-03-04")];
    expect(validateBookingDays(days, now)).toEqual({ ok: true, value: days });
  });

  it("accepts Monday 22:00-24:00 plus Tuesday 00:00-01:00 (crossing midnight)", () => {
    const days = [untilMidnight("2030-03-04"), dayOf("2030-03-05", "00:00:00", "01:00:00")];
    expect(validateBookingDays(days, now).ok).toBe(true);
  });

  it("accepts an end at 00:00 of the next day as 24:00", () => {
    expect(validateBookingDays([untilMidnight("2030-03-04", "00:00:00")], now).ok).toBe(true);
  });

  it("accepts consecutive days across a month and a year change", () => {
    const year = [dayOf("2030-12-31"), dayOf("2031-01-01"), dayOf("2031-01-02")];
    expect(validateBookingDays(year, now).ok).toBe(true);
    const leap = [dayOf("2032-02-28"), dayOf("2032-02-29"), dayOf("2032-03-01")];
    expect(validateBookingDays(leap, now).ok).toBe(true);
    // Not a leap year: 02-28 is followed by 03-01.
    const common = [dayOf("2031-02-28"), dayOf("2031-03-01")];
    expect(validateBookingDays(common, now).ok).toBe(true);
  });

  it("accepts 1 and 31 days and refuses 0 and 32", () => {
    const start = Date.parse("2030-03-01T12:00:00Z");
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => {
        const startsAt = new Date(start + index * 24 * 3_600_000);
        return { startsAt, endsAt: new Date(startsAt.getTime() + 3_600_000) };
      });
    expect(validateBookingDays(many(31), now).ok).toBe(true);
    expect(validateBookingDays(many(32), now)).toEqual({ ok: false, reason: "INVALID_DAYS", dayIndex: 31 });
    expect(validateBookingDays([], now)).toEqual({ ok: false, reason: "INVALID_DAYS", dayIndex: 0 });
  });

  it.each([
    ["end before start", [dayOf("2030-03-04", "10:00:00", "08:00:00")], 0],
    ["end equal to start", [dayOf("2030-03-04", "10:00:00", "10:00:00")], 0],
    ["a day past its own day", [{ startsAt: local("2030-03-04", "22:00:00"), endsAt: local("2030-03-05", "00:30:00") }], 0],
    ["a day spanning two days", [{ startsAt: local("2030-03-04", "08:00:00"), endsAt: local("2030-03-06", "08:00:00") }], 0],
    ["a skipped day", [dayOf("2030-03-04"), dayOf("2030-03-06")], 1],
    ["a repeated day", [dayOf("2030-03-04"), dayOf("2030-03-04", "11:00:00", "12:00:00")], 1],
    ["days out of order", [dayOf("2030-03-05"), dayOf("2030-03-04")], 1],
    ["the second of three days invalid", [dayOf("2030-03-04"), dayOf("2030-03-05", "09:00:00", "08:00:00"), dayOf("2030-03-06")], 1],
    ["the third day skipping", [dayOf("2030-03-04"), dayOf("2030-03-05"), dayOf("2030-03-07")], 2],
  ])("refuses %s with the index of the offending day", (_name, days, dayIndex) => {
    expect(validateBookingDays(days, now)).toEqual({ ok: false, reason: "INVALID_DAYS", dayIndex });
  });

  it("requires the first start to be after now", () => {
    const at = (iso: string) => ({ startsAt: new Date(iso), endsAt: new Date(new Date(iso).getTime() + 3_600_000) });
    expect(validateBookingDays([at("2030-01-01T12:00:00Z")], now)).toMatchObject({ ok: false, dayIndex: 0 });
    expect(validateBookingDays([at("2030-01-01T11:00:00Z")], now)).toMatchObject({ ok: false, dayIndex: 0 });
    expect(validateBookingDays([at("2030-01-01T12:00:00.001Z")], now).ok).toBe(true);
  });

  it("judges by the instant: the same moment in -12:00, Z and +14:00 gives the same answer", () => {
    // 2030-03-10 08:00-10:00 local (Recife) = 11:00-13:00 UTC.
    const forms = [
      ["2030-03-09T23:00:00-12:00", "2030-03-10T01:00:00-12:00"],
      ["2030-03-10T11:00:00Z", "2030-03-10T13:00:00Z"],
      ["2030-03-11T01:00:00+14:00", "2030-03-11T03:00:00+14:00"],
    ];
    for (const [start, end] of forms) {
      expect(validateBookingDays([{ startsAt: new Date(start!), endsAt: new Date(end!) }], now).ok).toBe(true);
    }
  });

  it("refuses a pair that only looks like one day because of the offset", () => {
    // +14:00 same date 10:00-23:00 = 03-09 20:00Z .. 03-10 09:00Z = 03-09 17:00 .. 03-10 06:00 in Recife.
    const days = [{ startsAt: new Date("2030-03-10T10:00:00+14:00"), endsAt: new Date("2030-03-10T23:00:00+14:00") }];
    expect(validateBookingDays(days, now)).toEqual({ ok: false, reason: "INVALID_DAYS", dayIndex: 0 });
  });

  it("counts days in Recife: 21:30 local on the 4th and 00:30 on the 5th are consecutive days", () => {
    const days = [
      { startsAt: new Date("2030-03-05T00:30:00Z"), endsAt: new Date("2030-03-05T02:00:00Z") }, // 03-04 21:30..23:00 local
      { startsAt: new Date("2030-03-05T03:30:00Z"), endsAt: new Date("2030-03-05T04:30:00Z") }, // 03-05 00:30..01:30 local
    ];
    expect(validateBookingDays(days, now).ok).toBe(true);
  });
});
