// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ResourceAvailabilityCalendar from "@/app/(protected)/bookings/resource-availability-calendar";

const fetchBookings = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2030, 0, 31, 12));
  fetchBookings.mockReset().mockImplementation(async () => Response.json([]));
  vi.stubGlobal("fetch", fetchBookings);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const emptyDay = "Nenhuma reserva pendente ou aprovada neste dia.";
const requestFailure = "Não foi possível carregar as reservas deste recurso.";

function booking(
  startsAt: Date,
  endsAt: Date,
  status: "PENDING" | "APPROVED" = "APPROVED",
) {
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), status };
}

function selectedDay() {
  const grid = screen.getByRole("grid", { name: "Reservas existentes" });
  return within(within(grid).getByRole("gridcell", { selected: true })).getByRole("button");
}

test("consulta o recurso e o mês selecionados e anuncia o carregamento e o dia livre", async () => {
  const request = Promise.withResolvers<Response>();
  fetchBookings.mockImplementationOnce(() => request.promise);
  render(<ResourceAvailabilityCalendar resourceId="sala/1?" />);

  expect(fetchBookings).toHaveBeenCalledWith("/api/resources/sala%2F1%3F/bookings?month=2030-01", {
    signal: expect.any(AbortSignal),
    cache: "no-store",
  });
  expect(screen.getByText("Carregando reservas...")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toMatch(/Carregando reservas para .*31 de janeiro/);
  expect(selectedDay().getAttribute("aria-current")).toBe("date");
  expect(selectedDay().tabIndex).toBe(0);

  await act(async () => request.resolve(Response.json([])));

  expect(screen.getByText(emptyDay)).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("0 reservas: 0 pendentes e 0 aprovadas.");
});

test("apresenta estados, quantidades e intervalos das reservas, incluindo virada de mês", async () => {
  const bookings = [
    booking(new Date(2030, 0, 30, 23), new Date(2030, 0, 31, 0)),
    booking(new Date(2030, 0, 31, 8), new Date(2030, 0, 31, 9), "PENDING"),
    booking(new Date(2030, 0, 31, 10), new Date(2030, 0, 31, 11)),
    booking(new Date(2030, 0, 31, 11), new Date(2030, 0, 31, 12)),
    booking(new Date(2030, 0, 31, 23), new Date(2030, 1, 1, 1)),
  ];
  fetchBookings.mockImplementation(async () => Response.json(bookings));
  render(<ResourceAvailabilityCalendar resourceId="sala-1" />);

  expect(await screen.findByText("08:00 – 09:00")).toBeTruthy();
  expect(screen.getByText(/31\/01.*23:00.*01\/02.*01:00/)).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  expect(screen.getByRole("status").textContent).toContain("4 reservas: 1 pendente e 3 aprovadas.");
  expect(within(selectedDay()).getByText("+1")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /30 de janeiro/ }));
  expect(screen.queryByText("08:00 – 09:00")).toBeNull();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(selectedDay().getAttribute("aria-label")).toMatch(/30 de janeiro.*1 reserva/);

  fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  expect(screen.getByRole("heading", { name: /1 de fevereiro/ })).toBeTruthy();
  expect(await screen.findByText(/31\/01.*23:00.*01\/02.*01:00/)).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(fetchBookings).toHaveBeenLastCalledWith(
    "/api/resources/sala-1/bookings?month=2030-02",
    expect.any(Object),
  );

  fireEvent.click(screen.getByRole("button", { name: "Mês anterior" }));
  expect(await screen.findByText(emptyDay)).toBeTruthy();
  expect(selectedDay().getAttribute("aria-label")).toMatch(/1 de janeiro.*0 reservas/);
});

test.each([
  ["resposta HTTP indisponível", () => Promise.resolve(new Response(null, { status: 503 }))],
  ["falha de rede", () => Promise.reject(new Error("Offline"))],
  ["resposta inválida", () => Promise.resolve(new Response("{"))],
])("mostra o erro de carregamento após %s", async (_failure, respond) => {
  fetchBookings.mockImplementationOnce(respond);
  render(<ResourceAvailabilityCalendar resourceId="sala-1" />);

  expect(await screen.findByText(requestFailure)).toBeTruthy();
  expect(screen.getByRole("status").textContent).toMatch(/Não foi possível carregar as reservas para .*31 de janeiro/);

  fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  expect(await screen.findByText(emptyDay)).toBeTruthy();
  expect(screen.queryByText(requestFailure)).toBeNull();
});

