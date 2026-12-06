import { describe, expect, test } from "vitest";
import { adjustEnd, minimumEnd, monthParam, nextMinute, parseLocalInput, toLocalInputValue, toUtcIso } from "@/features/bookings/period";

describe("period (TZ America/Recife, UTC-3)", () => {
  test("converte entre horário local e UTC", () => {
    expect(toUtcIso("2030-02-01T22:00")).toBe("2030-02-02T01:00:00.000Z");
    expect(toLocalInputValue(new Date("2030-02-02T01:00:00.000Z"))).toBe("2030-02-01T22:00");
  });

  test("valor vazio ou inválido não vira data", () => {
    expect(parseLocalInput("")).toBeNull();
    expect(parseLocalInput("2030-13-45T99:99")).toBeNull();
    expect(toUtcIso("")).toBeNull();
    expect(toUtcIso("lixo")).toBeNull();
  });

  test("próximo minuto cheio, inclusive na virada de dia e de mês", () => {
    expect(toLocalInputValue(nextMinute(new Date(2030, 0, 31, 23, 59, 58)))).toBe("2030-02-01T00:00");
    expect(toLocalInputValue(nextMinute(new Date(2030, 5, 10, 8, 30, 0, 0)))).toBe("2030-06-10T08:31");
  });

  test("término mínimo é início + 1 min, ou o mínimo do formulário sem início", () => {
    expect(minimumEnd("2030-02-01T23:59", "x")).toBe("2030-02-02T00:00");
    expect(minimumEnd("", "2030-02-01T00:00")).toBe("2030-02-01T00:00");
  });

  test("reajusta o término só quando o início o alcança", () => {
    expect(adjustEnd("2030-02-01T10:00", "2030-02-01T09:00")).toBe("2030-02-01T10:01");
    expect(adjustEnd("2030-02-01T10:00", "2030-02-01T10:00")).toBe("2030-02-01T10:01");
    expect(adjustEnd("2030-02-01T10:00", "2030-02-01T11:00")).toBe("2030-02-01T11:00");
    expect(adjustEnd("2030-02-01T10:00", "")).toBe("");
    expect(adjustEnd("", "2030-02-01T11:00")).toBe("2030-02-01T11:00");
  });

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
