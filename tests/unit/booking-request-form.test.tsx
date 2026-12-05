// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import BookingRequestForm from "@/app/(protected)/bookings/booking-request-form";

const { requestBooking } = vi.hoisted(() => ({
  requestBooking: vi.fn<(data: FormData) => Promise<void>>(),
}));

vi.mock("@/app/(protected)/bookings/actions", () => ({ requestBooking }));

const coordinations: ComponentProps<typeof BookingRequestForm>["coordinations"] = [
  {
    id: "design",
    name: "Design",
    resources: [
      { id: "sala-1", name: "Sala 1", operationalStatus: "AVAILABLE" },
      { id: "sala-2", name: "Sala 2", operationalStatus: "IN_MAINTENANCE" },
      { id: "sala-3", name: "Sala 3", operationalStatus: "BROKEN" },
    ],
  },
  {
    id: "artes",
    name: "Artes",
    resources: [{ id: "sala-4", name: "Sala 4", operationalStatus: "AVAILABLE" }],
  },
];
const fetchBookings = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2030, 0, 31, 23, 59, 58));
  requestBooking.mockReset().mockResolvedValue(undefined);
  fetchBookings.mockReset().mockImplementation(async () => Response.json([]));
  vi.stubGlobal("fetch", fetchBookings);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("filtra salas por coordenação e só libera o calendário e o envio de salas disponíveis", async () => {
  render(<BookingRequestForm coordinations={coordinations} />);

  const coordination = screen.getByRole("combobox", { name: /^Coordenação/ });
  const resource = screen.getByRole<HTMLSelectElement>("combobox", { name: /^Recurso/ });
  const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Enviar solicitação" });
  expect(resource.disabled).toBe(true);
  expect(submit.disabled).toBe(true);
  expect(screen.queryByRole("heading", { name: "Reservas existentes" })).toBeNull();

  fireEvent.change(coordination, { target: { value: "design" } });
  expect(resource.disabled).toBe(false);
  expect(within(resource).getByRole<HTMLOptionElement>("option", { name: "Sala 1" }).disabled).toBe(false);
  expect(within(resource).getByRole<HTMLOptionElement>("option", { name: "Sala 2 — Em manutenção" }).disabled).toBe(true);
  expect(within(resource).getByRole<HTMLOptionElement>("option", { name: "Sala 3 — Quebrado" }).disabled).toBe(true);
  expect(within(resource).queryByRole("option", { name: "Sala 4" })).toBeNull();

  fireEvent.change(resource, { target: { value: "sala-1" } });
  expect(submit.disabled).toBe(false);
  expect(screen.getByRole("heading", { name: "Reservas existentes" })).toBeTruthy();
  expect(await screen.findByText("Nenhuma reserva pendente ou aprovada neste dia.")).toBeTruthy();
  expect(fetchBookings).toHaveBeenCalledWith("/api/resources/sala-1/bookings?month=2030-01", expect.any(Object));

  fireEvent.change(coordination, { target: { value: "artes" } });
  expect(resource.value).toBe("");
  expect(submit.disabled).toBe(true);
  expect(screen.queryByRole("heading", { name: "Reservas existentes" })).toBeNull();
  expect(within(resource).queryByRole("option", { name: "Sala 1" })).toBeNull();
  expect(within(resource).getByRole("option", { name: "Sala 4" })).toBeTruthy();
});

test("usa o próximo minuto como limite, reajusta o término e envia o período local convertido em UTC", async () => {
  render(<BookingRequestForm coordinations={coordinations} />);
  const start = screen.getByLabelText<HTMLInputElement>("Início");
  const end = screen.getByLabelText<HTMLInputElement>("Término");
  expect(start.min).toBe("2030-02-01T00:00");
  expect(end.min).toBe("2030-02-01T00:00");

  fireEvent.change(start, { target: { value: "2030-02-01T22:00" } });
  expect(end.min).toBe("2030-02-01T22:01");
  fireEvent.change(start, { target: { value: "" } });
  expect(end.min).toBe(start.min);

  const startValue = "2030-02-01T23:59";
  const endValue = "2030-02-02T00:30";
  fireEvent.change(start, { target: { value: startValue } });
  expect(end.min).toBe("2030-02-02T00:00");
  fireEvent.change(end, { target: { value: endValue } });

  fireEvent.change(screen.getByRole("combobox", { name: /^Coordenação/ }), { target: { value: "artes" } });
  fireEvent.change(screen.getByRole("combobox", { name: /^Recurso/ }), { target: { value: "sala-4" } });
  await screen.findByText("Nenhuma reserva pendente ou aprovada neste dia.");
  fireEvent.click(screen.getByRole("button", { name: "Enviar solicitação" }));

  await waitFor(() => expect(requestBooking).toHaveBeenCalledOnce());
  const [data] = requestBooking.mock.calls[0];
  expect(Object.fromEntries(data.entries())).toEqual({
    resourceId: "sala-4",
    startsAt: new Date(startValue).toISOString(),
    endsAt: new Date(endValue).toISOString(),
  });
});
