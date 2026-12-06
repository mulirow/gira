import { describe, expect, test } from "vitest";
import { isoToTime, maskTime, normalizeTime, toIso, validateDayTimes } from "@/features/bookings/time-of-day";

const now = new Date("2030-02-01T15:00:00Z"); // 12:00 em Recife

describe("máscara", () => {
  test("aceita só dígitos ASCII e insere o ':'", () => {
    expect(maskTime("1430")).toBe("14:30");
    expect(maskTime("14")).toBe("14");
    expect(maskTime("143")).toBe("14:3");
    expect(maskTime("1a4:3b0099")).toBe("14:30");
    expect(maskTime("１４３０")).toBe("");
  });
  test("no blur, 9 e 09 viram 09:00", () => {
    expect(normalizeTime("9")).toBe("09:00");
    expect(normalizeTime("09")).toBe("09:00");
    expect(normalizeTime("14:3")).toBe("14:3");
    expect(normalizeTime("")).toBe("");
  });
});

describe("validação", () => {
  const check = (start: string, end: string, day = "2030-02-05") => validateDayTimes(day, start, end, now);
  test("limites: início 00:00–23:59, término 00:01–24:00", () => {
    expect(check("00:00", "00:01")).toEqual({});
    expect(check("23:59", "24:00")).toEqual({});
    expect(check("24:00", "24:00")).toEqual({ start: "Use o formato HH:mm." });
    expect(check("10:00", "00:00").end).toBe("Use o formato HH:mm.");
    expect(check("10:00", "24:01").end).toBe("Use o formato HH:mm.");
  });
  test("formatos estritos", () => {
    for (const bad of ["1e3", "0x1", "１４:３０", "9:00", "14:60", "14h", "14:3"]) {
      expect(check(bad, "23:00").start, bad).toBe("Use o formato HH:mm.");
    }
  });
  test("campos obrigatórios e término depois do início", () => {
    expect(check("", "")).toEqual({ start: "Informe o início.", end: "Informe o término." });
    expect(check("10:00", "10:00").end).toBe("O término deve ser depois do início.");
    expect(check("10:00", "09:00").end).toBe("O término deve ser depois do início.");
  });
  test("hoje o início precisa estar no futuro", () => {
    expect(check("11:59", "13:00", "2030-02-01").start).toBe("O início deve ser no futuro.");
    expect(check("12:00", "13:00", "2030-02-01").start).toBe("O início deve ser no futuro.");
    expect(check("12:01", "13:00", "2030-02-01")).toEqual({});
  });
});

describe("conversão", () => {
  test("dia + hora vira ISO com o offset de Recife", () => {
    expect(toIso("2030-02-01", "22:00")).toBe("2030-02-02T01:00:00.000Z");
    expect(toIso("2030-02-01", "24:00")).toBe("2030-02-02T03:00:00.000Z");
    expect(toIso("2030-01-31", "24:00")).toBe("2030-02-01T03:00:00.000Z");
    expect(toIso("2030-12-31", "24:00")).toBe("2031-01-01T03:00:00.000Z");
  });
  test("entradas inválidas dão null", () => {
    expect(toIso("2030-02-30", "10:00")).toBeNull();
    expect(toIso("2030-02-01", "25:00")).toBeNull();
    expect(toIso("hoje", "10:00")).toBeNull();
  });
  test("ISO volta para HH:mm de Recife, com 24:00 no término", () => {
    expect(isoToTime("2030-02-02T01:00:00.000Z")).toBe("22:00");
    expect(isoToTime("2030-02-02T03:00:00.000Z", true)).toBe("24:00");
    expect(isoToTime("2030-02-02T03:00:00.000Z")).toBe("00:00");
    expect(isoToTime("x")).toBeNull();
  });
});
