import { expect, test } from "vitest";
import { parseBookingPeriod } from "@/lib/booking-period";

const now = new Date("2030-05-06T12:00:00.000Z");
const start = "2030-05-06T10:00:00-03:00";
const end = "2030-05-06T11:00:00-03:00";

test("aceita um intervalo futuro e preserva os instantes de início e fim", () => {
  expect(parseBookingPeriod(start, end, now)).toEqual({
    startsAt: new Date("2030-05-06T13:00:00.000Z"),
    endsAt: new Date("2030-05-06T14:00:00.000Z"),
  });
});

test.each([
  ["início ausente", null, end],
  ["término ausente", start, null],
  ["início inválido", "inválido", end],
  ["término inválido", start, "inválido"],
  ["início no passado", "2030-05-06T11:59:00.000Z", end],
  ["início no instante atual", now.toISOString(), end],
  ["término antes do início", start, "2030-05-06T12:59:00.000Z"],
  ["horários iguais", start, start],
])("recusa %s", (_case, startsAt, endsAt) => {
  expect(parseBookingPeriod(startsAt, endsAt, now)).toBeNull();
});

test("recusa um arquivo onde deveria receber um horário", () => {
  expect(parseBookingPeriod(new File(["date"], "date.txt"), end, now)).toBeNull();
});
