import { describe, expect, test } from "vitest";
import {
  addDays,
  bookingTouchesDay,
  EMPTY_RANGE,
  isDayDisabled,
  monthsToFetch,
  previewRange,
  rangeDays,
  recifeDayKey,
  selectDay,
} from "@/features/bookings/date-range";

describe("selectDay", () => {
  test("primeiro clique é o início", () => {
    expect(selectDay(EMPTY_RANGE, "2030-02-05")).toEqual({ start: "2030-02-05", end: null });
  });
  test("dia posterior é o término, o mesmo dia não muda nada, anterior reinicia", () => {
    const start = { start: "2030-02-05", end: null };
    expect(selectDay(start, "2030-02-08")).toEqual({ start: "2030-02-05", end: "2030-02-08" });
    expect(selectDay(start, "2030-02-05")).toEqual(start);
    expect(selectDay(selectDay(start, "2030-02-05"), "2030-02-06")).toEqual({ start: "2030-02-05", end: "2030-02-06" });
    expect(selectDay(start, "2030-02-01")).toEqual({ start: "2030-02-01", end: null });
  });
  test("com período completo, o clique recomeça", () => {
    expect(selectDay({ start: "2030-02-05", end: "2030-02-08" }, "2030-02-20")).toEqual({ start: "2030-02-20", end: null });
  });
});

describe("dias", () => {
  test("addDays vira mês e ano", () => {
    expect(addDays("2030-01-31", 1)).toBe("2030-02-01");
    expect(addDays("2030-12-31", 1)).toBe("2031-01-01");
    expect(addDays("2030-03-01", -1)).toBe("2030-02-28");
  });
  test("dias passados e além de início + 30 ficam desabilitados", () => {
    const today = "2030-02-10";
    expect(isDayDisabled("2030-02-09", EMPTY_RANGE, today)).toBe(true);
    expect(isDayDisabled("2030-02-10", EMPTY_RANGE, today)).toBe(false);
    const start = { start: "2030-02-10", end: null };
    expect(isDayDisabled("2030-03-12", start, today)).toBe(false);
    expect(isDayDisabled("2030-03-13", start, today)).toBe(true);
    expect(isDayDisabled("2030-03-13", { start: "2030-02-10", end: "2030-02-11" }, today)).toBe(false);
  });
  test("rangeDays: sem início é vazio, só início é 1 dia, com término vai de 1 a 31 dias", () => {
    expect(rangeDays(EMPTY_RANGE)).toEqual([]);
    expect(rangeDays({ start: "2030-02-05", end: null })).toEqual(["2030-02-05"]);
    expect(rangeDays({ start: "2030-02-28", end: "2030-03-01" })).toEqual(["2030-02-28", "2030-03-01"]);
    expect(rangeDays({ start: "2030-02-01", end: "2030-12-01" })).toHaveLength(31);
  });
  test("a prévia só vale com o início marcado", () => {
    expect(previewRange({ start: "2030-02-05", end: null }, "2030-02-09")).toEqual({ start: "2030-02-05", end: "2030-02-09" });
    expect(previewRange({ start: "2030-02-05", end: null }, "2030-02-01")).toEqual({ start: "2030-02-05", end: null });
    expect(previewRange(EMPTY_RANGE, "2030-02-09")).toEqual(EMPTY_RANGE);
  });
  test("busca no máximo 2 meses, os do período primeiro", () => {
    expect(monthsToFetch(EMPTY_RANGE, { year: 2030, monthIndex: 0 })).toEqual([{ year: 2030, monthIndex: 0 }]);
    const range = { start: "2030-01-30", end: "2030-02-02" };
    expect(monthsToFetch(range, { year: 2030, monthIndex: 0 })).toHaveLength(2);
    expect(monthsToFetch(range, { year: 2031, monthIndex: 5 })).toEqual([
      { year: 2030, monthIndex: 0 },
      { year: 2030, monthIndex: 1 },
    ]);
  });
});

describe("fuso de Recife", () => {
  test("o dia de um instante é o de Recife", () => {
    expect(recifeDayKey(new Date("2030-02-02T02:59:00Z"))).toBe("2030-02-01");
    expect(recifeDayKey(new Date("2030-02-02T03:00:00Z"))).toBe("2030-02-02");
    expect(recifeDayKey(new Date("x"))).toBeNull();
  });
  test("reserva que termina à meia-noite não toca o dia seguinte", () => {
    const booking = { startsAt: "2030-02-02T01:00:00Z", endsAt: "2030-02-02T03:00:00Z" };
    expect(bookingTouchesDay(booking, "2030-02-01")).toBe(true);
    expect(bookingTouchesDay(booking, "2030-02-02")).toBe(false);
  });
});