test.each([
  { key: "ArrowLeft", shiftKey: false, date: "30 de janeiro de 2030" },
  { key: "ArrowRight", shiftKey: false, date: "1 de fevereiro de 2030" },
  { key: "ArrowUp", shiftKey: false, date: "24 de janeiro de 2030" },
  { key: "ArrowDown", shiftKey: false, date: "7 de fevereiro de 2030" },
  { key: "Home", shiftKey: false, date: "27 de janeiro de 2030" },
  { key: "End", shiftKey: false, date: "2 de fevereiro de 2030" },
  { key: "PageUp", shiftKey: false, date: "31 de dezembro de 2029" },
  { key: "PageDown", shiftKey: false, date: "28 de fevereiro de 2030" },
  { key: "PageUp", shiftKey: true, date: "31 de janeiro de 2029" },
  { key: "PageDown", shiftKey: true, date: "31 de janeiro de 2031" },
])("move seleção e foco para $date ao usar $key (Shift: $shiftKey)", async ({ key, shiftKey, date }) => {
  render(<ResourceAvailabilityCalendar resourceId="sala-1" />);
  await screen.findByText(emptyDay);
  const originalDay = selectedDay();
  originalDay.focus();

  fireEvent.keyDown(originalDay, { key, shiftKey });
  await screen.findByText(emptyDay);

  const nextDay = selectedDay();
  expect(nextDay.getAttribute("aria-label")).toContain(date);
  expect(document.activeElement).toBe(nextDay);
  expect(nextDay.tabIndex).toBe(0);
});

test("preserva a seleção e o foco ao pressionar uma tecla que o calendário não usa", async () => {
  render(<ResourceAvailabilityCalendar resourceId="sala-1" />);
  await screen.findByText(emptyDay);
  const day = selectedDay();
  day.focus();

  expect(fireEvent.keyDown(day, { key: "Escape" })).toBe(true);
  expect(selectedDay()).toBe(day);
  expect(document.activeElement).toBe(day);
  expect(fetchBookings).toHaveBeenCalledTimes(1);
});

test("aborta o mês anterior e ignora uma resposta atrasada", async () => {
  const january = Promise.withResolvers<Response>();
  const february = Promise.withResolvers<Response>();
  fetchBookings.mockImplementationOnce(() => january.promise).mockImplementationOnce(() => february.promise);
  render(<ResourceAvailabilityCalendar resourceId="sala-1" />);
  const januarySignal = fetchBookings.mock.calls[0][1]?.signal;

  fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));

  expect(januarySignal?.aborted).toBe(true);
  expect(screen.getByText("Carregando reservas...")).toBeTruthy();
  const februaryBookings = [booking(new Date(2030, 1, 1, 10), new Date(2030, 1, 1, 11))];
  await act(async () => february.resolve(Response.json(februaryBookings)));
  expect(screen.getByText("10:00 – 11:00")).toBeTruthy();

  await act(async () => january.resolve(Response.json([])));
  expect(screen.getByText("10:00 – 11:00")).toBeTruthy();
  expect(screen.queryByText(emptyDay)).toBeNull();
});

test("aborta a busca ao trocar o recurso ou desmontar e ignora erro de uma busca cancelada", async () => {
  const firstRoom = Promise.withResolvers<Response>();
  const secondRoom = Promise.withResolvers<Response>();
  fetchBookings.mockImplementationOnce(() => firstRoom.promise).mockImplementationOnce(() => secondRoom.promise);
  const { rerender, unmount } = render(<ResourceAvailabilityCalendar resourceId="sala-1" />);
  const firstRoomSignal = fetchBookings.mock.calls[0][1]?.signal;

  rerender(<ResourceAvailabilityCalendar resourceId="sala-2" />);

  expect(firstRoomSignal?.aborted).toBe(true);
  expect(fetchBookings).toHaveBeenLastCalledWith(
    "/api/resources/sala-2/bookings?month=2030-01",
    expect.any(Object),
  );
  await act(async () => firstRoom.reject(new Error("Busca interrompida")));
  expect(screen.queryByText(requestFailure)).toBeNull();
  expect(screen.getByText("Carregando reservas...")).toBeTruthy();

  const secondRoomSignal = fetchBookings.mock.calls[1][1]?.signal;
  unmount();
  expect(secondRoomSignal?.aborted).toBe(true);
});
